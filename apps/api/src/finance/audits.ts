import type {
  auditModelInputSchema,
  financeAuditListQuerySchema,
  actionPlanInputSchema,
  actionPlanUpdateSchema,
} from '@portail/shared';
import {
  AUDIT_LEVEL_LABELS,
  AUDIT_LEVELS,
  auditSectionSchema,
  auditThresholdsSchema,
  computeAuditScore,
  isActionOverdue,
  itemOutcome,
  OPEN_ACTION_STATUSES,
  type ActionPlanDto,
  type AuditAnswers,
  type AuditModelDto,
  type AuditSection,
  type FinanceAuditDetail,
  type FinanceAuditStats,
  type FinanceAuditSummary,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { canFinance, financeAuditScope, isStoreView } from '../policy/finance.js';
import type { Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { dayDate, isoDay, nextNumber, todayInParis } from './numbers.js';

export type FinanceAuditQuery = z.output<typeof financeAuditListQuerySchema>;

/** Copie du modèle conservée dans chaque audit (nom, version, sections). */
const snapshotSchema = z.object({
  name: z.string(),
  version: z.number().int(),
  sections: z.array(auditSectionSchema),
});
type Snapshot = z.output<typeof snapshotSchema>;

const STORE_SELECT = {
  select: { id: true, gescode: true, name: true, banner: true, legalEntityId: true },
} as const;
const INCLUDE = {
  store: STORE_SELECT,
  actionPlans: { orderBy: [{ dueDate: 'asc' as const }, { createdAt: 'asc' as const }] },
} satisfies Prisma.FinanceAuditInclude;
type AuditRow = Prisma.FinanceAuditGetPayload<{ include: typeof INCLUDE }>;

function parseSnapshot(value: Prisma.JsonValue): Snapshot {
  return snapshotSchema.parse(value);
}

function parseAnswers(value: Prisma.JsonValue): AuditAnswers {
  const parsed = z.record(z.string(), z.unknown()).safeParse(value);
  if (!parsed.success) return {};
  const answers: AuditAnswers = {};
  for (const [key, raw] of Object.entries(parsed.data)) {
    const answer = z
      .object({
        value: z.string().nullable().default(null),
        amountCents: z.number().int().nullable().default(null),
        comment: z.string().nullable().default(null),
      })
      .safeParse(raw);
    if (answer.success) answers[key] = answer.data;
  }
  return answers;
}

function toPlan(plan: AuditRow['actionPlans'][number], today: string): ActionPlanDto {
  const dueDate = isoDay(plan.dueDate);
  return {
    id: plan.id,
    action: plan.action,
    itemKey: plan.itemKey,
    priority: plan.priority,
    dueDate,
    owner: plan.owner,
    status: plan.status,
    overdue: isActionOverdue(dueDate, plan.status, today),
    updatedAt: plan.updatedAt.toISOString(),
  };
}

/**
 * Audits de magasin (docs/04) : modèle versionné, copie du modèle dans chaque audit, score et
 * niveau calculés ici (un item critique non conforme interdit « Satisfaisant »), plans d'action.
 */
export class FinanceAuditService {
  constructor(private readonly services: AppServices) {}

  // ─── Modèles ──────────────────────────────────────────────────────────────────────────────────

  private toModel(
    row: {
      id: string;
      version: number;
      name: string;
      sections: Prisma.JsonValue;
      createdAt: Date;
      createdBy: string;
    },
    currentVersion: number,
  ): AuditModelDto {
    return {
      id: row.id,
      version: row.version,
      name: row.name,
      sections: z.array(auditSectionSchema).parse(row.sections),
      createdAt: row.createdAt.toISOString(),
      createdBy: row.createdBy,
      isCurrent: row.version === currentVersion,
    };
  }

  async currentModel(): Promise<AuditModelDto> {
    const row = await this.services.prisma.financeAuditModel.findFirst({
      orderBy: { version: 'desc' },
    });
    if (!row) throw new AppError('NOT_FOUND', 'Aucun modèle d’audit n’est publié.');
    return this.toModel(row, row.version);
  }

  async models(): Promise<AuditModelDto[]> {
    const rows = await this.services.prisma.financeAuditModel.findMany({
      orderBy: { version: 'desc' },
    });
    const current = rows[0]?.version ?? 0;
    return rows.map((row) => this.toModel(row, current));
  }

  /** Publie une nouvelle version ; les versions précédentes et les audits existants sont intacts. */
  async publishModel(
    principal: Principal,
    input: z.output<typeof auditModelInputSchema>,
    request: FastifyRequest,
  ): Promise<AuditModelDto> {
    if (!canFinance(principal, 'finance.audit.model.edit')) throw new AppError('FORBIDDEN');
    const { prisma, audit } = this.services;
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const author = [person.firstName, person.lastName].filter(Boolean).join(' ') || principal.login;
    const row = await prisma.$transaction(async (tx) => {
      // Verrou : deux publications simultanées ne prennent pas le même numéro de version.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('finance-audit-model'))`;
      const last = await tx.financeAuditModel.findFirst({ orderBy: { version: 'desc' } });
      const created = await tx.financeAuditModel.create({
        data: {
          version: (last?.version ?? 0) + 1,
          name: input.name,
          sections: input.sections,
          createdById: principal.userId,
          createdBy: author,
        },
      });
      await audit.record(
        {
          action: 'finance.audit.model.publish',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'finance-audit-model',
          resourceId: created.id,
          after: { version: created.version, name: created.name },
          request,
        },
        tx,
      );
      return created;
    });
    return this.toModel(row, row.version);
  }

  // ─── Audits ───────────────────────────────────────────────────────────────────────────────────

  private where(principal: Principal, query: Partial<FinanceAuditQuery>) {
    const and: Prisma.FinanceAuditWhereInput[] = [financeAuditScope(principal)];
    if (query.from) and.push({ auditDate: { gte: dayDate(query.from) } });
    if (query.to) and.push({ auditDate: { lte: dayDate(query.to) } });
    if (query.storeIds?.length) and.push({ storeId: { in: query.storeIds } });
    if (query.banner) and.push({ store: { banner: query.banner } });
    if (query.regionalManagerId)
      and.push({ store: { regionalManagerId: query.regionalManagerId } });
    if (query.regionalDirectorId)
      and.push({ store: { regionalManager: { managerId: query.regionalDirectorId } } });
    if (query.status) and.push({ status: query.status });
    if (query.level) and.push({ level: query.level });
    return { AND: and };
  }

  /** Le magasin ne voit les plans d'action que si la configuration le permet. */
  private async plansVisible(principal: Principal): Promise<boolean> {
    if (!isStoreView(principal)) return true;
    return (await this.services.settings.auditSettings()).storeSeesActionPlans;
  }

  private canEdit(
    principal: Principal,
    row: { status: string; auditorId: string; store: { id: string; legalEntityId: string } },
  ) {
    return (
      row.status === 'DRAFT' &&
      canFinance(principal, 'finance.audit.create', row.store) &&
      (row.auditorId === principal.userId || principal.permissions.has('admin'))
    );
  }

  private toSummary(row: AuditRow, withPlans: boolean, today: string): FinanceAuditSummary {
    const snapshot = parseSnapshot(row.modelSnapshot);
    const open = row.actionPlans.filter((plan) => OPEN_ACTION_STATUSES.includes(plan.status));
    return {
      id: row.id,
      number: row.number,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      auditDate: isoDay(row.auditDate),
      auditor: row.auditorName,
      status: row.status,
      modelName: snapshot.name,
      modelVersion: snapshot.version,
      scoreBp: row.scoreBp,
      level: row.level,
      criticalFailures: row.criticalItems.length,
      validatedAt: row.validatedAt?.toISOString() ?? null,
      ...(withPlans
        ? {
            openActions: open.length,
            overdueActions: open.filter((plan) =>
              isActionOverdue(isoDay(plan.dueDate), plan.status, today),
            ).length,
          }
        : {}),
    };
  }

  async list(principal: Principal, query: FinanceAuditQuery) {
    const { prisma } = this.services;
    const where = this.where(principal, query);
    const [rows, total, withPlans] = await Promise.all([
      prisma.financeAudit.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ auditDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.financeAudit.count({ where }),
      this.plansVisible(principal),
    ]);
    const today = todayInParis();
    return {
      items: rows.map((row) => this.toSummary(row, withPlans, today)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  private async load(principal: Principal, id: string): Promise<AuditRow> {
    const row = await this.services.prisma.financeAudit.findFirst({
      where: { id, ...financeAuditScope(principal) },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Audit introuvable.');
    return row;
  }

  async detail(principal: Principal, id: string): Promise<FinanceAuditDetail> {
    const row = await this.load(principal, id);
    const withPlans = await this.plansVisible(principal);
    const today = todayInParis();
    const snapshot = parseSnapshot(row.modelSnapshot);
    const settings = await this.services.settings.auditSettings();
    const thresholds = auditThresholdsSchema.safeParse(row.thresholds);
    return {
      ...this.toSummary(row, withPlans, today),
      sections: snapshot.sections,
      answers: parseAnswers(row.answers),
      thresholds: thresholds.success ? thresholds.data : settings.thresholds,
      generalComment: row.generalComment,
      compliant: row.compliantCount,
      nonCompliant: row.nonCompliantCount,
      criticalItems: row.criticalItems,
      ...(withPlans ? { actionPlans: row.actionPlans.map((plan) => toPlan(plan, today)) } : {}),
      canEdit: this.canEdit(principal, row),
    };
  }

  /** Nouvel audit (brouillon) sur la version courante du modèle, copiée dans l'audit. */
  async create(
    principal: Principal,
    input: { storeId: string; auditDate: string },
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const store = await prisma.store.findUnique({ where: { id: input.storeId } });
    if (!store || !canFinance(principal, 'finance.audit.create', store))
      throw new AppError('FORBIDDEN');
    if (input.auditDate > todayInParis())
      throw new AppError('VALIDATION_ERROR', 'La date de l’audit ne peut pas être dans le futur.', [
        { path: 'auditDate', message: 'Date dans le futur.' },
      ]);
    const model = await prisma.financeAuditModel.findFirst({ orderBy: { version: 'desc' } });
    if (!model) throw new AppError('CONFLICT', 'Aucun modèle d’audit n’est publié.');
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const auditorName =
      [person.firstName, person.lastName].filter(Boolean).join(' ') || principal.login;
    const snapshot: Snapshot = {
      name: model.name,
      version: model.version,
      sections: z.array(auditSectionSchema).parse(model.sections),
    };
    return prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, 'AUD', Number(input.auditDate.slice(0, 4)), 4);
      const row = await tx.financeAudit.create({
        data: {
          number,
          storeId: store.id,
          modelId: model.id,
          modelSnapshot: snapshot,
          auditDate: dayDate(input.auditDate),
          auditorId: principal.userId,
          auditorName,
        },
      });
      await audit.record(
        {
          action: 'finance.audit.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'finance-audit',
          resourceId: row.id,
          after: { number, storeId: store.id, modelVersion: model.version },
          request,
        },
        tx,
      );
      return row;
    });
  }

  /** Sauvegarde du brouillon (automatique côté écran) : réponses limitées aux items du modèle copié. */
  async saveDraft(
    principal: Principal,
    id: string,
    input: { answers: AuditAnswers; generalComment?: string | null | undefined },
  ) {
    const row = await this.load(principal, id);
    if (!this.canEdit(principal, row))
      throw new AppError(
        row.status === 'DRAFT' ? 'FORBIDDEN' : 'CONFLICT',
        'Cet audit n’est plus modifiable.',
      );
    const snapshot = parseSnapshot(row.modelSnapshot);
    const items = new Map(
      snapshot.sections.flatMap((section) => section.items).map((item) => [item.key, item]),
    );
    const issues: { path: string; message: string }[] = [];
    for (const [key, answer] of Object.entries(input.answers)) {
      const item = items.get(key);
      if (!item) {
        issues.push({ path: `answers.${key}`, message: 'Item inconnu dans ce modèle.' });
        continue;
      }
      const value = answer.value;
      if (value === null || value === '') continue;
      const allowed =
        item.type === 'COMPLIANCE'
          ? ['COMPLIANT', 'NON_COMPLIANT', 'NA']
          : item.type === 'YES_NO'
            ? ['YES', 'NO']
            : item.type === 'CHOICE'
              ? item.options
              : null;
      if (allowed && !allowed.includes(value))
        issues.push({ path: `answers.${key}`, message: 'Réponse non prévue pour cet item.' });
    }
    if (issues.length) throw new AppError('VALIDATION_ERROR', 'Réponses invalides.', issues);
    const merged = { ...parseAnswers(row.answers), ...input.answers };
    await this.services.prisma.financeAudit.update({
      where: { id },
      data: {
        answers: merged,
        ...(input.generalComment !== undefined ? { generalComment: input.generalComment } : {}),
      },
    });
    return { savedAt: new Date().toISOString() };
  }

  /** Validation : toutes les réponses attendues, score et niveau calculés ici, seuils figés. */
  async validate(principal: Principal, id: string, request: FastifyRequest) {
    const { prisma, audit, settings, notifications } = this.services;
    const row = await this.load(principal, id);
    if (!this.canEdit(principal, row))
      throw new AppError('CONFLICT', 'Cet audit n’est plus modifiable.');
    const snapshot = parseSnapshot(row.modelSnapshot);
    const answers = parseAnswers(row.answers);
    const { thresholds } = await settings.auditSettings();
    const score = computeAuditScore(snapshot.sections, answers, thresholds);
    if (score.missing > 0) {
      const missing = snapshot.sections
        .flatMap((section) => section.items)
        .filter((item) => itemOutcome(item, answers[item.key]) === 'MISSING')
        .map((item) => ({ path: `answers.${item.key}`, message: `Sans réponse : ${item.label}` }));
      throw new AppError(
        'VALIDATION_ERROR',
        `${String(score.missing)} item(s) sans réponse : complétez l’audit avant de le valider.`,
        missing,
      );
    }
    await prisma.$transaction(async (tx) => {
      const updated = await tx.financeAudit.updateMany({
        where: { id, status: 'DRAFT' },
        data: {
          status: 'VALIDATED',
          validatedAt: new Date(),
          thresholds: thresholds,
          scoreBp: score.scoreBp,
          level: score.level,
          compliantCount: score.compliant,
          nonCompliantCount: score.nonCompliant,
          criticalItems: score.criticalFailures,
        },
      });
      if (updated.count === 0) throw new AppError('CONFLICT', 'Cet audit a déjà été validé.');
      await audit.record(
        {
          action: 'finance.audit.validate',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'finance-audit',
          resourceId: id,
          after: { scoreBp: score.scoreBp, level: score.level, critical: score.criticalFailures },
          request,
        },
        tx,
      );
      const storeAccounts = await notifications.storeAccounts(row.storeId, tx);
      await notifications.notify(
        storeAccounts,
        {
          type: 'finance.audit.validated',
          title: `Résultat d’audit – ${row.number}`,
          body: 'Le résultat de l’audit de votre magasin est disponible.',
          link: `/finance/audits/${id}`,
        },
        { mail: false, db: tx },
      );
    });
    return this.detail(principal, id);
  }

  // ─── Plans d'action ───────────────────────────────────────────────────────────────────────────

  private canManagePlans(principal: Principal, row: AuditRow): boolean {
    return canFinance(principal, 'finance.audit.create', row.store);
  }

  async addPlan(
    principal: Principal,
    id: string,
    input: z.output<typeof actionPlanInputSchema>,
    request: FastifyRequest,
  ) {
    const row = await this.load(principal, id);
    if (!this.canManagePlans(principal, row)) throw new AppError('FORBIDDEN');
    if (input.itemKey) {
      const keys = parseSnapshot(row.modelSnapshot).sections.flatMap((section) =>
        section.items.map((item) => item.key),
      );
      if (!keys.includes(input.itemKey))
        throw new AppError('VALIDATION_ERROR', 'Item inconnu dans ce modèle.');
    }
    const plan = await this.services.prisma.$transaction(async (tx) => {
      const created = await tx.auditActionPlan.create({
        data: {
          auditId: id,
          action: input.action,
          itemKey: input.itemKey,
          priority: input.priority,
          dueDate: dayDate(input.dueDate),
          owner: input.owner,
          createdById: principal.userId,
        },
      });
      await this.services.audit.record(
        {
          action: 'finance.audit.plan.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'finance-audit',
          resourceId: id,
          after: { planId: created.id, ...input },
          request,
        },
        tx,
      );
      return created;
    });
    return toPlan(plan, todayInParis());
  }

  async updatePlan(
    principal: Principal,
    id: string,
    planId: string,
    input: z.output<typeof actionPlanUpdateSchema>,
    request: FastifyRequest,
  ) {
    const row = await this.load(principal, id);
    if (!this.canManagePlans(principal, row)) throw new AppError('FORBIDDEN');
    const existing = row.actionPlans.find((plan) => plan.id === planId);
    if (!existing) throw new AppError('NOT_FOUND', 'Plan d’action introuvable.');
    const plan = await this.services.prisma.$transaction(async (tx) => {
      const updated = await tx.auditActionPlan.update({
        where: { id: planId },
        data: {
          ...(input.status ? { status: input.status } : {}),
          ...(input.priority ? { priority: input.priority } : {}),
          ...(input.owner ? { owner: input.owner } : {}),
          ...(input.action ? { action: input.action } : {}),
          ...(input.dueDate ? { dueDate: dayDate(input.dueDate), dueNotifiedAt: null } : {}),
        },
      });
      await this.services.audit.record(
        {
          action: 'finance.audit.plan.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'finance-audit',
          resourceId: id,
          before: { status: existing.status, dueDate: isoDay(existing.dueDate) },
          after: { planId, ...input },
          request,
        },
        tx,
      );
      return updated;
    });
    return toPlan(plan, todayInParis());
  }

  /** Notifications d'échéance (tâche de fond) : une fois par plan, à l'auditeur et au créateur. */
  async notifyDuePlans(now = new Date()): Promise<number> {
    const { prisma, notifications } = this.services;
    const today = todayInParis(now);
    const due = await prisma.auditActionPlan.findMany({
      where: {
        status: { in: [...OPEN_ACTION_STATUSES] },
        dueNotifiedAt: null,
        dueDate: { lte: dayDate(today) },
        audit: { status: 'VALIDATED' },
      },
      include: { audit: { select: { id: true, number: true, auditorId: true } } },
      take: 200,
    });
    for (const plan of due) {
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.auditActionPlan.updateMany({
          where: { id: plan.id, dueNotifiedAt: null },
          data: { dueNotifiedAt: now },
        });
        if (claimed.count === 0) return;
        await notifications.notify(
          [plan.audit.auditorId, plan.createdById],
          {
            type: 'finance.audit.plan.due',
            title: `Plan d’action à échéance – ${plan.audit.number}`,
            body: plan.action.slice(0, 200),
            link: `/finance/audits/${plan.audit.id}`,
          },
          { db: tx },
        );
      });
    }
    return due.length;
  }

  // ─── Statistiques ─────────────────────────────────────────────────────────────────────────────

  async stats(
    principal: Principal,
    query: Partial<FinanceAuditQuery>,
    groupBy: 'banner' | 'manager' | 'director' | 'month',
  ): Promise<FinanceAuditStats> {
    const rows = await this.services.prisma.financeAudit.findMany({
      where: { AND: [this.where(principal, query), { status: 'VALIDATED' }] },
      select: {
        id: true,
        number: true,
        auditDate: true,
        scoreBp: true,
        level: true,
        modelSnapshot: true,
        answers: true,
        store: {
          select: {
            gescode: true,
            name: true,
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
        actionPlans: true,
      },
    });
    const groups = new Map<
      string,
      { key: string; label: string; scores: number[]; count: number }
    >();
    const nonCompliant = new Map<
      string,
      { key: string; label: string; count: number; critical: boolean }
    >();
    const today = todayInParis();
    const overdue: FinanceAuditStats['overdueActions'] = [];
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
            : groupBy === 'director'
              ? [
                  director?.id ?? 'none',
                  director ? `${director.firstName} ${director.lastName}` : 'Sans DR',
                ]
              : [isoDay(row.auditDate).slice(0, 7), isoDay(row.auditDate).slice(0, 7)];
      const group = groups.get(key) ?? { key, label, scores: [], count: 0 };
      group.count += 1;
      if (row.scoreBp !== null) group.scores.push(row.scoreBp);
      groups.set(key, group);

      const snapshot = parseSnapshot(row.modelSnapshot);
      const answers = parseAnswers(row.answers);
      for (const item of snapshot.sections.flatMap((section: AuditSection) => section.items)) {
        if (itemOutcome(item, answers[item.key]) !== 'NON_COMPLIANT') continue;
        const entry = nonCompliant.get(item.key) ?? {
          key: item.key,
          label: item.label,
          count: 0,
          critical: item.critical,
        };
        entry.count += 1;
        nonCompliant.set(item.key, entry);
      }
      for (const plan of row.actionPlans) {
        const dueDate = isoDay(plan.dueDate);
        if (!isActionOverdue(dueDate, plan.status, today)) continue;
        overdue.push({
          id: plan.id,
          auditId: row.id,
          auditNumber: row.number,
          store: `${row.store.gescode} – ${row.store.name}`,
          action: plan.action,
          owner: plan.owner,
          priority: plan.priority,
          dueDate,
        });
      }
    }
    // Moyenne des scores en points de base, arrondie en entier (pas de flottant).
    const mean = (values: number[]) => {
      if (values.length === 0) return null;
      const total = values.reduce((sum, value) => sum + value, 0);
      return Math.floor((2 * total + values.length) / (2 * values.length));
    };
    return {
      count: rows.length,
      averageScoreBp: mean(rows.flatMap((row) => (row.scoreBp === null ? [] : [row.scoreBp]))),
      byLevel: AUDIT_LEVELS.map((level) => ({
        key: level,
        label: AUDIT_LEVEL_LABELS[level],
        count: rows.filter((row) => row.level === level).length,
      })),
      byGroup: [...groups.values()]
        .map((group) => ({
          key: group.key,
          label: group.label,
          count: group.count,
          averageScoreBp: mean(group.scores),
        }))
        .sort((a, b) =>
          groupBy === 'month'
            ? a.key.localeCompare(b.key)
            : b.count - a.count || a.label.localeCompare(b.label),
        ),
      topNonCompliant: [...nonCompliant.values()].sort((a, b) => b.count - a.count).slice(0, 15),
      overdueActions: overdue.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    };
  }
}
