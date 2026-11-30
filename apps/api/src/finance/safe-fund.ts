import type { safeFundListQuerySchema, safeFundMovementInputSchema } from '@portail/shared';
import {
  SAFE_FUND_MOVEMENT_LABELS,
  SAFE_FUND_MOVEMENT_SIGN,
  type SafeFundDetail,
  type SafeFundSummary,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { AppError } from '../errors.js';
import type { Prisma, SafeFundMovementType } from '../generated/prisma/client.js';
import { canFinance, isStoreView, safeFundScope } from '../policy/finance.js';
import type { Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { dayDate, isoDay, todayInParis } from './numbers.js';

export type SafeFundQuery = z.output<typeof safeFundListQuerySchema>;
type MovementInput = z.output<typeof safeFundMovementInputSchema>;

const STORE_SELECT = {
  select: { id: true, gescode: true, name: true, banner: true, legalEntityId: true },
} as const;

/** Montant courant = référence + augmentations − diminutions ; écart = courant − référence. */
export function safeFundBalance(
  referenceCents: number,
  movements: readonly { type: SafeFundMovementType; amountCents: number }[],
): { currentCents: number; gapCents: number } {
  const delta = movements.reduce(
    (sum, movement) => sum + SAFE_FUND_MOVEMENT_SIGN[movement.type] * movement.amountCents,
    0,
  );
  return { currentCents: referenceCents + delta, gapCents: delta };
}

/**
 * Fonds de coffre (docs/04) : référence par magasin et par année, mouvements, montant courant et
 * écart calculés ici. Écriture réservée à finance.safefund.edit ; un magasin lit sa référence.
 * Une année archivée n'accepte plus de mouvement.
 */
export class SafeFundService {
  constructor(private readonly services: AppServices) {}

  private where(principal: Principal, query: Partial<SafeFundQuery>) {
    const and: Prisma.SafeFundReferenceWhereInput[] = [safeFundScope(principal)];
    if (query.year) and.push({ year: query.year });
    if (query.storeIds?.length) and.push({ storeId: { in: query.storeIds } });
    if (query.banner) and.push({ store: { banner: query.banner } });
    if (query.regionalManagerId)
      and.push({ store: { regionalManagerId: query.regionalManagerId } });
    if (query.regionalDirectorId)
      and.push({ store: { regionalManager: { managerId: query.regionalDirectorId } } });
    if (query.q)
      and.push({
        OR: [
          { store: { gescode: { startsWith: query.q } } },
          { store: { name: { contains: query.q, mode: 'insensitive' } } },
        ],
      });
    return { AND: and };
  }

  async list(principal: Principal, query: Partial<SafeFundQuery>): Promise<SafeFundSummary[]> {
    const rows = await this.services.prisma.safeFundReference.findMany({
      where: this.where(principal, query),
      include: { store: STORE_SELECT, movements: { select: { type: true, amountCents: true } } },
      orderBy: [{ year: 'desc' }, { store: { gescode: 'asc' } }],
      take: 2000,
    });
    const storeView = isStoreView(principal);
    return rows.map((row) => ({
      id: row.id,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      year: row.year,
      referenceCents: row.referenceCents,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      // Vue magasin : le fonds de référence seulement (docs/04).
      ...(storeView
        ? {}
        : {
            ...safeFundBalance(row.referenceCents, row.movements),
            movementCount: row.movements.length,
          }),
    }));
  }

  private async load(principal: Principal, id: string) {
    const row = await this.services.prisma.safeFundReference.findFirst({
      where: { id, ...safeFundScope(principal) },
      include: {
        store: STORE_SELECT,
        movements: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] },
      },
    });
    if (!row) throw new AppError('NOT_FOUND', 'Fonds de coffre introuvable.');
    return row;
  }

  async detail(principal: Principal, id: string): Promise<SafeFundDetail> {
    const row = await this.load(principal, id);
    const base = {
      id: row.id,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      year: row.year,
      referenceCents: row.referenceCents,
      archivedAt: row.archivedAt?.toISOString() ?? null,
    };
    if (isStoreView(principal)) return base;
    return {
      ...base,
      ...safeFundBalance(row.referenceCents, row.movements),
      movementCount: row.movements.length,
      movements: row.movements.map((movement) => ({
        id: movement.id,
        date: isoDay(movement.date),
        type: movement.type,
        amountCents: movement.amountCents,
        signedCents: SAFE_FUND_MOVEMENT_SIGN[movement.type] * movement.amountCents,
        comment: movement.comment,
        author: movement.createdBy,
        createdAt: movement.createdAt.toISOString(),
      })),
    };
  }

  /** Crée ou modifie la référence d'un magasin pour une année (non archivée). */
  async setReference(
    principal: Principal,
    input: { storeId: string; year: number; referenceCents: number },
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const store = await prisma.store.findUnique({ where: { id: input.storeId } });
    if (!store || !canFinance(principal, 'finance.safefund.edit', store))
      throw new AppError('FORBIDDEN');
    return prisma.$transaction(async (tx) => {
      const existing = await tx.safeFundReference.findUnique({
        where: { storeId_year: { storeId: input.storeId, year: input.year } },
      });
      if (existing?.archivedAt)
        throw new AppError('CONFLICT', `L’année ${String(input.year)} est archivée.`);
      const row = await tx.safeFundReference.upsert({
        where: { storeId_year: { storeId: input.storeId, year: input.year } },
        create: { ...input, updatedById: principal.userId },
        update: { referenceCents: input.referenceCents, updatedById: principal.userId },
      });
      await audit.record(
        {
          action: 'finance.safefund.reference',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'safe-fund',
          resourceId: row.id,
          before: existing ? { referenceCents: existing.referenceCents } : null,
          after: input,
          request,
        },
        tx,
      );
      return row;
    });
  }

  async addMovement(
    principal: Principal,
    id: string,
    input: MovementInput,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const row = await this.load(principal, id);
    if (!canFinance(principal, 'finance.safefund.edit', row.store)) throw new AppError('FORBIDDEN');
    if (row.archivedAt) throw new AppError('CONFLICT', `L’année ${String(row.year)} est archivée.`);
    if (Number(input.date.slice(0, 4)) !== row.year)
      throw new AppError(
        'VALIDATION_ERROR',
        `La date doit être dans l’année ${String(row.year)}.`,
        [{ path: 'date', message: `Date hors de l’année ${String(row.year)}.` }],
      );
    if (input.date > todayInParis())
      throw new AppError('VALIDATION_ERROR', 'La date ne peut pas être dans le futur.', [
        { path: 'date', message: 'La date ne peut pas être dans le futur.' },
      ]);
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const author = [person.firstName, person.lastName].filter(Boolean).join(' ') || principal.login;
    return prisma.$transaction(async (tx) => {
      const movement = await tx.safeFundMovement.create({
        data: {
          referenceId: id,
          date: dayDate(input.date),
          type: input.type,
          amountCents: input.amountCents,
          comment: input.comment ?? null,
          createdById: principal.userId,
          createdBy: author,
        },
      });
      await audit.record(
        {
          action: 'finance.safefund.movement',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'safe-fund',
          resourceId: id,
          after: { ...input, label: SAFE_FUND_MOVEMENT_LABELS[input.type] },
          request,
        },
        tx,
      );
      return movement;
    });
  }

  /** Archive annuelle : toutes les références de l'année, dans le périmètre de l'utilisateur. */
  async archiveYear(principal: Principal, year: number, request: FastifyRequest) {
    const { prisma, audit } = this.services;
    if (!canFinance(principal, 'finance.safefund.edit')) throw new AppError('FORBIDDEN');
    if (year >= Number(todayInParis().slice(0, 4)))
      throw new AppError('VALIDATION_ERROR', 'Seule une année terminée peut être archivée.');
    const result = await prisma.safeFundReference.updateMany({
      where: { AND: [safeFundScope(principal), { year, archivedAt: null }] },
      data: { archivedAt: new Date() },
    });
    await audit.record({
      action: 'finance.safefund.archive',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'safe-fund',
      metadata: { year, count: result.count },
      request,
    });
    return { archived: result.count };
  }
}
