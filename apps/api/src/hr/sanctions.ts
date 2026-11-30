import {
  CLOSED_SANCTION_STATUSES,
  SANCTION_ACTION_FROM,
  SANCTION_ACTION_LABELS,
  SANCTION_ACTION_TO,
  SANCTION_DECISION_LABELS,
  SANCTION_STATUS_LABELS,
  type SanctionAction,
  type SanctionDetail,
  type SanctionEvent,
  type SanctionStats,
  type SanctionStatusItem,
  type SanctionSummary,
  type sanctionCreateSchema,
  type sanctionListQuerySchema,
  type sanctionTransitionSchema,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { generateStorageKey } from '../adapters/index.js';
import { declarantColumns, type DeclarantColumns } from '../declarant.js';
import { AppError } from '../errors.js';
import { dayDate, isoDay, nextNumber, todayInParis } from '../finance/numbers.js';
import type { Prisma, SanctionStatus } from '../generated/prisma/client.js';
import { displayName, MAX_ATTACHMENT_BYTES, sha256Hex, sniffType } from '../interventions/files.js';
import { discrepancyScope } from '../policy/finance.js';
import { canHr, sanctionDetailScope, sanctionStatusScope } from '../policy/hr.js';
import { storeScope, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { HrMailer } from './mailer.js';

type Tx = Prisma.TransactionClient;
export type SanctionCreateInput = z.output<typeof sanctionCreateSchema>;
export type SanctionQuery = z.output<typeof sanctionListQuerySchema>;
export type SanctionTransitionInput = z.output<typeof sanctionTransitionSchema>;

const STORE_SELECT = {
  select: {
    id: true,
    gescode: true,
    name: true,
    banner: true,
    legalEntityId: true,
    hrOfficerId: true,
    regionalManagerId: true,
  },
} as const;
const INCLUDE = {
  store: STORE_SELECT,
  attachments: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.DisciplinaryRequestInclude;
type Row = Prisma.DisciplinaryRequestGetPayload<{ include: typeof INCLUDE }>;

/** Statuts où le déposant (magasin, MR) peut encore compléter le dossier. */
const REQUESTER_OPEN: readonly SanctionStatus[] = ['NEW', 'INFO_REQUESTED'];
const ANONYMIZED = 'ANONYMISÉ';

export function sanctionWhere(
  base: Prisma.DisciplinaryRequestWhereInput,
  query: Partial<SanctionQuery>,
): Prisma.DisciplinaryRequestWhereInput {
  const and: Prisma.DisciplinaryRequestWhereInput[] = [base];
  if (query.from) and.push({ createdAt: { gte: dayDate(query.from) } });
  if (query.to) and.push({ createdAt: { lt: new Date(dayDate(query.to).getTime() + 86_400_000) } });
  if (query.storeIds?.length) and.push({ storeId: { in: query.storeIds } });
  if (query.banner) and.push({ store: { banner: query.banner } });
  if (query.regionalManagerId) and.push({ store: { regionalManagerId: query.regionalManagerId } });
  if (query.regionalDirectorId)
    and.push({ store: { regionalManager: { managerId: query.regionalDirectorId } } });
  if (query.statuses?.length) and.push({ status: { in: query.statuses } });
  if (query.misconduct) and.push({ misconductCodes: { has: query.misconduct } });
  if (query.q)
    and.push({
      OR: [
        { number: { contains: query.q, mode: 'insensitive' } },
        { employeeLastName: { contains: query.q, mode: 'insensitive' } },
        { store: { gescode: { startsWith: query.q } } },
        { store: { name: { contains: query.q, mode: 'insensitive' } } },
      ],
    });
  return { AND: and };
}

/**
 * Demandes de sanction (prompt 05) : dépôt par le magasin ou le MR, traitement par la RH,
 * chronologie servie en deux parties (visible du magasin / interne RH), chaque lecture tracée.
 */
export class SanctionService {
  private readonly mailer: HrMailer;

  constructor(private readonly services: AppServices) {
    this.mailer = new HrMailer(services);
  }

  private async person(principal: Principal) {
    return this.services.prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
  }

  private authorLabel(
    principal: Principal,
    person: { firstName: string | null; lastName: string | null },
  ) {
    if (principal.kind === 'STORE_ACCOUNT') return `Magasin ${principal.login}`;
    return [person.firstName, person.lastName].filter(Boolean).join(' ') || principal.login;
  }

  private async addEvent(
    tx: Tx,
    requestId: string,
    principal: Principal | null,
    input: {
      type: string;
      status?: SanctionStatus | null;
      text?: string | null;
      visibleToStore: boolean;
      declarant?: DeclarantColumns;
    },
  ) {
    // Lecture par la transaction (jamais par une autre connexion : le pool se bloquerait sous charge).
    const person = principal
      ? await tx.user.findUniqueOrThrow({
          where: { id: principal.userId },
          select: { firstName: true, lastName: true },
        })
      : null;
    await tx.disciplinaryEvent.create({
      data: {
        requestId,
        type: input.type,
        status: input.status ?? null,
        authorId: principal?.userId ?? null,
        authorLabel: principal && person ? this.authorLabel(principal, person) : 'Portail',
        declarantName: input.declarant?.declarantName ?? null,
        declarantRole: input.declarant?.declarantRole ?? null,
        viaSharedAccount: input.declarant?.viaSharedAccount ?? false,
        text: input.text ?? null,
        visibleToStore: input.visibleToStore,
      },
    });
  }

  /** Trace la lecture d'un dossier RH dans le journal d'audit (docs/03 règle 8). */
  private async recordRead(
    principal: Principal,
    request: FastifyRequest,
    resourceId: string,
    what: string,
  ) {
    await this.services.audit.record({
      action: `hr.sanction.read.${what}`,
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'disciplinary-request',
      resourceId,
      request,
    });
  }

  // ─── Dépôt ────────────────────────────────────────────────────────────────────────────────────

  async create(principal: Principal, input: SanctionCreateInput, request: FastifyRequest) {
    const { prisma, audit, settings, notifications } = this.services;
    const storeId =
      principal.kind === 'STORE_ACCOUNT' && principal.storeIds !== 'ALL'
        ? principal.storeIds[0]
        : input.storeId;
    if (!storeId)
      throw new AppError('VALIDATION_ERROR', 'Choisissez le magasin.', [
        { path: 'storeId', message: 'Choisissez le magasin.' },
      ]);
    const store = await prisma.store.findUnique({ where: { id: storeId } });
    if (!store || !canHr(principal, 'hr.sanction.create', store)) throw new AppError('FORBIDDEN');
    if (!store.isActive) throw new AppError('VALIDATION_ERROR', 'Ce magasin est inactif.');
    const today = todayInParis();
    if (input.findingDate > today || input.factsDate > today)
      throw new AppError('VALIDATION_ERROR', 'Les dates ne peuvent pas être dans le futur.', [
        { path: 'findingDate', message: 'Date dans le futur.' },
      ]);
    const misconducts = await settings.misconducts();
    const active = new Set(misconducts.filter((item) => item.isActive).map((item) => item.code));
    const unknown = input.misconductCodes.filter((codeValue) => !active.has(codeValue));
    if (unknown.length)
      throw new AppError('VALIDATION_ERROR', `Manquement inconnu : ${unknown.join(', ')}.`, [
        { path: 'misconductCodes', message: 'Manquement inconnu.' },
      ]);
    if (input.sourceDiscrepancyId) {
      // Pré-remplissage depuis un écart (phase 4) : l'écart doit être dans le périmètre et du magasin.
      const source = await prisma.cashDiscrepancy.findFirst({
        where: { id: input.sourceDiscrepancyId, storeId: store.id, ...discrepancyScope(principal) },
      });
      if (!source) throw new AppError('VALIDATION_ERROR', 'Écart de caisse introuvable.');
    }
    const person = await this.person(principal);
    const declarant = declarantColumns(principal, person, input.declarant);

    const row = await prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, 'DS', Number(today.slice(0, 4)));
      const created = await tx.disciplinaryRequest.create({
        data: {
          number,
          storeId: store.id,
          createdById: principal.userId,
          ...declarant,
          employeeFirstName: input.employee.firstName,
          employeeLastName: input.employee.lastName,
          employeeJobTitle: input.employee.jobTitle,
          employeeNumber: input.employee.employeeNumber ?? null,
          misconductCodes: [...new Set(input.misconductCodes)],
          factsDate: dayDate(input.factsDate),
          findingDate: dayDate(input.findingDate),
          amountCents: input.amountCents ?? null,
          description: input.description,
          seriousMisconduct: input.seriousMisconduct,
          sourceDiscrepancyId: input.sourceDiscrepancyId ?? null,
        },
      });
      await this.addEvent(tx, created.id, principal, {
        type: 'CREATED',
        status: 'NEW',
        visibleToStore: true,
        declarant,
      });
      // Le journal garde la trace de l'écriture, sans l'identité du salarié ni les faits.
      await audit.record(
        {
          action: 'hr.sanction.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'disciplinary-request',
          resourceId: created.id,
          after: {
            number,
            storeId: store.id,
            misconductCodes: created.misconductCodes,
            seriousMisconduct: created.seriousMisconduct,
          },
          request,
        },
        tx,
      );
      const handlers = await notifications.spaceHandlers(
        'HR',
        store.legalEntityId,
        'hr.sanction.process',
        tx,
      );
      await notifications.notify(
        handlers,
        {
          type: 'hr.sanction.created',
          title: `Nouvelle demande de sanction – ${number}`,
          body: `Magasin ${store.gescode}${created.seriousMisconduct ? ' – faute grave signalée' : ''}.`,
          link: `/rh/sanctions/${created.id}`,
        },
        { mail: false, db: tx },
      );
      await this.mailer.stepMail(tx, created.id, 'Nouvelle demande déposée');
      return created;
    });
    await this.services.outbox.processDue();
    return { id: row.id, number: row.number };
  }

  // ─── Pièces jointes ───────────────────────────────────────────────────────────────────────────

  private canUpload(principal: Principal, row: Row): boolean {
    if (canHr(principal, 'hr.sanction.process', row.store))
      return row.status !== 'CLOSED_NO_ACTION' && !row.anonymizedAt;
    return canHr(principal, 'hr.sanction.create', row.store) && REQUESTER_OPEN.includes(row.status);
  }

  async upload(
    principal: Principal,
    id: string,
    input: { fileName: string | undefined; content: Buffer | null; declarant: unknown },
    request: FastifyRequest,
  ) {
    const { prisma, adapters, audit } = this.services;
    const row = await this.loadForStatus(principal, id);
    if (!this.canUpload(principal, row)) throw new AppError('FORBIDDEN');
    const declarant = declarantColumns(principal, await this.person(principal), input.declarant);
    const content = input.content;
    if (!content || content.length === 0)
      throw new AppError('VALIDATION_ERROR', 'Envoyez un PDF ou une image (JPEG, PNG).');
    if (content.length > MAX_ATTACHMENT_BYTES)
      throw new AppError('PAYLOAD_TOO_LARGE', 'Fichier trop volumineux (10 Mo au maximum).');
    const type = sniffType(content);
    if (!type)
      throw new AppError(
        'VALIDATION_ERROR',
        'Type de fichier refusé : PDF, JPEG ou PNG uniquement.',
      );
    if ((await adapters.scanner.scan(content)) !== 'CLEAN')
      throw new AppError('VALIDATION_ERROR', 'Fichier refusé par l’analyse antivirus.');
    const storageKey = generateStorageKey('hr');
    await adapters.storage.put(storageKey, content, type);
    const attachment = await prisma.$transaction(async (tx) => {
      const created = await tx.disciplinaryAttachment.create({
        data: {
          requestId: id,
          storageKey,
          fileName: displayName(input.fileName, type),
          contentType: type,
          size: content.length,
          sha256: sha256Hex(content),
          scanStatus: 'CLEAN',
          uploadedById: principal.userId,
        },
      });
      await this.addEvent(tx, id, principal, {
        type: 'ATTACHMENT_ADDED',
        text: created.fileName,
        visibleToStore: !canHr(principal, 'hr.sanction.process', row.store),
        declarant,
      });
      await audit.record(
        {
          action: 'hr.sanction.attachment',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'disciplinary-request',
          resourceId: id,
          metadata: { attachmentId: created.id, size: created.size, contentType: type },
          request,
        },
        tx,
      );
      return created;
    });
    return { id: attachment.id, fileName: attachment.fileName };
  }

  async attachment(
    principal: Principal,
    id: string,
    attachmentId: string,
    request: FastifyRequest,
  ) {
    const row = await this.loadDetail(principal, id);
    const file = row.attachments.find((item) => item.id === attachmentId);
    if (!file) throw new AppError('NOT_FOUND', 'Pièce introuvable.');
    const content = await this.services.adapters.storage.get(file.storageKey);
    await this.recordRead(principal, request, id, 'attachment');
    return { ...file, stream: content.stream };
  }

  // ─── Lecture ──────────────────────────────────────────────────────────────────────────────────

  private async loadDetail(principal: Principal, id: string): Promise<Row> {
    const row = await this.services.prisma.disciplinaryRequest.findFirst({
      where: { id, ...sanctionDetailScope(principal) },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Dossier introuvable.');
    return row;
  }

  private async loadForStatus(principal: Principal, id: string): Promise<Row> {
    const row = await this.services.prisma.disciplinaryRequest.findFirst({
      where: { id, ...sanctionStatusScope(principal) },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Dossier introuvable.');
    return row;
  }

  private toStatus(row: Row): SanctionStatusItem {
    return {
      id: row.id,
      number: row.number,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      status: row.status,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      awaitingReply: row.status === 'INFO_REQUESTED',
    };
  }

  private toSummary(row: Row): SanctionSummary {
    return {
      ...this.toStatus(row),
      employeeName: `${row.employeeFirstName} ${row.employeeLastName}`,
      misconductCodes: row.misconductCodes,
      factsDate: isoDay(row.factsDate),
      seriousMisconduct: row.seriousMisconduct,
      decision: row.decision,
      anonymized: row.anonymizedAt !== null,
    };
  }

  /** Dépôt et statut : la seule liste d'un compte magasin (A8). */
  async statuses(principal: Principal, request: FastifyRequest) {
    const rows = await this.services.prisma.disciplinaryRequest.findMany({
      where: sanctionStatusScope(principal),
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    await this.services.audit.record({
      action: 'hr.sanction.read.statuses',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'disciplinary-request',
      metadata: { count: rows.length },
      request,
    });
    return { items: rows.map((row) => this.toStatus(row)) };
  }

  async list(principal: Principal, query: SanctionQuery, request: FastifyRequest) {
    const { prisma } = this.services;
    const where = sanctionWhere(sanctionDetailScope(principal), query);
    const [rows, total] = await Promise.all([
      prisma.disciplinaryRequest.findMany({
        where,
        include: INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma.disciplinaryRequest.count({ where }),
    ]);
    // La liste affiche des noms : sa consultation est tracée avec les dossiers vus.
    await this.services.audit.record({
      action: 'hr.sanction.read.list',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'disciplinary-request',
      metadata: { ids: rows.map((row) => row.id), query },
      request,
    });
    return {
      items: rows.map((row) => this.toSummary(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  private allowedActions(principal: Principal, row: Row): SanctionAction[] {
    if (!canHr(principal, 'hr.sanction.process', row.store) || row.anonymizedAt) return [];
    return (Object.keys(SANCTION_ACTION_FROM) as SanctionAction[]).filter((action) =>
      SANCTION_ACTION_FROM[action].includes(row.status),
    );
  }

  async detail(principal: Principal, id: string, request: FastifyRequest): Promise<SanctionDetail> {
    const row = await this.loadDetail(principal, id);
    await this.recordRead(principal, request, id, 'detail');
    return {
      ...this.toSummary(row),
      employee: {
        firstName: row.employeeFirstName,
        lastName: row.employeeLastName,
        jobTitle: row.employeeJobTitle,
        employeeNumber: row.employeeNumber,
      },
      findingDate: isoDay(row.findingDate),
      amountCents: row.amountCents,
      description: row.description,
      declarantName: row.declarantName,
      declarantRole: row.declarantRole,
      viaSharedAccount: row.viaSharedAccount,
      sourceDiscrepancyId: row.sourceDiscrepancyId,
      convocationDate: row.convocationDate ? isoDay(row.convocationDate) : null,
      interviewDate: row.interviewDate ? isoDay(row.interviewDate) : null,
      interviewCompanion: row.interviewCompanion,
      interviewSummary: row.interviewSummary,
      proposedSanction: row.proposedSanction,
      decisionDetail: row.decisionDetail,
      notifiedAt: row.notifiedAt ? isoDay(row.notifiedAt) : null,
      closureReason: row.closureReason,
      attachments: row.attachments.map((file) => ({
        id: file.id,
        fileName: file.fileName,
        contentType: file.contentType,
        size: file.size,
        createdAt: file.createdAt.toISOString(),
      })),
      allowedActions: this.allowedActions(principal, row),
      canReply:
        canHr(principal, 'hr.sanction.create', row.store) && row.status === 'INFO_REQUESTED',
      canUpload: this.canUpload(principal, row),
    };
  }

  /** Statut et événements visibles du magasin (compte magasin : jamais le détail du dossier). */
  async statusDetail(principal: Principal, id: string, request: FastifyRequest) {
    const row = await this.loadForStatus(principal, id);
    const events = await this.events(principal, id, 'store', request);
    return {
      ...this.toStatus(row),
      events: events.items,
      canReply:
        canHr(principal, 'hr.sanction.create', row.store) && row.status === 'INFO_REQUESTED',
      canUpload: this.canUpload(principal, row),
    };
  }

  /**
   * Chronologie, en deux parties jamais mélangées : « store » (événements visibles du magasin)
   * et « internal » (événements internes RH, réservés au traitement RH).
   */
  async events(
    principal: Principal,
    id: string,
    scope: 'store' | 'internal',
    request: FastifyRequest,
  ): Promise<{ scope: 'store' | 'internal'; items: SanctionEvent[] }> {
    const row =
      scope === 'internal'
        ? await this.loadDetail(principal, id)
        : await this.loadForStatus(principal, id);
    if (scope === 'internal' && !canHr(principal, 'hr.sanction.process', row.store))
      throw new AppError('FORBIDDEN');
    const events = await this.services.prisma.disciplinaryEvent.findMany({
      where: { requestId: id, visibleToStore: scope === 'store' },
      orderBy: { createdAt: 'asc' },
    });
    await this.recordRead(principal, request, id, `events.${scope}`);
    return {
      scope,
      items: events.map((event) => ({
        id: event.id,
        type: event.type,
        createdAt: event.createdAt.toISOString(),
        authorLabel: event.authorLabel,
        declarantName: event.declarantName,
        declarantRole: event.declarantRole,
        text: event.text,
        status: event.status,
      })),
    };
  }

  // ─── Échanges et traitement ───────────────────────────────────────────────────────────────────

  /** Réponse du déposant à une demande de compléments : le dossier revient en analyse RH. */
  async reply(
    principal: Principal,
    id: string,
    input: { text: string; declarant?: unknown },
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications } = this.services;
    const row = await this.loadForStatus(principal, id);
    if (!canHr(principal, 'hr.sanction.create', row.store)) throw new AppError('FORBIDDEN');
    if (row.status !== 'INFO_REQUESTED')
      throw new AppError('CONFLICT', 'Aucun complément n’est demandé sur ce dossier.');
    const declarant = declarantColumns(principal, await this.person(principal), input.declarant);
    await prisma.$transaction(async (tx) => {
      const updated = await tx.disciplinaryRequest.updateMany({
        where: { id, status: 'INFO_REQUESTED' },
        data: { status: 'HR_ANALYSIS' },
      });
      if (updated.count === 0) throw new AppError('CONFLICT', 'Le dossier a changé entre-temps.');
      await this.addEvent(tx, id, principal, {
        type: 'REPLY',
        status: 'HR_ANALYSIS',
        text: input.text,
        visibleToStore: true,
        declarant,
      });
      await audit.record(
        {
          action: 'hr.sanction.reply',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'disciplinary-request',
          resourceId: id,
          request,
        },
        tx,
      );
      const handlers = await notifications.spaceHandlers(
        'HR',
        row.store.legalEntityId,
        'hr.sanction.process',
        tx,
      );
      await notifications.notify(
        handlers,
        {
          type: 'hr.sanction.reply',
          title: `Compléments reçus – ${row.number}`,
          body: `Le déposant a répondu (magasin ${row.store.gescode}).`,
          link: `/rh/sanctions/${id}`,
        },
        { mail: false, db: tx },
      );
    });
  }

  async transition(
    principal: Principal,
    id: string,
    input: SanctionTransitionInput,
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications } = this.services;
    const row = await this.loadDetail(principal, id);
    if (!canHr(principal, 'hr.sanction.process', row.store)) throw new AppError('FORBIDDEN');
    if (row.anonymizedAt) throw new AppError('CONFLICT', 'Ce dossier est anonymisé.');
    const { action } = input;
    if (!SANCTION_ACTION_FROM[action].includes(row.status))
      throw new AppError(
        'CONFLICT',
        `« ${SANCTION_ACTION_LABELS[action]} » est impossible au stade « ${SANCTION_STATUS_LABELS[row.status]} ».`,
      );
    const missing = (path: string, message: string) =>
      new AppError('VALIDATION_ERROR', message, [{ path, message }]);
    const data: Prisma.DisciplinaryRequestUpdateManyMutationInput = {
      status: SANCTION_ACTION_TO[action],
    };
    let storeText: string | null = null;
    const blankToNull = (value: string | undefined): string | null =>
      value === undefined || value === '' ? null : value;
    let internalText: string | null = blankToNull(input.message);
    switch (action) {
      case 'REQUEST_INFO':
        if (!input.message) throw missing('message', 'Indiquez les compléments demandés.');
        storeText = input.message;
        internalText = null;
        break;
      case 'SEND_CONVOCATION':
        if (!input.convocationDate)
          throw missing('convocationDate', 'Date de la convocation obligatoire.');
        data.convocationDate = dayDate(input.convocationDate);
        break;
      case 'RECORD_INTERVIEW':
        if (!input.interviewDate || !input.interviewSummary)
          throw missing('interviewSummary', 'Date et compte rendu de l’entretien obligatoires.');
        data.interviewDate = dayDate(input.interviewDate);
        data.interviewCompanion = blankToNull(input.interviewCompanion);
        data.interviewSummary = input.interviewSummary;
        data.proposedSanction = blankToNull(input.proposedSanction);
        break;
      case 'NOTIFY_DECISION':
        if (!input.decision || !input.notifiedAt)
          throw missing('decision', 'Décision et date de notification obligatoires.');
        if (input.decision === 'OTHER' && !input.decisionDetail)
          throw missing('decisionDetail', 'Précisez la décision.');
        data.decision = input.decision;
        data.decisionDetail = blankToNull(input.decisionDetail);
        data.notifiedAt = dayDate(input.notifiedAt);
        data.closedAt = new Date();
        break;
      case 'CLOSE_NO_ACTION':
        if (!input.message) throw missing('message', 'Le motif du classement est obligatoire.');
        data.closureReason = input.message;
        data.closedAt = new Date();
        break;
      default:
        break;
    }
    const next = SANCTION_ACTION_TO[action];
    await prisma.$transaction(async (tx) => {
      const updated = await tx.disciplinaryRequest.updateMany({
        where: { id, status: row.status },
        data,
      });
      if (updated.count === 0) throw new AppError('CONFLICT', 'Le dossier a changé entre-temps.');
      // Le magasin voit le stade (et la question posée) ; le détail reste interne à la RH.
      await this.addEvent(tx, id, principal, {
        type: action === 'REQUEST_INFO' ? 'INFO_REQUESTED' : 'STATUS',
        status: next,
        text: storeText,
        visibleToStore: true,
      });
      const internal = [
        internalText,
        action === 'NOTIFY_DECISION' && input.decision
          ? `Décision : ${SANCTION_DECISION_LABELS[input.decision]}${input.decisionDetail ? ` (${input.decisionDetail})` : ''}`
          : null,
        action === 'RECORD_INTERVIEW' ? 'Compte rendu d’entretien saisi.' : null,
      ]
        .filter(Boolean)
        .join('\n');
      if (internal)
        await this.addEvent(tx, id, principal, {
          type: `HR_${action}`,
          status: next,
          text: internal,
          visibleToStore: false,
        });
      await audit.record(
        {
          action: `hr.sanction.${action.toLowerCase()}`,
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'disciplinary-request',
          resourceId: id,
          before: { status: row.status },
          after: { status: next, ...(input.decision ? { decision: input.decision } : {}) },
          request,
        },
        tx,
      );
      const storeAccounts = await notifications.storeAccounts(row.storeId, tx);
      await notifications.notify(
        [...storeAccounts, row.createdById],
        {
          type: 'hr.sanction.step',
          title: `Demande de sanction ${row.number}`,
          body: `Nouveau stade : ${SANCTION_STATUS_LABELS[next]}.`,
          link: `/rh/sanctions/${id}`,
        },
        { mail: false, db: tx },
      );
      await this.mailer.stepMail(tx, id, SANCTION_STATUS_LABELS[next]);
    });
    await this.services.outbox.processDue();
  }

  async addNote(principal: Principal, id: string, text: string, request: FastifyRequest) {
    const row = await this.loadDetail(principal, id);
    if (!canHr(principal, 'hr.sanction.process', row.store)) throw new AppError('FORBIDDEN');
    await this.services.prisma.$transaction(async (tx) => {
      await this.addEvent(tx, id, principal, { type: 'HR_NOTE', text, visibleToStore: false });
      await this.services.audit.record(
        {
          action: 'hr.sanction.note',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'disciplinary-request',
          resourceId: id,
          request,
        },
        tx,
      );
    });
  }

  // ─── Statistiques (sans donnée nominative) ────────────────────────────────────────────────────

  async stats(principal: Principal, query: Partial<SanctionQuery>): Promise<SanctionStats> {
    const scope: Prisma.DisciplinaryRequestWhereInput = canHr(principal, 'hr.sanction.stats')
      ? { store: storeScope(principal) }
      : { id: { in: [] } };
    const rows = await this.services.prisma.disciplinaryRequest.findMany({
      where: sanctionWhere(scope, query),
      select: {
        status: true,
        decision: true,
        misconductCodes: true,
        seriousMisconduct: true,
        findingDate: true,
        createdAt: true,
        closedAt: true,
      },
    });
    const misconducts = new Map(
      (await this.services.settings.misconducts()).map((item) => [item.code, item.label]),
    );
    const count = <K extends string>(keys: K[], label: (key: K) => string) => {
      const map = new Map<K, number>();
      for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1);
      return [...map.entries()]
        .map(([key, value]) => ({ key, label: label(key), count: value }))
        .sort((a, b) => b.count - a.count);
    };
    const days = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000);
    const mean = (values: number[]) =>
      values.length
        ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
        : null;
    const closed = rows.filter((row) => CLOSED_SANCTION_STATUSES.includes(row.status));
    const months = new Map<string, number>();
    for (const row of rows) {
      const key = row.createdAt.toISOString().slice(0, 7);
      months.set(key, (months.get(key) ?? 0) + 1);
    }
    return {
      count: rows.length,
      open: rows.length - closed.length,
      closed: closed.length,
      seriousMisconduct: rows.filter((row) => row.seriousMisconduct).length,
      avgDaysToClose: mean(
        closed.flatMap((row) => (row.closedAt ? [days(row.createdAt, row.closedAt)] : [])),
      ),
      avgDaysFindingToFiling: mean(rows.map((row) => days(row.findingDate, row.createdAt))),
      byStatus: count(
        rows.map((row) => row.status),
        (key) => SANCTION_STATUS_LABELS[key],
      ),
      byMisconduct: count(
        rows.flatMap((row) => row.misconductCodes),
        (key) => misconducts.get(key) ?? key,
      ),
      byOutcome: count(
        closed.map((row) =>
          row.status === 'CLOSED_NO_ACTION' ? 'NO_ACTION' : (row.decision ?? 'OTHER'),
        ),
        (key) =>
          key === 'NO_ACTION' ? 'Classée sans suite' : SANCTION_DECISION_LABELS[key as 'OTHER'],
      ),
      byMonth: [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => ({ key, label: key, count: value })),
    };
  }

  // ─── Conservation et droits des personnes ─────────────────────────────────────────────────────

  /** Anonymise un dossier : identité, faits, entretien, textes des événements, pièces jointes. */
  async anonymize(tx: Tx, id: string): Promise<string[]> {
    const attachments = await tx.disciplinaryAttachment.findMany({ where: { requestId: id } });
    await tx.disciplinaryAttachment.deleteMany({ where: { requestId: id } });
    await tx.disciplinaryEvent.updateMany({
      where: { requestId: id },
      data: { text: null, declarantName: null, declarantRole: null },
    });
    await tx.disciplinaryRequest.update({
      where: { id },
      data: {
        employeeFirstName: ANONYMIZED,
        employeeLastName: ANONYMIZED,
        employeeJobTitle: ANONYMIZED,
        employeeNumber: null,
        description: null,
        amountCents: null,
        interviewCompanion: null,
        interviewSummary: null,
        proposedSanction: null,
        decisionDetail: null,
        closureReason: null,
        declarantName: null,
        declarantRole: null,
        anonymizedAt: new Date(),
      },
    });
    return attachments.map((file) => file.storageKey);
  }
}

export { ANONYMIZED };
