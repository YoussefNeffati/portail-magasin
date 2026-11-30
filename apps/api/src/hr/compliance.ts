import { CLOSED_SANCTION_STATUSES, type AlertBaseDate, type AlertRule } from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import { dayDate, isoDay, todayInParis } from '../finance/numbers.js';
import type { Prisma } from '../generated/prisma/client.js';
import { storeScope, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { HrMailer } from './mailer.js';
import type { SanctionService } from './sanctions.js';

const LAST_RUN_KEY = 'hr.dailyLastRun';

export interface PersonCriteria {
  firstName: string;
  lastName: string;
  employeeNumber?: string | null | undefined;
}

function hourInParis(now: Date): number {
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(now)
    .find((part) => part.type === 'hour')?.value;
  return Number(hour ?? '0');
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCMonth(result.getUTCMonth() + months);
  return result;
}

/**
 * Conformité RH (prompt 05, tâches 4, 9, 10) :
 * - alertes de délai quotidiennes, **uniquement** d'après les règles en configuration (E2) ;
 * - conservation : anonymisation des dossiers expirés selon la durée configurée (E1), tracée ;
 * - droits des personnes : export et anonymisation d'un salarié, tracés.
 */
export class HrComplianceService {
  private readonly mailer: HrMailer;

  constructor(
    private readonly services: AppServices,
    private readonly sanctions: SanctionService,
  ) {
    this.mailer = new HrMailer(services);
  }

  /** Tâche de fond : une exécution par jour, à partir de l'heure configurée (Paris). */
  async runDaily(now = new Date()): Promise<{ alerts: number; purged: number } | null> {
    const { settings } = this.services;
    const today = todayInParis(now);
    const hour = (await settings.hrNumber('hr.alertHour', 8)) ?? 8;
    if (hourInParis(now) < hour) return null;
    if ((await settings.getJson(LAST_RUN_KEY)) === today) return null;
    await settings.setJson(LAST_RUN_KEY, today, null);
    const alerts = await this.checkAlerts(now);
    const purged = await this.purgeExpired(now);
    return { alerts, purged };
  }

  private baseDate(
    rule: AlertRule,
    row: {
      factsDate: Date;
      findingDate: Date;
      createdAt: Date;
      convocationDate: Date | null;
      interviewDate: Date | null;
    },
  ): string | null {
    const dates: Record<AlertBaseDate, Date | null> = {
      FACTS: row.factsDate,
      FINDING: row.findingDate,
      FILING: dayDate(todayInParis(row.createdAt)),
      CONVOCATION: row.convocationDate,
      INTERVIEW: row.interviewDate,
    };
    const date = dates[rule.baseDate];
    return date ? isoDay(date) : null;
  }

  /** Alertes de délai : règle par règle, une seule alerte par dossier et par règle. */
  async checkAlerts(now = new Date()): Promise<number> {
    const { prisma, settings, notifications } = this.services;
    const rules = (await settings.alertRules()).filter((rule) => rule.isActive);
    if (rules.length === 0) return 0;
    const today = todayInParis(now);
    const rows = await prisma.disciplinaryRequest.findMany({
      where: { status: { notIn: [...CLOSED_SANCTION_STATUSES] }, anonymizedAt: null },
      include: {
        alerts: { select: { ruleId: true } },
        store: {
          select: {
            gescode: true,
            legalEntityId: true,
            hrOfficer: { select: { id: true, email: true, isActive: true } },
          },
        },
      },
    });
    let sent = 0;
    for (const row of rows) {
      for (const rule of rules) {
        if (!rule.whileStatuses.includes(row.status)) continue;
        if (row.alerts.some((alert) => alert.ruleId === rule.id)) continue;
        const base = this.baseDate(rule, row);
        if (!base) continue;
        const due = isoDay(new Date(dayDate(base).getTime() + rule.days * 86_400_000));
        if (due > today) continue;
        await prisma.$transaction(async (tx) => {
          const created = await tx.disciplinaryAlert.createMany({
            data: [{ requestId: row.id, ruleId: rule.id }],
            skipDuplicates: true,
          });
          if (created.count === 0) return;
          // Chargé(e) RH du magasin (compte relié à sa fiche) ; à défaut, le service RH.
          const officerUsers = row.store.hrOfficer
            ? (
                await tx.user.findMany({
                  where: { personId: row.store.hrOfficer.id, isActive: true, kind: 'PERSON' },
                  select: { id: true },
                })
              ).map((user) => user.id)
            : [];
          const recipients = officerUsers.length
            ? officerUsers
            : await notifications.spaceHandlers(
                'HR',
                row.store.legalEntityId,
                'hr.sanction.process',
                tx,
              );
          await notifications.notify(
            recipients,
            {
              type: 'hr.sanction.alert',
              title: `Alerte de délai – ${row.number}`,
              body: `${rule.label} (magasin ${row.store.gescode}).`,
              link: `/rh/sanctions/${row.id}`,
            },
            { db: tx },
          );
          if (
            officerUsers.length === 0 &&
            row.store.hrOfficer?.isActive &&
            row.store.hrOfficer.email
          )
            await this.mailer.alertMail(tx, row.id, rule.label, [row.store.hrOfficer.email]);
          await tx.disciplinaryEvent.create({
            data: {
              requestId: row.id,
              type: 'ALERT',
              authorLabel: 'Portail',
              text: `Alerte de délai : ${rule.label}`,
              visibleToStore: false,
            },
          });
        });
        sent += 1;
      }
    }
    return sent;
  }

  /** Conservation : rien n'est purgé tant que la durée n'est pas fixée (E1). */
  async purgeExpired(now = new Date()): Promise<number> {
    const { prisma, settings, audit, adapters } = this.services;
    let count = 0;
    const sanctionMonths = await settings.hrNumber('hr.sanctionRetentionMonths', null);
    if (sanctionMonths) {
      const limit = addMonths(now, -sanctionMonths);
      const expired = await prisma.disciplinaryRequest.findMany({
        where: { closedAt: { lt: limit }, anonymizedAt: null },
        select: { id: true, number: true },
      });
      for (const row of expired) {
        const keys = await prisma.$transaction(async (tx) => {
          const storageKeys = await this.sanctions.anonymize(tx, row.id);
          await audit.record(
            {
              action: 'hr.retention.anonymize',
              outcome: 'SUCCESS',
              actor: null,
              resourceType: 'disciplinary-request',
              resourceId: row.id,
              metadata: { number: row.number, retentionMonths: sanctionMonths },
            },
            tx,
          );
          return storageKeys;
        });
        await Promise.all(keys.map((key) => adapters.storage.delete(key)));
        count += 1;
      }
    }
    const inspectionMonths = await settings.hrNumber('hr.inspectionRetentionMonths', null);
    if (inspectionMonths) {
      const limit = addMonths(now, -inspectionMonths);
      const expired = await prisma.laborInspectionVisit.findMany({
        where: { closedAt: { lt: limit }, anonymizedAt: null },
        select: { id: true, number: true },
      });
      for (const row of expired) {
        await prisma.$transaction(async (tx) => {
          await this.anonymizeInspection(tx, row.id);
          await audit.record(
            {
              action: 'hr.retention.anonymize',
              outcome: 'SUCCESS',
              actor: null,
              resourceType: 'labor-inspection',
              resourceId: row.id,
              metadata: { number: row.number, retentionMonths: inspectionMonths },
            },
            tx,
          );
        });
        count += 1;
      }
    }
    return count;
  }

  private async anonymizeInspection(tx: Prisma.TransactionClient, id: string) {
    await tx.inspectionFollowUp.updateMany({
      where: { visitId: id },
      data: { text: '[anonymisé]' },
    });
    await tx.laborInspectionVisit.update({
      where: { id },
      data: {
        inspectorName: 'ANONYMISÉ',
        comment: '[anonymisé]',
        declarantName: null,
        declarantRole: null,
        anonymizedAt: new Date(),
      },
    });
  }

  // ─── Droits des personnes (administrateur) ────────────────────────────────────────────────────

  private personWhere(
    principal: Principal,
    criteria: PersonCriteria,
  ): Prisma.DisciplinaryRequestWhereInput {
    return {
      store: storeScope(principal),
      anonymizedAt: null,
      employeeFirstName: { equals: criteria.firstName.trim(), mode: 'insensitive' },
      employeeLastName: { equals: criteria.lastName.trim(), mode: 'insensitive' },
      ...(criteria.employeeNumber ? { employeeNumber: criteria.employeeNumber.trim() } : {}),
    };
  }

  /** Recherche des salariés cités dans des dossiers (nom ou matricule), dans le périmètre. */
  async searchPersons(principal: Principal, q: string, request: FastifyRequest) {
    const text = q.trim();
    if (text.length < 2)
      throw new AppError('VALIDATION_ERROR', 'Saisissez deux caractères au moins.');
    const rows = await this.services.prisma.disciplinaryRequest.findMany({
      where: {
        store: storeScope(principal),
        anonymizedAt: null,
        OR: [
          { employeeLastName: { contains: text, mode: 'insensitive' } },
          { employeeFirstName: { contains: text, mode: 'insensitive' } },
          { employeeNumber: text },
        ],
      },
      select: {
        number: true,
        employeeFirstName: true,
        employeeLastName: true,
        employeeNumber: true,
      },
      take: 200,
    });
    await this.services.audit.record({
      action: 'hr.rights.search',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'disciplinary-request',
      metadata: { results: rows.length },
      request,
    });
    const people = new Map<
      string,
      { firstName: string; lastName: string; employeeNumber: string | null; requests: string[] }
    >();
    for (const row of rows) {
      const key = `${row.employeeFirstName.toLowerCase()}|${row.employeeLastName.toLowerCase()}|${row.employeeNumber ?? ''}`;
      const entry = people.get(key) ?? {
        firstName: row.employeeFirstName,
        lastName: row.employeeLastName,
        employeeNumber: row.employeeNumber,
        requests: [],
      };
      entry.requests.push(row.number);
      people.set(key, entry);
    }
    return { items: [...people.values()] };
  }

  /** Export de toutes les données d'un salarié (dossiers, chronologie complète, pièces). */
  async exportPerson(principal: Principal, criteria: PersonCriteria, request: FastifyRequest) {
    const rows = await this.services.prisma.disciplinaryRequest.findMany({
      where: this.personWhere(principal, criteria),
      include: {
        store: { select: { gescode: true, name: true } },
        events: { orderBy: { createdAt: 'asc' } },
        attachments: { select: { fileName: true, contentType: true, size: true, createdAt: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    await this.services.audit.record({
      action: 'hr.rights.export',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'disciplinary-request',
      metadata: { requests: rows.map((row) => row.number) },
      request,
    });
    return {
      generatedAt: new Date().toISOString(),
      person: criteria,
      requests: rows.map(({ storeId: _storeId, createdById: _createdById, ...row }) => row),
    };
  }

  /** Anonymisation à la demande (exercice des droits) : dossiers du salarié, pièces supprimées. */
  async anonymizePerson(principal: Principal, criteria: PersonCriteria, request: FastifyRequest) {
    const { prisma, audit, adapters } = this.services;
    const rows = await prisma.disciplinaryRequest.findMany({
      where: this.personWhere(principal, criteria),
      select: { id: true, number: true },
    });
    const keys: string[] = [];
    for (const row of rows) {
      keys.push(
        ...(await prisma.$transaction(async (tx) => {
          const storageKeys = await this.sanctions.anonymize(tx, row.id);
          await audit.record(
            {
              action: 'hr.rights.anonymize',
              outcome: 'SUCCESS',
              actor: actorOf(principal),
              resourceType: 'disciplinary-request',
              resourceId: row.id,
              metadata: { number: row.number },
              request,
            },
            tx,
          );
          return storageKeys;
        })),
      );
    }
    await Promise.all(keys.map((key) => adapters.storage.delete(key)));
    return { anonymized: rows.length };
  }
}
