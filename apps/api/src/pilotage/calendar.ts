import { OPEN_ACTION_STATUSES, type CalendarItem } from '@portail/shared';
import { dayDate, isoDay, todayInParis } from '../finance/numbers.js';
import { staffRequestScope } from '../policy/contents.js';
import { financeAuditScope, isStoreView } from '../policy/finance.js';
import { sanctionDetailScope } from '../policy/hr.js';
import { interventionScope, interventionView } from '../policy/interventions.js';
import { safetyActionScope } from '../policy/legal.js';
import type { Principal } from '../policy/policy.js';
import type { AppServices } from '../services.js';

/** Fenêtre maximale d'une requête de calendrier (environ un trimestre). */
export const CALENDAR_MAX_DAYS = 93;

const storeLabel = (store: { gescode: string; name: string }) => `${store.gescode} · ${store.name}`;
const STORE = { select: { gescode: true, name: true } } as const;

/**
 * Calendrier (prompt 07, tâche 8) : échéances issues des modules, chacune filtrée par le
 * périmètre de son module. Aucune donnée nominative de salarié : un dossier RH apparaît sous
 * son numéro.
 */
export class CalendarService {
  constructor(private readonly services: AppServices) {}

  async items(principal: Principal, from: string, to: string): Promise<CalendarItem[]> {
    const range = { gte: dayDate(from), lte: dayDate(to) };
    const today = todayInParis();
    const groups = await Promise.all([
      this.actionPlans(principal, range, today),
      this.reminders(principal, from, to, today),
      this.safetyActions(principal, range, today),
      this.hrDates(principal, range),
      this.trainings(principal, range),
    ]);
    return groups
      .flat()
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }

  private async actionPlans(
    principal: Principal,
    range: { gte: Date; lte: Date },
    today: string,
  ): Promise<CalendarItem[]> {
    // Le magasin ne voit les plans d'action que si la configuration le permet (docs/04).
    if (
      isStoreView(principal) &&
      !(await this.services.settings.auditSettings()).storeSeesActionPlans
    )
      return [];
    const rows = await this.services.prisma.auditActionPlan.findMany({
      where: { dueDate: range, audit: financeAuditScope(principal) },
      include: { audit: { select: { id: true, number: true, store: STORE } } },
      take: 500,
    });
    return rows.map((row) => {
      const date = isoDay(row.dueDate);
      return {
        kind: 'ACTION_PLAN',
        date,
        title: `${row.audit.number} · ${row.action}`,
        store: storeLabel(row.audit.store),
        link: `/finance/audits/${row.audit.id}`,
        overdue: OPEN_ACTION_STATUSES.includes(row.status) && date < today,
      };
    });
  }

  /** Relances : outil interne du siège, jamais montrées hors vue complète. */
  private async reminders(
    principal: Principal,
    from: string,
    to: string,
    today: string,
  ): Promise<CalendarItem[]> {
    if (interventionView(principal) !== 'full') return [];
    const rows = await this.services.prisma.reminder.findMany({
      where: {
        doneAt: null,
        // Marge d'un jour de part et d'autre : le jour retenu est celui de Paris.
        dueAt: {
          gte: new Date(dayDate(from).getTime() - 86_400_000),
          lt: new Date(dayDate(to).getTime() + 2 * 86_400_000),
        },
        request: interventionScope(principal),
      },
      include: { request: { select: { id: true, number: true, store: STORE } } },
      take: 500,
    });
    return rows
      .map((row): CalendarItem => {
        const date = todayInParis(row.dueAt);
        return {
          kind: 'REMINDER',
          date,
          title: `${row.request.number} · ${row.note}`,
          store: storeLabel(row.request.store),
          link: `/interventions/${row.request.id}`,
          overdue: date < today,
        };
      })
      .filter((item) => item.date >= from && item.date <= to);
  }

  private async safetyActions(
    principal: Principal,
    range: { gte: Date; lte: Date },
    today: string,
  ): Promise<CalendarItem[]> {
    const rows = await this.services.prisma.safetyCommissionAction.findMany({
      where: { AND: [safetyActionScope(principal), { dueDate: range }] },
      include: { store: STORE },
      take: 500,
    });
    return rows.map((row) => {
      const date = isoDay(row.dueDate);
      return {
        kind: 'SAFETY_ACTION',
        date,
        title: row.action,
        store: storeLabel(row.store),
        link: '/juridique/commission-securite',
        overdue: row.status !== 'DONE' && date < today,
      };
    });
  }

  private async hrDates(
    principal: Principal,
    range: { gte: Date; lte: Date },
  ): Promise<CalendarItem[]> {
    const rows = await this.services.prisma.disciplinaryRequest.findMany({
      where: {
        AND: [
          sanctionDetailScope(principal),
          { anonymizedAt: null },
          { OR: [{ convocationDate: range }, { interviewDate: range }] },
        ],
      },
      include: { store: STORE },
      take: 500,
    });
    const inRange = (value: Date | null): value is Date =>
      value !== null && value >= range.gte && value <= range.lte;
    return rows.flatMap((row) => {
      const items: CalendarItem[] = [];
      const base = {
        title: row.number,
        store: storeLabel(row.store),
        link: `/rh/sanctions/${row.id}`,
        overdue: false,
      };
      if (inRange(row.convocationDate))
        items.push({ ...base, kind: 'HR_CONVOCATION', date: isoDay(row.convocationDate) });
      if (inRange(row.interviewDate))
        items.push({ ...base, kind: 'HR_INTERVIEW', date: isoDay(row.interviewDate) });
      return items;
    });
  }

  private async trainings(
    principal: Principal,
    range: { gte: Date; lte: Date },
  ): Promise<CalendarItem[]> {
    const rows = await this.services.prisma.staffRequest.findMany({
      where: {
        AND: [
          staffRequestScope(principal),
          { kind: 'TRAINING', desiredDate: range, status: { not: 'REFUSED' } },
        ],
      },
      include: { store: STORE, training: { select: { title: true } } },
      take: 500,
    });
    return rows.flatMap((row): CalendarItem[] =>
      row.desiredDate
        ? [
            {
              kind: 'TRAINING',
              date: isoDay(row.desiredDate),
              title: row.training?.title ?? 'Formation',
              store: storeLabel(row.store),
              link: '/formations',
              overdue: false,
            },
          ]
        : [],
    );
  }
}
