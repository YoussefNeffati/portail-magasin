import type { interventionListQuerySchema } from '@portail/shared';
import {
  CLOSED_STATUSES,
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_STATUS_LABELS,
  URGENCIES,
  URGENCY_LABELS,
  type InterventionStats,
} from '@portail/shared';
import type { z } from 'zod';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { interventionScope, interventionView } from '../policy/interventions.js';
import type { Principal } from '../policy/policy.js';
import type { AppServices } from '../services.js';
import { REQUEST_INCLUDE, toSummary, toTrack } from './intervention-service.js';

export type InterventionQuery = z.output<typeof interventionListQuerySchema>;

/**
 * Filtre complet d'une liste : périmètre de l'utilisateur (toujours) et filtres de l'écran.
 * `withStatus: false` sert aux compteurs des stades cliquables.
 */
export function listWhere(
  principal: Principal,
  query: InterventionQuery,
  withStatus = true,
): Prisma.InterventionRequestWhereInput {
  const and: Prisma.InterventionRequestWhereInput[] = [interventionScope(principal)];
  if (query.from) and.push({ createdAt: { gte: new Date(`${query.from}T00:00:00Z`) } });
  if (query.to)
    and.push({
      createdAt: { lt: new Date(new Date(`${query.to}T00:00:00Z`).getTime() + 86_400_000) },
    });
  if (query.storeIds?.length) and.push({ storeId: { in: query.storeIds } });
  if (query.banner) and.push({ store: { banner: query.banner } });
  if (query.regionalManagerId) and.push({ store: { regionalManagerId: query.regionalManagerId } });
  if (query.regionalDirectorId)
    and.push({ store: { regionalManager: { managerId: query.regionalDirectorId } } });
  if (withStatus && query.statuses?.length) and.push({ status: { in: query.statuses } });
  if (query.urgency) and.push({ urgency: query.urgency });
  if (query.service) and.push({ service: query.service });
  if (query.providerId) and.push({ providerId: query.providerId });
  if (query.q) {
    and.push({
      OR: [
        { number: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
        { breakdownType: { contains: query.q, mode: 'insensitive' } },
        { store: { gescode: { startsWith: query.q } } },
        { store: { name: { contains: query.q, mode: 'insensitive' } } },
      ],
    });
  }
  return { AND: and };
}

const URGENCY_RANK = Object.fromEntries(URGENCIES.map((urgency, index) => [urgency, index]));

function orderBy(query: InterventionQuery): Prisma.InterventionRequestOrderByWithRelationInput[] {
  const direction = query.order;
  switch (query.sort) {
    case 'number':
      return [{ number: direction }];
    case 'status':
      return [{ status: direction }, { createdAt: 'desc' }];
    case 'urgency':
      return [{ urgency: direction }, { createdAt: 'desc' }];
    case 'store':
      return [{ store: { gescode: direction } }, { createdAt: 'desc' }];
    default:
      return [{ createdAt: direction }];
  }
}

export class InterventionQueries {
  constructor(private readonly services: AppServices) {}

  private view(principal: Principal) {
    const view = interventionView(principal);
    if (!view) throw new AppError('FORBIDDEN');
    return view;
  }

  async list(principal: Principal, query: InterventionQuery, limitOverride?: number) {
    const { prisma } = this.services;
    const view = this.view(principal);
    const where = listWhere(principal, query);
    const take = limitOverride ?? query.pageSize;
    const [rows, total, counts] = await Promise.all([
      prisma.interventionRequest.findMany({
        where,
        include: REQUEST_INCLUDE,
        orderBy: orderBy(query),
        skip: limitOverride ? 0 : (query.page - 1) * query.pageSize,
        take,
      }),
      prisma.interventionRequest.count({ where }),
      prisma.interventionRequest.groupBy({
        by: ['status'],
        where: listWhere(principal, query, false),
        _count: { _all: true },
      }),
    ]);
    if (query.sort === 'urgency') {
      // L'ordre métier des urgences (Bloquant d'abord) n'est pas l'ordre alphabétique.
      rows.sort(
        (a, b) =>
          ((URGENCY_RANK[a.urgency] ?? 0) - (URGENCY_RANK[b.urgency] ?? 0)) *
          (query.order === 'asc' ? 1 : -1),
      );
    }
    return {
      view: view === 'track' ? ('track' as const) : ('full' as const),
      items: rows.map((row) => (view === 'track' ? toTrack(row) : toSummary(row, view))),
      total,
      page: query.page,
      pageSize: take,
      statusCounts: Object.fromEntries(counts.map((count) => [count.status, count._count._all])),
      rows,
    };
  }

  /**
   * Analyses (permission stats) : comptages agrégés par la base (groupBy) dans le périmètre ;
   * délais et répartition mensuelle calculés sur les seules colonnes nécessaires.
   */
  async stats(principal: Principal, query: InterventionQuery): Promise<InterventionStats> {
    const { prisma } = this.services;
    const where = listWhere(principal, query);
    const group = <
      K extends 'status' | 'service' | 'urgency' | 'breakdownType' | 'providerId' | 'storeId',
    >(
      key: K,
    ) =>
      prisma.interventionRequest.groupBy({
        by: [key],
        where,
        _count: { _all: true },
        _sum: { amountExcludingTaxCents: true },
      });
    const [byStatus, byService, byUrgency, byType, byProvider, byStore, timeline] =
      await Promise.all([
        group('status'),
        group('service'),
        group('urgency'),
        group('breakdownType'),
        group('providerId'),
        group('storeId'),
        prisma.interventionRequest.findMany({
          where,
          select: {
            createdAt: true,
            acceptedAt: true,
            closedAt: true,
            amountExcludingTaxCents: true,
          },
        }),
      ]);
    const [providers, stores] = await Promise.all([
      prisma.provider.findMany({
        where: {
          id: { in: byProvider.map((row) => row.providerId).filter((id): id is string => !!id) },
        },
        select: { id: true, name: true },
      }),
      prisma.store.findMany({
        where: { id: { in: byStore.map((row) => row.storeId) } },
        select: { id: true, gescode: true, name: true },
      }),
    ]);
    const providerName = new Map(providers.map((provider) => [provider.id, provider.name]));
    const storeName = new Map(
      stores.map((store) => [store.id, `${store.gescode} – ${store.name}`]),
    );
    const sortDesc = <T extends { count: number }>(rows: T[]) =>
      rows.sort((a, b) => b.count - a.count);
    const average = (values: number[]) =>
      values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const hours = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 3_600_000;

    const months = new Map<string, { count: number; amountCents: number }>();
    for (const row of timeline) {
      const key = row.createdAt.toISOString().slice(0, 7);
      const entry = months.get(key) ?? { count: 0, amountCents: 0 };
      entry.count += 1;
      entry.amountCents += row.amountExcludingTaxCents ?? 0;
      months.set(key, entry);
    }
    const closed = byStatus
      .filter((row) => CLOSED_STATUSES.includes(row.status))
      .reduce((sum, row) => sum + row._count._all, 0);
    const total = timeline.length;
    return {
      total,
      open: total - closed,
      closed,
      avgHoursToAccept: average(
        timeline.flatMap((row) => (row.acceptedAt ? [hours(row.createdAt, row.acceptedAt)] : [])),
      ),
      avgHoursToClose: average(
        timeline.flatMap((row) => (row.closedAt ? [hours(row.createdAt, row.closedAt)] : [])),
      ),
      byStatus: sortDesc(
        byStatus.map((row) => ({
          key: row.status,
          label: INTERVENTION_STATUS_LABELS[row.status],
          count: row._count._all,
        })),
      ),
      byService: sortDesc(
        byService.map((row) => ({
          key: row.service,
          label: INTERVENTION_SERVICE_LABELS[row.service],
          count: row._count._all,
        })),
      ),
      byUrgency: sortDesc(
        byUrgency.map((row) => ({
          key: row.urgency,
          label: URGENCY_LABELS[row.urgency],
          count: row._count._all,
        })),
      ),
      byBreakdownType: sortDesc(
        byType.map((row) => ({
          key: row.breakdownType,
          label: row.breakdownType,
          count: row._count._all,
        })),
      ),
      byProvider: sortDesc(
        byProvider.map((row) => ({
          key: row.providerId ?? 'none',
          label: row.providerId ? (providerName.get(row.providerId) ?? '—') : 'Sans prestataire',
          count: row._count._all,
          amountCents: row._sum.amountExcludingTaxCents ?? 0,
        })),
      ),
      byStore: sortDesc(
        byStore.map((row) => ({
          key: row.storeId,
          label: storeName.get(row.storeId) ?? '—',
          count: row._count._all,
        })),
      ),
      byMonth: [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => ({ key, label: key, ...value })),
      amountCents: timeline.reduce((sum, row) => sum + (row.amountExcludingTaxCents ?? 0), 0),
    };
  }

  /** Pilotage de la direction : en cours, clôturées et chiffrage, par enseigne, DR ou MR. */
  async pilotage(
    principal: Principal,
    query: InterventionQuery,
    groupBy: 'banner' | 'director' | 'manager',
  ) {
    const rows = await this.services.prisma.interventionRequest.findMany({
      where: listWhere(principal, query),
      select: {
        status: true,
        amountExcludingTaxCents: true,
        store: {
          select: {
            banner: true,
            regionalManager: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                manager: { select: { id: true, firstName: true, lastName: true } },
              },
            },
          },
        },
      },
    });
    const groups = new Map<
      string,
      { key: string; label: string; open: number; closed: number; amountCents: number }
    >();
    for (const row of rows) {
      const manager = row.store.regionalManager;
      const director = manager?.manager;
      const [key, label] =
        groupBy === 'banner'
          ? [row.store.banner, row.store.banner === 'FRANPRIX' ? 'Franprix' : 'Monop’']
          : groupBy === 'manager'
            ? [
                manager?.id ?? 'none',
                manager ? `${manager.firstName} ${manager.lastName}` : 'Sans MR',
              ]
            : [
                director?.id ?? 'none',
                director ? `${director.firstName} ${director.lastName}` : 'Sans DR',
              ];
      const entry = groups.get(key) ?? { key, label, open: 0, closed: 0, amountCents: 0 };
      if (CLOSED_STATUSES.includes(row.status)) entry.closed += 1;
      else entry.open += 1;
      entry.amountCents += row.amountExcludingTaxCents ?? 0;
      groups.set(key, entry);
    }
    return [...groups.values()].sort((a, b) => b.open + b.closed - (a.open + a.closed));
  }
}
