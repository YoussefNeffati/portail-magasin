import {
  equipmentInputSchema,
  equipmentListQuerySchema,
  equipmentSchema,
  equipmentUpdateSchema,
  type EquipmentDto,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { can, storeRelationScope, storeScope, type Principal } from '../policy/policy.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { defined } from './defined.js';

const INCLUDE = { store: { select: { gescode: true, name: true, legalEntityId: true } } } as const;
type EquipmentWithStore = Prisma.EquipmentGetPayload<{ include: typeof INCLUDE }>;

const isoDate = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;
const toDate = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null ? null : new Date(`${value}T00:00:00Z`);

export function toEquipmentDto(item: EquipmentWithStore): EquipmentDto {
  return {
    id: item.id,
    storeId: item.storeId,
    storeGescode: item.store.gescode,
    storeName: item.store.name,
    type: item.type,
    brand: item.brand,
    model: item.model,
    serialNumber: item.serialNumber,
    condition: item.condition,
    location: item.location,
    installedAt: isoDate(item.installedAt),
    warrantyEndsAt: isoDate(item.warrantyEndsAt),
    notes: item.notes,
  };
}

export function equipmentListWhere(
  principal: Principal,
  query: z.output<typeof equipmentListQuerySchema>,
): Prisma.EquipmentWhereInput {
  return {
    AND: [
      storeRelationScope(principal),
      query.storeId ? { storeId: query.storeId } : {},
      query.condition ? { condition: query.condition } : {},
      query.q
        ? {
            OR: [
              { type: { contains: query.q, mode: 'insensitive' } },
              { brand: { contains: query.q, mode: 'insensitive' } },
              { serialNumber: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {},
    ],
  };
}

/** Inventaire du matériel par magasin (inv.view / inv.edit), toujours dans le périmètre magasin. */
export class EquipmentService {
  constructor(private readonly services: AppServices) {}

  async list(principal: Principal, query: z.output<typeof equipmentListQuerySchema>) {
    const items = await this.services.prisma.equipment.findMany({
      where: equipmentListWhere(principal, query),
      include: INCLUDE,
      orderBy: [{ store: { gescode: 'asc' } }, { type: 'asc' }],
      take: 2000,
    });
    return items.map(toEquipmentDto);
  }

  async get(principal: Principal, id: string): Promise<EquipmentWithStore> {
    const item = await this.services.prisma.equipment.findFirst({
      where: { AND: [{ id }, storeRelationScope(principal)] },
      include: INCLUDE,
    });
    if (!item) throw new AppError('NOT_FOUND', 'Matériel introuvable.');
    return item;
  }

  async create(
    principal: Principal,
    input: z.output<typeof equipmentInputSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const store = await prisma.store.findFirst({
      where: { AND: [{ id: input.storeId }, storeScope(principal)] },
    });
    if (
      !store ||
      !can(principal, 'inv.edit', { storeId: store.id, legalEntityId: store.legalEntityId })
    ) {
      throw new AppError('NOT_FOUND', 'Magasin introuvable.');
    }
    return prisma.$transaction(async (tx) => {
      const item = await tx.equipment.create({
        data: {
          ...defined(input),
          storeId: input.storeId,
          type: input.type,
          installedAt: toDate(input.installedAt) ?? null,
          warrantyEndsAt: toDate(input.warrantyEndsAt) ?? null,
        },
        include: INCLUDE,
      });
      await audit.record(
        {
          action: 'equipment.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'equipment',
          resourceId: item.id,
          after: toEquipmentDto(item),
          request,
        },
        tx,
      );
      return toEquipmentDto(item);
    });
  }

  async update(
    principal: Principal,
    id: string,
    input: z.output<typeof equipmentUpdateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const existing = await this.get(principal, id);
    const data = defined({
      ...input,
      installedAt: toDate(input.installedAt),
      warrantyEndsAt: toDate(input.warrantyEndsAt),
    });
    return prisma.$transaction(async (tx) => {
      const item = await tx.equipment.update({ where: { id }, data, include: INCLUDE });
      await audit.record(
        {
          action: 'equipment.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'equipment',
          resourceId: id,
          before: toEquipmentDto(existing),
          after: toEquipmentDto(item),
          request,
        },
        tx,
      );
      return toEquipmentDto(item);
    });
  }
}

const idParams = z.object({ id: z.uuid() });

export const equipmentRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const equipment = new EquipmentService(services);

  app.get(
    '/equipment',
    {
      config: { access: { permission: 'inv.view' } },
      schema: {
        querystring: equipmentListQuerySchema,
        response: { 200: z.object({ items: z.array(equipmentSchema) }) },
      },
    },
    async (request) => ({ items: await equipment.list(requirePrincipal(request), request.query) }),
  );

  app.get(
    '/equipment/:id',
    {
      config: { access: { permission: 'inv.view' } },
      schema: { params: idParams, response: { 200: equipmentSchema } },
    },
    async (request) =>
      toEquipmentDto(await equipment.get(requirePrincipal(request), request.params.id)),
  );

  app.post(
    '/equipment',
    {
      config: { access: { permission: 'inv.edit' } },
      schema: { body: equipmentInputSchema, response: { 201: equipmentSchema } },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await equipment.create(requirePrincipal(request), request.body, request)),
  );

  app.patch(
    '/equipment/:id',
    {
      config: { access: { permission: 'inv.edit' } },
      schema: { params: idParams, body: equipmentUpdateSchema, response: { 200: equipmentSchema } },
    },
    async (request) =>
      equipment.update(requirePrincipal(request), request.params.id, request.body, request),
  );

  done();
};
