import type {
  SafetyActionDto,
  safetyActionInputSchema,
  safetyActionUpdateSchema,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { declarantColumns } from '../declarant.js';
import { AppError } from '../errors.js';
import { dayDate, isoDay, todayInParis } from '../finance/numbers.js';
import type { Prisma } from '../generated/prisma/client.js';
import { canLegal } from '../policy/legal.js';
import { storeScope, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';

const INCLUDE = {
  store: { select: { id: true, gescode: true, name: true, banner: true, legalEntityId: true } },
} satisfies Prisma.SafetyCommissionActionInclude;
type Row = Prisma.SafetyCommissionActionGetPayload<{ include: typeof INCLUDE }>;

/**
 * Actions issues d'une commission de sécurité (prompt 06, tâche 7) : créées par le juridique,
 * suivies par le magasin (hypothèse E13 : le magasin met à jour le statut de ses actions).
 */
export class SafetyActionService {
  constructor(private readonly services: AppServices) {}

  private scope(principal: Principal): Prisma.SafetyCommissionActionWhereInput {
    const allowed = ['legal.declare', 'legal.view', 'legal.edit'] as const;
    if (!allowed.some((permission) => canLegal(principal, permission))) return { id: { in: [] } };
    return { store: storeScope(principal) };
  }

  private toDto(row: Row): SafetyActionDto {
    const dueDate = isoDay(row.dueDate);
    return {
      id: row.id,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      commissionDate: isoDay(row.commissionDate),
      action: row.action,
      dueDate,
      status: row.status,
      overdue: row.status !== 'DONE' && dueDate < todayInParis(),
      lastComment: row.lastComment,
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(principal: Principal) {
    const rows = await this.services.prisma.safetyCommissionAction.findMany({
      where: this.scope(principal),
      include: INCLUDE,
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
      take: 500,
    });
    return { items: rows.map((row) => this.toDto(row)) };
  }

  async create(
    principal: Principal,
    input: z.output<typeof safetyActionInputSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications } = this.services;
    const store = await prisma.store.findUnique({ where: { id: input.storeId } });
    if (!store || !canLegal(principal, 'legal.edit', store)) throw new AppError('FORBIDDEN');
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.safetyCommissionAction.create({
        data: {
          storeId: store.id,
          commissionDate: dayDate(input.commissionDate),
          action: input.action,
          dueDate: dayDate(input.dueDate),
          createdById: principal.userId,
        },
        include: INCLUDE,
      });
      await audit.record(
        {
          action: 'legal.safety.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'safety-action',
          resourceId: created.id,
          after: input,
          request,
        },
        tx,
      );
      await notifications.notify(
        await notifications.storeAccounts(store.id, tx),
        {
          type: 'legal.safety',
          title: 'Commission de sécurité : nouvelle action',
          body: `Échéance le ${input.dueDate.split('-').reverse().join('/')}.`,
          link: '/juridique/commission-securite',
        },
        { mail: false, db: tx },
      );
      return created;
    });
    return this.toDto(row);
  }

  async update(
    principal: Principal,
    id: string,
    input: z.output<typeof safetyActionUpdateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const row = await prisma.safetyCommissionAction.findFirst({
      where: { id, ...this.scope(principal) },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Action introuvable.');
    if (
      !canLegal(principal, 'legal.edit', row.store) &&
      !canLegal(principal, 'legal.declare', row.store)
    )
      throw new AppError('FORBIDDEN');
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const declarant = declarantColumns(principal, person, input.declarant);
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.safetyCommissionAction.update({
        where: { id },
        data: {
          status: input.status,
          lastComment: input.comment ?? null,
          updatedBy: `${declarant.declarantName} (${declarant.declarantRole})`,
        },
        include: INCLUDE,
      });
      await audit.record(
        {
          action: 'legal.safety.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'safety-action',
          resourceId: id,
          before: { status: row.status },
          after: { status: input.status },
          request,
        },
        tx,
      );
      return saved;
    });
    return this.toDto(updated);
  }
}
