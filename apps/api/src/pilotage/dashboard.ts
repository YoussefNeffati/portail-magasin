import {
  CLOSED_SANCTION_STATUSES,
  CLOSED_STATUSES,
  OPEN_ACTION_STATUSES,
  type perimeterQuerySchema,
} from '@portail/shared';
import type { z } from 'zod';
import { dayDate, todayInParis } from '../finance/numbers.js';
import { staffRequestScope } from '../policy/contents.js';
import { canFinance, discrepancyScope, financeAuditScope, isStoreView } from '../policy/finance.js';
import { canReadSanctionDetail, sanctionDetailScope } from '../policy/hr.js';
import { interventionScope, interventionView } from '../policy/interventions.js';
import { canReadLegalDetail, legalDetailScope } from '../policy/legal.js';
import { can, type Principal } from '../policy/policy.js';
import type { AppServices } from '../services.js';
import { meanInt, sumBy } from '../stats/aggregate.js';
import { perimeterFilters } from '../stats/perimeter.js';

export type DashboardQuery = z.output<typeof perimeterQuerySchema>;

interface Tile {
  key: string;
  label: string;
  value: number;
  detail: string | null;
  link: string;
}

/** Bornes de période sur un champ date (jour) ou horodatage. */
function period(query: DashboardQuery, timestamp: boolean) {
  if (!query.from && !query.to) return undefined;
  return {
    ...(query.from ? { gte: dayDate(query.from) } : {}),
    ...(query.to
      ? timestamp
        ? { lt: new Date(dayDate(query.to).getTime() + 86_400_000) }
        : { lte: dayDate(query.to) }
      : {}),
  };
}

/**
 * Tableau de bord transversal (prompt 07, tâche 10) : une tuile par module accessible, calculée
 * avec la bibliothèque commune de période et de périmètre, toujours dans le périmètre de droits.
 * Les stocks (dossiers ouverts) ignorent la période ; les flux (créés, déclarés) la respectent.
 */
export class DashboardService {
  constructor(private readonly services: AppServices) {}

  async tiles(principal: Principal, query: DashboardQuery): Promise<{ tiles: Tile[] }> {
    const { prisma } = this.services;
    const perimeter = perimeterFilters(query);
    const created = period(query, true);
    const day = period(query, false);
    const tiles: Tile[] = [];

    if (interventionView(principal)) {
      const scope = { AND: [interventionScope(principal), ...perimeter] };
      const [open, createdCount] = await Promise.all([
        prisma.interventionRequest.count({
          where: { AND: [scope, { status: { notIn: [...CLOSED_STATUSES] } }] },
        }),
        prisma.interventionRequest.count({
          where: { AND: [scope, created ? { createdAt: created } : {}] },
        }),
      ]);
      tiles.push({
        key: 'interventions',
        label: 'Demandes d’intervention en cours',
        value: open,
        detail: `${String(createdCount)} créée(s) sur la période`,
        link: '/interventions',
      });
    }

    if (!isStoreView(principal) && canFinance(principal, 'finance.discrepancy.view')) {
      const rows = await prisma.cashDiscrepancy.findMany({
        where: { AND: [discrepancyScope(principal), ...perimeter, day ? { date: day } : {}] },
        select: { amountCents: true },
      });
      const total = sumBy(rows, (row) => Math.abs(row.amountCents));
      tiles.push({
        key: 'discrepancies',
        label: 'Écarts de caisse déclarés',
        value: rows.length,
        detail: `${(total / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })} en valeur absolue`,
        link: '/finance/ecarts',
      });
    }

    if (!isStoreView(principal) && canFinance(principal, 'finance.audit.view')) {
      const scope = { AND: [financeAuditScope(principal), ...perimeter] };
      const [audits, overdue] = await Promise.all([
        prisma.financeAudit.findMany({
          where: { AND: [scope, { status: 'VALIDATED' }, day ? { auditDate: day } : {}] },
          select: { scoreBp: true },
        }),
        prisma.auditActionPlan.count({
          where: {
            audit: scope,
            status: { in: [...OPEN_ACTION_STATUSES] },
            dueDate: { lt: dayDate(todayInParis()) },
          },
        }),
      ]);
      const mean = meanInt(
        audits.flatMap((audit) => (audit.scoreBp === null ? [] : [audit.scoreBp])),
      );
      tiles.push({
        key: 'audits',
        label: 'Audits validés',
        value: audits.length,
        detail:
          mean === null
            ? `${String(overdue)} action(s) en retard`
            : `Score moyen ${(mean / 100).toLocaleString('fr-FR')} % · ${String(overdue)} action(s) en retard`,
        link: '/finance/audits',
      });
    }

    if (canReadSanctionDetail(principal)) {
      const open = await prisma.disciplinaryRequest.count({
        where: {
          AND: [
            sanctionDetailScope(principal),
            ...perimeter,
            { status: { notIn: [...CLOSED_SANCTION_STATUSES] } },
          ],
        },
      });
      tiles.push({
        key: 'sanctions',
        label: 'Demandes de sanction en cours',
        value: open,
        detail: null,
        link: '/rh/sanctions',
      });
    }

    if (canReadLegalDetail(principal)) {
      const open = await prisma.legalCase.count({
        where: { AND: [legalDetailScope(principal), ...perimeter, { status: { not: 'CLOSED' } }] },
      });
      tiles.push({
        key: 'legal',
        label: 'Dossiers juridiques ouverts',
        value: open,
        detail: null,
        link: '/juridique/dossiers',
      });
    }

    if (can(principal, 'hr.requests.process', { space: 'HR' })) {
      const pending = await prisma.staffRequest.count({
        where: { AND: [staffRequestScope(principal), ...perimeter, { status: 'NEW' }] },
      });
      tiles.push({
        key: 'staff-requests',
        label: 'Demandes de formation ou de recrutement à traiter',
        value: pending,
        detail: null,
        link: '/formations',
      });
    }

    return { tiles };
  }
}
