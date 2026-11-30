import {
  legalEntitySchema,
  storeDeactivationSchema,
  storeDetailSchema,
  storeInputSchema,
  storeListQuerySchema,
  storeUpdateSchema,
  type StoreDetail,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { can, entityScope, storeScope, type Principal } from '../policy/policy.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { assertStoreLinks } from './coherence.js';
import { defined } from './defined.js';

const PERSON_REF = { select: { id: true, firstName: true, lastName: true } } as const;
export const STORE_INCLUDE = {
  regionalManager: { select: { id: true, firstName: true, lastName: true, manager: PERSON_REF } },
  hrOfficer: PERSON_REF,
} as const;

type StoreWithLinks = Prisma.StoreGetPayload<{ include: typeof STORE_INCLUDE }>;

export function toStoreDetail(store: StoreWithLinks): StoreDetail {
  const manager = store.regionalManager;
  return {
    id: store.id,
    gescode: store.gescode,
    name: store.name,
    tradeName: store.tradeName,
    banner: store.banner,
    legalEntityId: store.legalEntityId,
    addressLine: store.addressLine,
    postalCode: store.postalCode,
    city: store.city,
    phone: store.phone,
    email: store.email,
    openingHours: store.openingHours,
    regionalManager: manager
      ? { id: manager.id, firstName: manager.firstName, lastName: manager.lastName }
      : null,
    regionalDirector: manager?.manager ?? null,
    hrOfficer: store.hrOfficer,
    mutualInsuranceScheme: store.mutualInsuranceScheme,
    collectiveAgreement: store.collectiveAgreement,
    isActive: store.isActive,
    deactivatedAt: store.deactivatedAt?.toISOString() ?? null,
    deactivationReason: store.deactivationReason,
  };
}

/** Filtre Prisma d'une liste de magasins : toujours dans le périmètre de l'utilisateur. */
export function storeListWhere(
  principal: Principal,
  query: z.output<typeof storeListQuerySchema>,
): Prisma.StoreWhereInput {
  return {
    AND: [
      storeScope(principal),
      query.status === 'all' ? {} : { isActive: query.status === 'active' },
      query.banner ? { banner: query.banner } : {},
      query.legalEntityId ? { legalEntityId: query.legalEntityId } : {},
      query.regionalManagerId ? { regionalManagerId: query.regionalManagerId } : {},
      query.regionalDirectorId ? { regionalManager: { managerId: query.regionalDirectorId } } : {},
      query.q
        ? {
            OR: [
              { gescode: { startsWith: query.q } },
              { name: { contains: query.q, mode: 'insensitive' } },
              { tradeName: { contains: query.q, mode: 'insensitive' } },
              { city: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {},
    ],
  };
}

export class StoreService {
  constructor(private readonly services: AppServices) {}

  async list(principal: Principal, query: z.output<typeof storeListQuerySchema>) {
    const stores = await this.services.prisma.store.findMany({
      where: storeListWhere(principal, query),
      include: STORE_INCLUDE,
      orderBy: { gescode: 'asc' },
      take: query.limit,
    });
    return stores.map(toStoreDetail);
  }

  /** Magasin du périmètre, sinon 404 (on ne révèle pas l'existence d'un magasin hors périmètre). */
  async get(principal: Principal, id: string): Promise<StoreWithLinks> {
    const store = await this.services.prisma.store.findFirst({
      where: { AND: [{ id }, storeScope(principal)] },
      include: STORE_INCLUDE,
    });
    if (!store) throw new AppError('NOT_FOUND', 'Magasin introuvable.');
    return store;
  }

  private assertEntity(principal: Principal, legalEntityId: string): void {
    if (!can(principal, 'admin', { legalEntityId })) {
      throw new AppError('FORBIDDEN', 'Vous ne pouvez pas gérer un magasin hors de vos entités.');
    }
  }

  async create(
    principal: Principal,
    input: z.output<typeof storeInputSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    this.assertEntity(principal, input.legalEntityId);
    if (
      await prisma.store.findUnique({ where: { gescode: input.gescode }, select: { id: true } })
    ) {
      throw new AppError('CONFLICT', 'Un magasin existe déjà avec ce Gescode.', [
        { path: 'gescode', message: 'Gescode déjà utilisé.' },
      ]);
    }
    await assertStoreLinks(prisma, {
      legalEntityId: input.legalEntityId,
      regionalManagerId: input.regionalManagerId ?? null,
      hrOfficerId: input.hrOfficerId ?? null,
    });
    return prisma.$transaction(async (tx) => {
      const store = await tx.store.create({
        data: {
          ...defined(input),
          gescode: input.gescode,
          name: input.name,
          banner: input.banner,
          legalEntityId: input.legalEntityId,
        },
        include: STORE_INCLUDE,
      });
      await audit.record(
        {
          action: 'store.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'store',
          resourceId: store.id,
          after: toStoreDetail(store),
          request,
        },
        tx,
      );
      return toStoreDetail(store);
    });
  }

  async update(
    principal: Principal,
    id: string,
    input: z.output<typeof storeUpdateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const existing = await this.get(principal, id);
    this.assertEntity(principal, existing.legalEntityId);
    const legalEntityId = input.legalEntityId ?? existing.legalEntityId;
    this.assertEntity(principal, legalEntityId);
    const data = defined(input);
    await assertStoreLinks(prisma, {
      legalEntityId,
      regionalManagerId:
        input.regionalManagerId !== undefined
          ? input.regionalManagerId
          : existing.regionalManagerId,
      hrOfficerId: input.hrOfficerId !== undefined ? input.hrOfficerId : existing.hrOfficerId,
    });
    return prisma.$transaction(async (tx) => {
      if (legalEntityId !== existing.legalEntityId) {
        // Le compte du magasin suit son entité.
        const accounts = await tx.userStoreAccess.findMany({
          where: { storeId: id },
          select: { userId: true },
        });
        for (const { userId } of accounts) {
          await tx.userEntityAccess.deleteMany({ where: { userId } });
          await tx.userEntityAccess.create({ data: { userId, legalEntityId } });
        }
      }
      const store = await tx.store.update({ where: { id }, data, include: STORE_INCLUDE });
      await audit.record(
        {
          action: 'store.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'store',
          resourceId: id,
          before: toStoreDetail(existing),
          after: toStoreDetail(store),
          request,
        },
        tx,
      );
      return toStoreDetail(store);
    });
  }

  /**
   * Désactivation (cession, fermeture ; B2) : les données sont conservées, le compte du magasin
   * est désactivé et ses sessions fermées immédiatement. La réactivation du magasin ne réactive
   * pas son compte (hypothèse prudente : l'administrateur le réactive et renouvelle le code).
   */
  async setActive(
    principal: Principal,
    id: string,
    active: boolean,
    reason: string | null,
    request: FastifyRequest,
  ) {
    const { prisma, audit, sessions } = this.services;
    const existing = await this.get(principal, id);
    this.assertEntity(principal, existing.legalEntityId);
    const accounts = await prisma.user.findMany({
      where: { kind: 'STORE_ACCOUNT', storeAccesses: { some: { storeId: id } } },
      select: { id: true },
    });
    const store = await prisma.$transaction(async (tx) => {
      const updated = await tx.store.update({
        where: { id },
        data: active
          ? { isActive: true, deactivatedAt: null, deactivationReason: null }
          : { isActive: false, deactivatedAt: new Date(), deactivationReason: reason },
        include: STORE_INCLUDE,
      });
      if (!active) {
        await tx.user.updateMany({
          where: { id: { in: accounts.map((account) => account.id) } },
          data: { isActive: false, deactivatedAt: new Date() },
        });
      }
      await audit.record(
        {
          action: active ? 'store.reactivate' : 'store.deactivate',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'store',
          resourceId: id,
          before: { isActive: existing.isActive },
          after: { isActive: active, reason },
          metadata: { storeAccounts: accounts.length },
          request,
        },
        tx,
      );
      return updated;
    });
    if (!active) for (const account of accounts) await sessions.revokeAllForUser(account.id);
    return toStoreDetail(store);
  }
}

const idParams = z.object({ id: z.uuid() });

/**
 * Magasins (lecture : tout utilisateur, dans son périmètre ; écriture : administrateur, docs/03
 * n'ayant pas de clé dédiée) et entités juridiques visibles.
 */
export const storeRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const stores = new StoreService(services);

  app.get(
    '/stores',
    {
      config: { access: { authenticated: true } },
      schema: {
        querystring: storeListQuerySchema,
        response: { 200: z.object({ items: z.array(storeDetailSchema) }) },
      },
    },
    async (request) => ({ items: await stores.list(requirePrincipal(request), request.query) }),
  );

  app.get(
    '/stores/:id',
    {
      config: { access: { authenticated: true } },
      schema: { params: idParams, response: { 200: storeDetailSchema } },
    },
    async (request) =>
      toStoreDetail(await stores.get(requirePrincipal(request), request.params.id)),
  );

  app.post(
    '/stores',
    {
      config: { access: { permission: 'admin' } },
      schema: { body: storeInputSchema, response: { 201: storeDetailSchema } },
    },
    async (request, reply) =>
      reply.status(201).send(await stores.create(requirePrincipal(request), request.body, request)),
  );

  app.patch(
    '/stores/:id',
    {
      config: { access: { permission: 'admin' } },
      schema: { params: idParams, body: storeUpdateSchema, response: { 200: storeDetailSchema } },
    },
    async (request) =>
      stores.update(requirePrincipal(request), request.params.id, request.body, request),
  );

  app.post(
    '/stores/:id/deactivate',
    {
      config: { access: { permission: 'admin' } },
      schema: {
        params: idParams,
        body: storeDeactivationSchema,
        response: { 200: storeDetailSchema },
      },
    },
    async (request) =>
      stores.setActive(
        requirePrincipal(request),
        request.params.id,
        false,
        request.body.reason,
        request,
      ),
  );

  app.post(
    '/stores/:id/reactivate',
    {
      config: { access: { permission: 'admin' } },
      schema: { params: idParams, response: { 200: storeDetailSchema } },
    },
    async (request) =>
      stores.setActive(requirePrincipal(request), request.params.id, true, null, request),
  );

  app.get(
    '/legal-entities',
    {
      config: { access: { authenticated: true } },
      schema: { response: { 200: z.object({ items: z.array(legalEntitySchema) }) } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      const items = await services.prisma.legalEntity.findMany({
        where: { id: entityScope(principal).legalEntityId },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      });
      return { items };
    },
  );

  done();
};
