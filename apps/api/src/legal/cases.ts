import {
  CLAIM_TYPE_LABELS,
  HYGIENE_AUTHORITY_LABELS,
  HYGIENE_CONTROL_TYPE_LABELS,
  HYGIENE_DOCUMENT_LABELS,
  HYGIENE_LEVEL_LABELS,
  isLegalTransitionAllowed,
  LEGAL_KIND_LABELS,
  LEGAL_KINDS,
  LEGAL_NUMBER_PREFIX,
  LEGAL_TRANSITIONS,
  legalStatusLabel,
  VICTIM_CATEGORY_LABELS,
  type ClaimType,
  type LegalAnalytics,
  type LegalDetail,
  type LegalEvent,
  type LegalSummary,
  type legalCaseUpdateSchema,
  type legalDeclarationSchema,
  type legalListQuerySchema,
  type legalStatusChangeSchema,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { generateStorageKey } from '../adapters/index.js';
import { declarantColumns, type DeclarantColumns } from '../declarant.js';
import { AppError } from '../errors.js';
import { dayDate, isoDay, nextNumber, todayInParis } from '../finance/numbers.js';
import type { LegalStatus, Prisma } from '../generated/prisma/client.js';
import { displayName, MAX_ATTACHMENT_BYTES, sha256Hex, sniffType } from '../interventions/files.js';
import { canLegal, canSeeDeductible, legalDetailScope, legalOwnScope } from '../policy/legal.js';
import type { Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';

type Tx = Prisma.TransactionClient;
export type LegalDeclarationInput = z.output<typeof legalDeclarationSchema>;
export type LegalQuery = z.output<typeof legalListQuerySchema>;

const INCLUDE = {
  store: {
    select: { id: true, gescode: true, name: true, banner: true, legalEntityId: true, email: true },
  },
  hygiene: true,
  tiac: true,
  claim: true,
  attachments: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.LegalCaseInclude;
type Row = Prisma.LegalCaseGetPayload<{ include: typeof INCLUDE }>;

const yes = (value: boolean | null | undefined) =>
  value === null || value === undefined ? '—' : value ? 'Oui' : 'Non';

function label<T extends string>(labels: Readonly<Record<T, string>>, value: string): string {
  return (labels as Record<string, string>)[value] ?? value;
}

function subtype(row: Row): string {
  if (row.hygiene) return label(HYGIENE_AUTHORITY_LABELS, row.hygiene.authority);
  if (row.claim) return label(CLAIM_TYPE_LABELS, row.claim.claimType);
  return LEGAL_KIND_LABELS.TIAC;
}

/** Champs propres au type, déjà libellés (une seule source pour l'écran et l'export). */
function fieldsOf(row: Row): { key: string; label: string; value: string }[] {
  if (row.hygiene) {
    const h = row.hygiene;
    return [
      {
        key: 'authority',
        label: 'Service',
        value: `${label(HYGIENE_AUTHORITY_LABELS, h.authority)}${h.authorityOther ? ` (${h.authorityOther})` : ''}`,
      },
      { key: 'inspector', label: 'Inspecteur', value: h.inspectorName },
      {
        key: 'controlTypes',
        label: 'Types de contrôle',
        value: h.controlTypes.map((item) => label(HYGIENE_CONTROL_TYPE_LABELS, item)).join(', '),
      },
      {
        key: 'withdrawn',
        label: 'Produits retirés ou détruits',
        value: h.productsWithdrawn ?? '—',
      },
      {
        key: 'documents',
        label: 'Documents remis',
        value:
          h.documentsReceived.map((item) => label(HYGIENE_DOCUMENT_LABELS, item)).join(', ') || '—',
      },
      {
        key: 'level',
        label: 'Niveau annoncé',
        value: label(HYGIENE_LEVEL_LABELS, h.announcedLevel),
      },
      { key: 'comment', label: 'Commentaire', value: h.comment ?? '—' },
    ];
  }
  if (row.tiac) {
    const t = row.tiac;
    return [
      { key: 'affected', label: 'Personnes concernées', value: String(t.affectedCount) },
      { key: 'products', label: 'Produits suspectés', value: t.suspectedProducts },
      { key: 'setAside', label: 'Produits mis de côté', value: yes(t.productsSetAside) },
      { key: 'description', label: 'Description', value: t.description },
    ];
  }
  const c = row.claim;
  if (!c) return [];
  const fields = [
    { key: 'type', label: 'Type de sinistre', value: label(CLAIM_TYPE_LABELS, c.claimType) },
    { key: 'circumstances', label: 'Circonstances', value: c.circumstances },
    { key: 'police', label: 'Plainte ou main courante', value: yes(c.policeReportFiled) },
  ];
  if (c.claimType === 'BODILY_INJURY') {
    fields.push(
      {
        key: 'victim',
        label: 'Victime',
        value: c.victimCategory ? label(VICTIM_CATEGORY_LABELS, c.victimCategory) : '—',
      },
      { key: 'injury', label: 'Nature des blessures', value: c.injuryNature ?? '—' },
      { key: 'emergency', label: 'Secours appelés', value: yes(c.emergencyServicesCalled) },
      { key: 'witnesses', label: 'Témoins', value: yes(c.witnessesPresent) },
    );
  }
  return fields;
}

export function legalWhere(
  base: Prisma.LegalCaseWhereInput,
  query: Partial<LegalQuery>,
): Prisma.LegalCaseWhereInput {
  const and: Prisma.LegalCaseWhereInput[] = [base];
  if (query.from) and.push({ eventDate: { gte: dayDate(query.from) } });
  if (query.to) and.push({ eventDate: { lte: dayDate(query.to) } });
  if (query.storeIds?.length) and.push({ storeId: { in: query.storeIds } });
  if (query.banner) and.push({ store: { banner: query.banner } });
  if (query.regionalManagerId) and.push({ store: { regionalManagerId: query.regionalManagerId } });
  if (query.regionalDirectorId)
    and.push({ store: { regionalManager: { managerId: query.regionalDirectorId } } });
  if (query.kind) and.push({ kind: query.kind });
  if (query.statuses?.length) and.push({ status: { in: query.statuses } });
  if (query.q)
    and.push({
      OR: [
        { number: { contains: query.q, mode: 'insensitive' } },
        { store: { gescode: { startsWith: query.q } } },
        { store: { name: { contains: query.q, mode: 'insensitive' } } },
      ],
    });
  return { AND: and };
}

function orderBy(query: LegalQuery): Prisma.LegalCaseOrderByWithRelationInput[] {
  switch (query.sort) {
    case 'eventDate':
      return [{ eventDate: query.order }, { createdAt: 'desc' }];
    case 'number':
      return [{ number: query.order }];
    case 'store':
      return [{ store: { gescode: query.order } }, { createdAt: 'desc' }];
    case 'status':
      return [{ status: query.order }, { createdAt: 'desc' }];
    default:
      return [{ createdAt: query.order }];
  }
}

/**
 * Déclarations juridiques (prompt 06) : contrôles DDPP/hygiène, TIAC, sinistres. Numéros par
 * type et par année tirés en transaction ; matrice de transitions ; chronologie visible du
 * magasin ou interne ; franchises masquées hors siège juridique, direction et administrateur ;
 * lecture et modification journalisées.
 */
export class LegalCaseService {
  constructor(private readonly services: AppServices) {}

  private async person(principal: Principal) {
    return this.services.prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
  }

  private async addEvent(
    tx: Tx,
    caseId: string,
    principal: Principal,
    input: {
      type: string;
      status?: LegalStatus | null;
      text?: string | null;
      visibleToStore: boolean;
      declarant?: DeclarantColumns;
    },
  ) {
    // Lecture par la transaction (jamais par une autre connexion : le pool se bloquerait sous charge).
    const person = await tx.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    await tx.legalEvent.create({
      data: {
        caseId,
        type: input.type,
        status: input.status ?? null,
        authorId: principal.userId,
        authorLabel:
          principal.kind === 'STORE_ACCOUNT'
            ? `Magasin ${principal.login}`
            : [person.firstName, person.lastName].filter(Boolean).join(' ') || principal.login,
        declarantName: input.declarant?.declarantName ?? null,
        declarantRole: input.declarant?.declarantRole ?? null,
        text: input.text ?? null,
        visibleToStore: input.visibleToStore,
      },
    });
  }

  private async recordRead(
    principal: Principal,
    request: FastifyRequest,
    resourceId: string | undefined,
    what: string,
    metadata?: Record<string, unknown>,
  ) {
    await this.services.audit.record({
      action: `legal.read.${what}`,
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'legal-case',
      ...(resourceId ? { resourceId } : {}),
      ...(metadata ? { metadata } : {}),
      request,
    });
  }

  private link(path: string): string {
    return `${this.services.config.APP_BASE_URL.replace(/\/$/, '')}${path}`;
  }

  // ─── Déclaration ──────────────────────────────────────────────────────────────────────────────

  async declare(principal: Principal, input: LegalDeclarationInput, request: FastifyRequest) {
    const { prisma, audit, notifications, outbox, settings } = this.services;
    const storeId =
      principal.kind === 'STORE_ACCOUNT' && principal.storeIds !== 'ALL'
        ? principal.storeIds[0]
        : input.storeId;
    if (!storeId)
      throw new AppError('VALIDATION_ERROR', 'Choisissez le magasin.', [
        { path: 'storeId', message: 'Choisissez le magasin.' },
      ]);
    const store = await prisma.store.findUnique({ where: { id: storeId } });
    if (!store || !canLegal(principal, 'legal.declare', store)) throw new AppError('FORBIDDEN');
    if (input.eventDate > todayInParis())
      throw new AppError('VALIDATION_ERROR', 'La date ne peut pas être dans le futur.', [
        { path: 'eventDate', message: 'Date dans le futur.' },
      ]);
    const declarant = declarantColumns(principal, await this.person(principal), input.declarant);
    const row = await prisma.$transaction(async (tx) => {
      // Numéro par type et par année, tiré dans la transaction (aucun doublon sous charge).
      const number = await nextNumber(
        tx,
        LEGAL_NUMBER_PREFIX[input.kind],
        Number(input.eventDate.slice(0, 4)),
        4,
      );
      const created = await tx.legalCase.create({
        data: {
          number,
          kind: input.kind,
          storeId: store.id,
          eventDate: dayDate(input.eventDate),
          createdById: principal.userId,
          ...declarant,
          ...(input.kind === 'HYGIENE'
            ? {
                hygiene: {
                  create: {
                    authority: input.authority,
                    authorityOther: input.authorityOther ?? null,
                    inspectorName: input.inspectorName,
                    controlTypes: input.controlTypes,
                    productsWithdrawn: input.productsWithdrawn ?? null,
                    documentsReceived: input.documentsReceived,
                    announcedLevel: input.announcedLevel,
                    comment: input.comment ?? null,
                  },
                },
              }
            : input.kind === 'TIAC'
              ? {
                  tiac: {
                    create: {
                      affectedCount: input.affectedCount,
                      suspectedProducts: input.suspectedProducts,
                      productsSetAside: input.productsSetAside,
                      description: input.description,
                    },
                  },
                }
              : {
                  claim: {
                    create: {
                      claimType: input.claimType,
                      circumstances: input.circumstances,
                      estimatedAmountCents: input.estimatedAmountCents ?? null,
                      policeReportFiled: input.policeReportFiled,
                      ...(input.claimType === 'BODILY_INJURY'
                        ? {
                            victimCategory: input.victimCategory ?? null,
                            injuryNature: input.injuryNature ?? null,
                            emergencyServicesCalled: input.emergencyServicesCalled ?? null,
                            witnessesPresent: input.witnessesPresent ?? null,
                          }
                        : {}),
                    },
                  },
                }),
        },
      });
      await this.addEvent(tx, created.id, principal, {
        type: 'DECLARED',
        status: 'DECLARED',
        visibleToStore: true,
        declarant,
      });
      await audit.record(
        {
          action: 'legal.declare',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'legal-case',
          resourceId: created.id,
          after: { number, kind: input.kind, storeId: store.id, eventDate: input.eventDate },
          request,
        },
        tx,
      );
      const handlers = await notifications.spaceHandlers(
        'LEGAL',
        store.legalEntityId,
        'legal.edit',
        tx,
      );
      await notifications.notify(
        handlers,
        {
          type: 'legal.declared',
          title: `Nouvelle déclaration – ${number}`,
          body: `${LEGAL_KIND_LABELS[input.kind]}, magasin ${store.gescode}.`,
          link: `/juridique/dossiers/${created.id}`,
        },
        { mail: false, db: tx },
      );
      // Mail au service juridique : type, numéro, magasin et lien ; aucun détail.
      const recipients = await settings.legalRecipients(store.legalEntityId, tx);
      if (recipients.length)
        await outbox.enqueue(
          {
            sender: 'legal',
            to: recipients,
            subject: `${LEGAL_KIND_LABELS[input.kind]} déclaré(e) – ${number} – magasin ${store.gescode}`,
            text: [
              `Le magasin ${store.gescode} a fait une déclaration (${number}).`,
              'Le détail est consultable dans le portail.',
              '',
              `Ouvrir le portail : ${this.link(`/juridique/dossiers/${created.id}`)}`,
            ].join('\n'),
          },
          tx,
        );
      return created;
    });
    await outbox.processDue();
    return { id: row.id, number: row.number };
  }

  // ─── Lecture ──────────────────────────────────────────────────────────────────────────────────

  private toSummary(row: Row): LegalSummary {
    return {
      id: row.id,
      number: row.number,
      kind: row.kind,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      status: row.status,
      statusLabel: legalStatusLabel(row.kind, row.status),
      eventDate: isoDay(row.eventDate),
      subtype: subtype(row),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(
    principal: Principal,
    query: LegalQuery,
    request: FastifyRequest,
    limitOverride?: number,
  ) {
    const { prisma } = this.services;
    const where = legalWhere(legalDetailScope(principal), query);
    const take = limitOverride ?? query.pageSize;
    const [rows, total] = await Promise.all([
      prisma.legalCase.findMany({
        where,
        include: INCLUDE,
        orderBy: orderBy(query),
        skip: limitOverride ? 0 : (query.page - 1) * query.pageSize,
        take,
      }),
      prisma.legalCase.count({ where }),
    ]);
    await this.recordRead(principal, request, undefined, 'list', { count: rows.length });
    return {
      items: rows.map((row) => this.toSummary(row)),
      total,
      page: query.page,
      pageSize: take,
      rows,
    };
  }

  private async load(id: string, scope: Prisma.LegalCaseWhereInput): Promise<Row> {
    const row = await this.services.prisma.legalCase.findFirst({
      where: { id, ...scope },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Dossier introuvable.');
    return row;
  }

  toDetail(principal: Principal, row: Row): LegalDetail {
    const canEdit = canLegal(principal, 'legal.edit', row.store);
    return {
      ...this.toSummary(row),
      declarantName: row.declarantName,
      declarantRole: row.declarantRole,
      viaSharedAccount: row.viaSharedAccount,
      fields: fieldsOf(row),
      insurerReference: row.insurerReference,
      compensationCents: row.compensationCents,
      ...(canSeeDeductible(principal) ? { deductibleCents: row.deductibleCents } : {}),
      bailiffReport: row.bailiffReport,
      closureReason: row.closureReason,
      attachments: row.attachments.map((file) => ({
        id: file.id,
        fileName: file.fileName,
        size: file.size,
        createdAt: file.createdAt.toISOString(),
      })),
      allowedStatuses: canEdit ? [...(LEGAL_TRANSITIONS[row.kind][row.status] ?? [])] : [],
      canEdit,
    };
  }

  async detail(principal: Principal, id: string, request: FastifyRequest): Promise<LegalDetail> {
    const row = await this.load(id, legalDetailScope(principal));
    await this.recordRead(principal, request, id, 'detail');
    return this.toDetail(principal, row);
  }

  async events(
    principal: Principal,
    id: string,
    scope: 'store' | 'internal',
    request: FastifyRequest,
  ) {
    const base =
      scope === 'internal'
        ? legalDetailScope(principal)
        : { OR: [legalDetailScope(principal), legalOwnScope(principal)] };
    const row = await this.load(id, base);
    if (scope === 'internal' && !canLegal(principal, 'legal.edit', row.store))
      throw new AppError('FORBIDDEN');
    const events = await this.services.prisma.legalEvent.findMany({
      where: { caseId: id, visibleToStore: scope === 'store' },
      orderBy: { createdAt: 'asc' },
    });
    await this.recordRead(principal, request, id, `events.${scope}`);
    return {
      scope,
      items: events.map((event): LegalEvent => ({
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

  /** Vue magasin (E3) : ses déclarations, sans événement interne ni franchise. */
  async ownList(principal: Principal, request: FastifyRequest) {
    const rows = await this.services.prisma.legalCase.findMany({
      where: legalOwnScope(principal),
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    await this.recordRead(principal, request, undefined, 'own-list', { count: rows.length });
    return { items: rows.map((row) => this.toSummary(row)) };
  }

  async ownDetail(principal: Principal, id: string, request: FastifyRequest) {
    const row = await this.load(id, legalOwnScope(principal));
    const events = await this.events(principal, id, 'store', request);
    return {
      ...this.toSummary(row),
      events: events.items,
      canUpload: row.status !== 'CLOSED' && canLegal(principal, 'legal.declare', row.store),
    };
  }

  // ─── Traitement (legal.edit) ──────────────────────────────────────────────────────────────────

  async changeStatus(
    principal: Principal,
    id: string,
    input: z.output<typeof legalStatusChangeSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications, outbox } = this.services;
    const row = await this.load(id, legalDetailScope(principal));
    if (!canLegal(principal, 'legal.edit', row.store)) throw new AppError('FORBIDDEN');
    if (!isLegalTransitionAllowed(row.kind, row.status, input.status))
      throw new AppError(
        'CONFLICT',
        `Passage de « ${legalStatusLabel(row.kind, row.status)} » à « ${legalStatusLabel(row.kind, input.status)} » non autorisé.`,
      );
    if (input.status === 'DEDUCTIBLE_NO_ACTION' && !input.reason)
      throw new AppError('VALIDATION_ERROR', 'Le motif est obligatoire.', [
        { path: 'reason', message: 'Le motif est obligatoire.' },
      ]);
    if (input.status === 'COMPENSATED' && row.compensationCents === null)
      throw new AppError('VALIDATION_ERROR', 'Saisissez d’abord le montant indemnisé.', [
        { path: 'compensationCents', message: 'Montant indemnisé manquant.' },
      ]);
    const closing = input.status === 'CLOSED';
    await prisma.$transaction(async (tx) => {
      const updated = await tx.legalCase.updateMany({
        where: { id, status: row.status },
        data: {
          status: input.status,
          ...(input.status === 'DEDUCTIBLE_NO_ACTION'
            ? { closureReason: input.reason ?? null }
            : {}),
          ...(closing ? { closedAt: new Date() } : {}),
        },
      });
      if (updated.count === 0) throw new AppError('CONFLICT', 'Le dossier a changé entre-temps.');
      await this.addEvent(tx, id, principal, {
        type: 'STATUS',
        status: input.status,
        text: input.storeMessage ?? null,
        visibleToStore: true,
      });
      if (input.reason)
        await this.addEvent(tx, id, principal, {
          type: 'STATUS_REASON',
          status: input.status,
          text: input.reason,
          visibleToStore: false,
        });
      await audit.record(
        {
          action: 'legal.status',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'legal-case',
          resourceId: id,
          before: { status: row.status },
          after: { status: input.status },
          request,
        },
        tx,
      );
      const accounts = await notifications.storeAccounts(row.storeId, tx);
      await notifications.notify(
        accounts,
        {
          type: 'legal.status',
          title: `Déclaration ${row.number}`,
          body: `Nouveau statut : ${legalStatusLabel(row.kind, input.status)}.`,
          link: `/juridique/mes-declarations/${id}`,
        },
        { mail: false, db: tx },
      );
      if (row.store.email)
        await outbox.enqueue(
          {
            sender: 'legal',
            to: [row.store.email],
            subject: `Déclaration ${row.number} : nouveau statut`,
            text: [
              `Votre déclaration ${row.number} est passée au statut « ${legalStatusLabel(row.kind, input.status)} ».`,
              '',
              `Ouvrir le portail : ${this.link(`/juridique/mes-declarations/${id}`)}`,
            ].join('\n'),
          },
          tx,
        );
    });
    await outbox.processDue();
  }

  async update(
    principal: Principal,
    id: string,
    input: z.output<typeof legalCaseUpdateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const row = await this.load(id, legalDetailScope(principal));
    if (!canLegal(principal, 'legal.edit', row.store)) throw new AppError('FORBIDDEN');
    if (row.status === 'CLOSED') throw new AppError('CONFLICT', 'Ce dossier est clos.');
    if (
      row.kind !== 'CLAIM' &&
      (input.compensationCents !== undefined ||
        input.deductibleCents !== undefined ||
        input.bailiffReport !== undefined)
    )
      throw new AppError('VALIDATION_ERROR', 'Montants et constat : réservés aux sinistres.');
    if (input.announcedLevel !== undefined && row.kind !== 'HYGIENE')
      throw new AppError('VALIDATION_ERROR', 'Le niveau d’hygiène concerne les contrôles.');
    await prisma.$transaction(async (tx) => {
      await tx.legalCase.update({
        where: { id },
        data: {
          ...(input.insurerReference !== undefined
            ? { insurerReference: input.insurerReference }
            : {}),
          ...(input.compensationCents !== undefined
            ? { compensationCents: input.compensationCents }
            : {}),
          ...(input.deductibleCents !== undefined
            ? { deductibleCents: input.deductibleCents }
            : {}),
          ...(input.bailiffReport !== undefined ? { bailiffReport: input.bailiffReport } : {}),
        },
      });
      if (input.announcedLevel !== undefined)
        await tx.hygieneInspection.update({
          where: { caseId: id },
          data: { announcedLevel: input.announcedLevel },
        });
      await this.addEvent(tx, id, principal, {
        type: 'UPDATED',
        text: 'Suivi mis à jour.',
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'legal.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'legal-case',
          resourceId: id,
          before: {
            insurerReference: row.insurerReference,
            compensationCents: row.compensationCents,
            deductibleCents: row.deductibleCents,
            bailiffReport: row.bailiffReport,
          },
          after: input,
          request,
        },
        tx,
      );
    });
    return this.toDetail(principal, await this.load(id, legalDetailScope(principal)));
  }

  async addNote(principal: Principal, id: string, text: string, request: FastifyRequest) {
    const row = await this.load(id, legalDetailScope(principal));
    if (!canLegal(principal, 'legal.edit', row.store)) throw new AppError('FORBIDDEN');
    await this.services.prisma.$transaction(async (tx) => {
      await this.addEvent(tx, id, principal, { type: 'NOTE', text, visibleToStore: false });
      await this.services.audit.record(
        {
          action: 'legal.note',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'legal-case',
          resourceId: id,
          request,
        },
        tx,
      );
    });
  }

  // ─── Pièces jointes ───────────────────────────────────────────────────────────────────────────

  async upload(
    principal: Principal,
    id: string,
    input: { fileName: string | undefined; content: Buffer | null; declarant: unknown },
    request: FastifyRequest,
  ) {
    const { prisma, adapters, audit } = this.services;
    const row = await this.load(id, {
      OR: [legalDetailScope(principal), legalOwnScope(principal)],
    });
    const editor = canLegal(principal, 'legal.edit', row.store);
    if (!editor && !canLegal(principal, 'legal.declare', row.store))
      throw new AppError('FORBIDDEN');
    if (row.status === 'CLOSED') throw new AppError('CONFLICT', 'Ce dossier est clos.');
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
    const storageKey = generateStorageKey('legal');
    await adapters.storage.put(storageKey, content, type);
    const created = await prisma.$transaction(async (tx) => {
      const attachment = await tx.legalAttachment.create({
        data: {
          caseId: id,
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
        type: 'ATTACHMENT',
        text: attachment.fileName,
        visibleToStore: !editor,
        declarant,
      });
      await audit.record(
        {
          action: 'legal.attachment',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'legal-case',
          resourceId: id,
          metadata: { attachmentId: attachment.id },
          request,
        },
        tx,
      );
      return attachment;
    });
    return { id: created.id, fileName: created.fileName };
  }

  async attachment(
    principal: Principal,
    id: string,
    attachmentId: string,
    request: FastifyRequest,
  ) {
    const row = await this.load(id, legalDetailScope(principal));
    const file = row.attachments.find((item) => item.id === attachmentId);
    if (!file) throw new AppError('NOT_FOUND', 'Pièce introuvable.');
    const content = await this.services.adapters.storage.get(file.storageKey);
    await this.recordRead(principal, request, id, 'attachment');
    return { ...file, stream: content.stream };
  }

  // ─── Analyses ─────────────────────────────────────────────────────────────────────────────────

  async analytics(principal: Principal, query: Partial<LegalQuery>): Promise<LegalAnalytics> {
    const scope = canLegal(principal, 'legal.analytics')
      ? legalDetailScope(principal)
      : { id: { in: [] as string[] } };
    const rows = await this.services.prisma.legalCase.findMany({
      where: legalWhere(scope, query),
      select: {
        kind: true,
        status: true,
        createdAt: true,
        closedAt: true,
        compensationCents: true,
        deductibleCents: true,
        hygiene: { select: { announcedLevel: true, authority: true } },
        claim: { select: { claimType: true } },
      },
    });
    const mean = (values: number[]) =>
      values.length
        ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
        : null;
    const count = (keys: string[], labels: Readonly<Record<string, string>>) => {
      const map = new Map<string, number>();
      for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1);
      return [...map.entries()]
        .map(([key, value]) => ({ key, label: labels[key] ?? key, count: value }))
        .sort((a, b) => b.count - a.count);
    };
    const months = new Map<string, { HYGIENE: number; TIAC: number; CLAIM: number }>();
    for (const row of rows) {
      const key = row.createdAt.toISOString().slice(0, 7);
      const entry = months.get(key) ?? { HYGIENE: 0, TIAC: 0, CLAIM: 0 };
      entry[row.kind] += 1;
      months.set(key, entry);
    }
    const claims = rows.filter((row) => row.claim);
    const claimTypes = new Map<string, { count: number; compensationCents: number }>();
    for (const row of claims) {
      const key = row.claim?.claimType ?? 'OTHER';
      const entry = claimTypes.get(key) ?? { count: 0, compensationCents: 0 };
      entry.count += 1;
      entry.compensationCents += row.compensationCents ?? 0;
      claimTypes.set(key, entry);
    }
    return {
      count: rows.length,
      open: rows.filter((row) => row.status !== 'CLOSED').length,
      byKind: LEGAL_KINDS.map((kind) => {
        const ofKind = rows.filter((row) => row.kind === kind);
        return {
          key: kind,
          label: LEGAL_KIND_LABELS[kind],
          count: ofKind.length,
          avgDaysToClose: mean(
            ofKind.flatMap((row) =>
              row.closedAt
                ? [Math.round((row.closedAt.getTime() - row.createdAt.getTime()) / 86_400_000)]
                : [],
            ),
          ),
        };
      }),
      byMonth: [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => ({ key, label: key, ...value })),
      hygieneLevels: count(
        rows.flatMap((row) => (row.hygiene ? [row.hygiene.announcedLevel] : [])),
        HYGIENE_LEVEL_LABELS,
      ),
      hygieneAuthorities: count(
        rows.flatMap((row) => (row.hygiene ? [row.hygiene.authority] : [])),
        HYGIENE_AUTHORITY_LABELS,
      ),
      claimsByType: [...claimTypes.entries()]
        .map(([key, value]) => ({ key, label: CLAIM_TYPE_LABELS[key as ClaimType], ...value }))
        .sort((a, b) => b.count - a.count),
      compensationCents: rows.reduce((sum, row) => sum + (row.compensationCents ?? 0), 0),
      ...(canSeeDeductible(principal)
        ? { deductibleCents: rows.reduce((sum, row) => sum + (row.deductibleCents ?? 0), 0) }
        : {}),
    };
  }

  fields(row: Row) {
    return fieldsOf(row);
  }
}

export type { Row as LegalCaseRow };
