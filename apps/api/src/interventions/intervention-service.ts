import type {
  commentCreateSchema,
  interventionCreateSchema,
  invoiceCreateSchema,
  qualificationSchema,
  quoteCreateSchema,
  reassignSchema,
  reminderCreateSchema,
  statusChangeSchema,
  treatmentUpdateSchema,
} from '@portail/shared';
import {
  BANNER_NUMBER_CODES,
  CLOSED_STATUSES,
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_STATUS_LABELS,
  PRE_REQUEST_STATUSES,
  TREATMENT_STATUSES,
  URGENCY_LABELS,
  type InterventionDetail,
  type InterventionService as ServiceCode,
  type InterventionStatus,
  type InterventionSummary,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { declarantColumns } from '../declarant.js';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  canActOn,
  interventionScope,
  interventionView,
  type InterventionView,
} from '../policy/interventions.js';
import { can, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';

type Tx = Prisma.TransactionClient;

export const REQUEST_INCLUDE = {
  store: {
    select: {
      id: true,
      gescode: true,
      name: true,
      banner: true,
      legalEntityId: true,
      isActive: true,
    },
  },
  provider: { select: { id: true, name: true } },
} as const;

type RequestWithStore = Prisma.InterventionRequestGetPayload<{ include: typeof REQUEST_INCLUDE }>;

const iso = (value: Date | null) => value?.toISOString() ?? null;
const isoDate = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;
const toDate = (value: string | null | undefined) =>
  value === undefined
    ? undefined
    : value === null
      ? null
      : new Date(value.length === 10 ? `${value}T00:00:00Z` : value);

/** Numéro lisible (docs/04) : AA + code enseigne + Gescode (4 chiffres au moins) + séquence globale. */
export function formatInterventionNumber(
  year: number,
  banner: keyof typeof BANNER_NUMBER_CODES,
  gescode: string,
  sequence: number,
): string {
  return `${String(year % 100).padStart(2, '0')}${BANNER_NUMBER_CODES[banner]}${gescode.padStart(4, '0')}${String(sequence).padStart(5, '0')}`;
}

export function toSummary(request: RequestWithStore, view: InterventionView): InterventionSummary {
  return {
    id: request.id,
    number: request.number,
    store: {
      id: request.store.id,
      gescode: request.store.gescode,
      name: request.store.name,
      banner: request.store.banner,
    },
    service: request.service,
    urgency: request.urgency,
    status: request.status,
    createdAt: request.createdAt.toISOString(),
    breakdownType: request.breakdownType,
    description: request.description,
    provider: request.provider,
    updatedAt: request.updatedAt.toISOString(),
    // Le montant est une donnée interne au siège (hypothèse) : jamais renvoyé à un magasin.
    ...(view === 'full' ? { amountExcludingTaxCents: request.amountExcludingTaxCents } : {}),
  };
}

export function toTrack(request: RequestWithStore) {
  return {
    id: request.id,
    number: request.number,
    store: {
      id: request.store.id,
      gescode: request.store.gescode,
      name: request.store.name,
      banner: request.store.banner,
    },
    service: request.service,
    urgency: request.urgency,
    status: request.status,
    createdAt: request.createdAt.toISOString(),
  };
}

interface EventInput {
  type: string;
  text?: string | null;
  data?: Record<string, unknown>;
  visibleToStore: boolean;
  declarant?: { declarantName: string; declarantRole: string; viaSharedAccount: boolean };
}

/**
 * Demandes d'intervention (docs/04, prompt 03). Toute action passe par la politique d'accès
 * (policy/interventions.ts) et écrit, dans la même transaction, l'action, son événement de
 * chronologie et sa trace d'audit.
 */
export class InterventionService {
  constructor(private readonly services: AppServices) {}

  private authorLabel(
    principal: Principal,
    person?: { firstName: string | null; lastName: string | null },
  ): string {
    if (principal.kind === 'STORE_ACCOUNT') return `Magasin ${principal.login}`;
    const name = [person?.firstName, person?.lastName].filter(Boolean).join(' ');
    return name || principal.login;
  }

  async person(principal: Principal) {
    return this.services.prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
  }

  async addEvent(
    tx: Tx,
    requestId: string,
    principal: Principal | null,
    input: EventInput,
  ): Promise<void> {
    const person =
      principal?.kind === 'PERSON'
        ? await tx.user.findUnique({
            where: { id: principal.userId },
            select: { firstName: true, lastName: true },
          })
        : null;
    await tx.interventionEvent.create({
      data: {
        requestId,
        type: input.type,
        authorId: principal?.userId ?? null,
        authorLabel: principal
          ? this.authorLabel(principal, person ?? undefined)
          : 'Portail (automatique)',
        declarantName: input.declarant?.declarantName ?? null,
        declarantRole: input.declarant?.declarantRole ?? null,
        viaSharedAccount: input.declarant?.viaSharedAccount ?? false,
        text: input.text ?? null,
        ...(input.data ? { data: input.data as Prisma.InputJsonValue } : {}),
        visibleToStore: input.visibleToStore,
      },
    });
  }

  /** Demande visible par l'utilisateur, sinon 404 (on ne révèle pas son existence). */
  async load(
    principal: Principal,
    id: string,
    db: Prisma.TransactionClient | AppServices['prisma'] = this.services.prisma,
  ): Promise<RequestWithStore> {
    if (!interventionView(principal)) throw new AppError('FORBIDDEN');
    const request = await db.interventionRequest.findFirst({
      where: { AND: [{ id }, interventionScope(principal)] },
      include: REQUEST_INCLUDE,
    });
    if (!request) throw new AppError('NOT_FOUND', 'Demande introuvable.');
    return request;
  }

  private assertCan(
    principal: Principal,
    permission: Parameters<typeof canActOn>[1],
    request: RequestWithStore,
  ): void {
    if (!canActOn(principal, permission, request)) throw new AppError('FORBIDDEN');
  }

  private link(id: string): string {
    return `/interventions/${id}`;
  }

  // ─── Création ─────────────────────────────────────────────────────────────────────────────────

  async create(
    principal: Principal,
    input: z.output<typeof interventionCreateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, settings, notifications } = this.services;
    const storeId =
      principal.kind === 'STORE_ACCOUNT'
        ? principal.storeIds === 'ALL'
          ? undefined
          : principal.storeIds[0]
        : input.storeId;
    if (!storeId)
      throw new AppError('VALIDATION_ERROR', 'Choisissez le magasin concerné.', [
        { path: 'storeId', message: 'Magasin obligatoire.' },
      ]);
    const store = await prisma.store.findUnique({ where: { id: storeId } });
    if (!store || !can(principal, 'di.create', { storeId, legalEntityId: store.legalEntityId })) {
      throw new AppError('NOT_FOUND', 'Magasin introuvable.');
    }
    if (!store.isActive) throw new AppError('VALIDATION_ERROR', 'Ce magasin est inactif.');
    const config = await settings.interventions();
    if (!config.breakdownTypes[input.service].includes(input.breakdownType)) {
      throw new AppError('VALIDATION_ERROR', 'Type de panne inconnu pour ce service.', [
        { path: 'breakdownType', message: 'Type de panne inconnu.' },
      ]);
    }
    const person = await this.person(principal);
    const declarant = declarantColumns(principal, person, input.declarant);

    const created = await prisma.$transaction(async (tx) => {
      // Verrou par magasin : deux créations simultanées ne peuvent pas dépasser le seuil ensemble.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`intervention-store:${storeId}`}))`;
      const open = await tx.interventionRequest.count({
        where: { storeId, deletedAt: null, status: { notIn: [...CLOSED_STATUSES] } },
      });
      if (open >= config.blockThreshold) {
        throw new AppError(
          'CONFLICT',
          `Ce magasin a déjà ${String(open)} demandes non clôturées (maximum ${String(config.blockThreshold)}). Une nouvelle demande sera possible quand l’une d’elles sera clôturée.`,
        );
      }
      const [{ nextval }] = await tx.$queryRaw<
        [{ nextval: bigint }]
      >`SELECT nextval('intervention_number_seq')`;
      const number = formatInterventionNumber(
        new Date().getFullYear(),
        store.banner,
        store.gescode,
        Number(nextval),
      );
      const row = await tx.interventionRequest.create({
        data: {
          number,
          storeId,
          service: input.service,
          breakdownType: input.breakdownType,
          urgency: input.urgency,
          description: input.description,
          comment: input.comment ?? null,
          createdById: principal.userId,
          ...declarant,
        },
        include: REQUEST_INCLUDE,
      });
      await this.addEvent(tx, row.id, principal, {
        type: 'CREATED',
        text: input.description,
        data: {
          urgency: input.urgency,
          breakdownType: input.breakdownType,
          service: input.service,
        },
        visibleToStore: true,
        declarant,
      });
      await audit.record(
        {
          action: 'intervention.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: row.id,
          after: { number, storeId, service: input.service, urgency: input.urgency },
          request,
        },
        tx,
      );

      // Nouvelle demande à qualifier ; une panne bloquante déclenche une alerte immédiate (mail).
      const handlers = await notifications.serviceHandlers(
        input.service,
        store.legalEntityId,
        'di.qualify',
        tx,
      );
      const blocking = input.urgency === 'BLOCKING';
      // Panne bloquante : le MR du magasin est alerté aussi (prototype, version 6), par son compte.
      const regionalManagers =
        blocking && store.regionalManagerId
          ? (
              await tx.user.findMany({
                where: { personId: store.regionalManagerId, isActive: true, kind: 'PERSON' },
                select: { id: true },
              })
            ).map((user) => user.id)
          : [];
      await notifications.notify(
        [...handlers, ...regionalManagers],
        {
          type: blocking ? 'intervention.blocking' : 'intervention.new',
          title: blocking
            ? `Panne bloquante – ${store.gescode} ${store.name}`
            : `Nouvelle demande à qualifier – ${number}`,
          body: `${INTERVENTION_SERVICE_LABELS[input.service]} · ${input.breakdownType} · ${URGENCY_LABELS[input.urgency]}`,
          link: this.link(row.id),
        },
        { mail: blocking, db: tx },
      );
      return row;
    });
    return toSummary(created, interventionView(principal) ?? 'track');
  }

  // ─── Qualification ────────────────────────────────────────────────────────────────────────────

  async qualify(
    principal: Principal,
    id: string,
    input: z.output<typeof qualificationSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.qualify', current);
    if (current.status !== 'NEW' && current.status !== 'TO_CLARIFY') {
      throw new AppError('CONFLICT', 'Cette demande a déjà été qualifiée.');
    }
    const status: InterventionStatus =
      input.decision === 'ACCEPT'
        ? 'ACCEPTED'
        : input.decision === 'REFUSE'
          ? 'REFUSED'
          : 'TO_CLARIFY';
    await prisma.$transaction(async (tx) => {
      await tx.interventionRequest.update({
        where: { id },
        data: {
          status,
          statusReason: input.decision === 'ACCEPT' ? null : (input.message ?? null),
          ...(status === 'ACCEPTED' ? { acceptedAt: new Date() } : {}),
          ...(status === 'REFUSED' ? { closedAt: new Date() } : {}),
        },
      });
      await this.addEvent(tx, id, principal, {
        type: 'QUALIFIED',
        text: input.message ?? null,
        data: { decision: input.decision, from: current.status, to: status },
        visibleToStore: true,
      });
      await audit.record(
        {
          action: 'intervention.qualify',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          before: { status: current.status },
          after: { status },
          request,
        },
        tx,
      );
      const recipients = [
        ...(await notifications.storeAccounts(current.storeId, tx)),
        current.createdById,
      ].filter((userId) => userId !== principal.userId);
      await notifications.notify(
        recipients,
        {
          type: 'intervention.decision',
          title: `Demande ${current.number} : ${INTERVENTION_STATUS_LABELS[status].toLowerCase()}`,
          body:
            input.decision === 'CLARIFY'
              ? 'Le siège demande des précisions.'
              : `Décision du siège : ${INTERVENTION_STATUS_LABELS[status]}.`,
          link: this.link(id),
        },
        { mail: false, db: tx },
      );
    });
  }

  // ─── Échanges (commentaires et réponses du magasin) ────────────────────────────────────────────

  async comment(
    principal: Principal,
    id: string,
    input: z.output<typeof commentCreateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications } = this.services;
    const current = await this.load(principal, id);
    const view = interventionView(principal);
    if (
      !can(principal, 'di.comment', {
        storeId: current.storeId,
        legalEntityId: current.store.legalEntityId,
      })
    )
      throw new AppError('FORBIDDEN');
    const isStore = view === 'store';
    const person = await this.person(principal);
    const declarant = declarantColumns(principal, person, input.declarant);
    // Un magasin écrit toujours un message visible ; le siège choisit (interne par défaut).
    const visibleToStore = isStore ? true : view === 'full' && input.visibleToStore;
    const type = isStore && current.status === 'TO_CLARIFY' ? 'STORE_REPLY' : 'COMMENT';
    await prisma.$transaction(async (tx) => {
      await this.addEvent(tx, id, principal, { type, text: input.text, visibleToStore, declarant });
      await tx.interventionRequest.update({ where: { id }, data: { updatedAt: new Date() } });
      await audit.record(
        {
          action: 'intervention.comment',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          metadata: { visibleToStore, type },
          request,
        },
        tx,
      );
      if (isStore) {
        const handlers = await notifications.serviceHandlers(
          current.service,
          current.store.legalEntityId,
          'di.qualify',
          tx,
        );
        await notifications.notify(
          handlers,
          {
            type: 'intervention.store_message',
            title: `Message du magasin – ${current.number}`,
            body:
              type === 'STORE_REPLY'
                ? 'Le magasin a répondu à la demande de précisions.'
                : 'Le magasin a ajouté un message.',
            link: this.link(id),
          },
          { mail: false, db: tx },
        );
      } else if (visibleToStore) {
        await notifications.notify(
          await notifications.storeAccounts(current.storeId, tx),
          {
            type: 'intervention.message',
            title: `Message du siège – ${current.number}`,
            body: 'Le siège a ajouté un message à votre demande.',
            link: this.link(id),
          },
          { mail: false, db: tx },
        );
      }
    });
  }

  // ─── Traitement ───────────────────────────────────────────────────────────────────────────────

  private assertInTreatment(current: RequestWithStore): void {
    if (PRE_REQUEST_STATUSES.includes(current.status) || CLOSED_STATUSES.includes(current.status)) {
      throw new AppError('CONFLICT', 'Cette demande n’est pas en cours de traitement.');
    }
  }

  /** Prestataire actif, du bon service, de l'entité du magasin ou partagé (B6). */
  private async assertProvider(db: Tx, providerId: string, current: RequestWithStore) {
    const expected = current.service === 'IT' ? 'IT' : 'TECHNICAL';
    const provider = await db.provider.findFirst({
      where: {
        id: providerId,
        isActive: true,
        service: expected,
        OR: [{ legalEntityId: null }, { legalEntityId: current.store.legalEntityId }],
      },
    });
    if (!provider)
      throw new AppError(
        'VALIDATION_ERROR',
        'Prestataire introuvable, inactif ou hors de l’entité du magasin.',
        [{ path: 'providerId', message: 'Prestataire invalide.' }],
      );
    return provider;
  }

  async updateTreatment(
    principal: Principal,
    id: string,
    input: z.output<typeof treatmentUpdateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.edit', current);
    this.assertInTreatment(current);
    await prisma.$transaction(async (tx) => {
      const provider = input.providerId
        ? await this.assertProvider(tx, input.providerId, current)
        : null;
      const data = Object.fromEntries(
        Object.entries({
          ...input,
          deadline: toDate(input.deadline),
          startDate: toDate(input.startDate),
          endDate: toDate(input.endDate),
          arrivalAt: toDate(input.arrivalAt),
          departureAt: toDate(input.departureAt),
        }).filter(([, value]) => value !== undefined),
      );
      const updated = await tx.interventionRequest.update({
        where: { id },
        data,
        include: REQUEST_INCLUDE,
      });
      const changed = Object.keys(data).filter((key) => key !== 'hqComment');
      if (input.providerId !== undefined && input.providerId !== current.providerId) {
        await this.addEvent(tx, id, principal, {
          type: 'PROVIDER_CHANGED',
          text: provider ? `Prestataire : ${provider.name}` : 'Prestataire retiré',
          data: { providerId: input.providerId },
          visibleToStore: true,
        });
      }
      if (changed.length > 0) {
        await this.addEvent(tx, id, principal, {
          type: 'UPDATED',
          data: { fields: changed },
          visibleToStore: false,
        });
      }
      await audit.record(
        {
          action: 'intervention.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          before: toSummary(current, 'full'),
          after: { ...toSummary(updated, 'full'), fields: Object.keys(data) },
          request,
        },
        tx,
      );
    });
  }

  async changeStatus(
    principal: Principal,
    id: string,
    input: z.output<typeof statusChangeSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.edit', current);
    this.assertInTreatment(current);
    if (!TREATMENT_STATUSES.includes(input.status)) {
      throw new AppError('VALIDATION_ERROR', 'Ce stade se choisit par la qualification.');
    }
    if (input.status === current.status) return;
    if (
      input.status === 'DONE_INVOICED' &&
      (await prisma.invoice.count({ where: { requestId: id } })) === 0
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Enregistrez la facture avant de passer la demande en « Terminée facturée ».',
      );
    }
    const closing = CLOSED_STATUSES.includes(input.status);
    await prisma.$transaction(async (tx) => {
      await tx.interventionRequest.update({
        where: { id },
        data: { status: input.status, ...(closing ? { closedAt: new Date() } : {}) },
      });
      await this.addEvent(tx, id, principal, {
        type: 'STATUS_CHANGED',
        text: input.note ?? null,
        data: { from: current.status, to: input.status },
        visibleToStore: input.visibleToStore,
      });
      await audit.record(
        {
          action: 'intervention.status',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          before: { status: current.status },
          after: { status: input.status },
          request,
        },
        tx,
      );
      if (input.visibleToStore) {
        await notifications.notify(
          await notifications.storeAccounts(current.storeId, tx),
          {
            type: 'intervention.status',
            title: `Demande ${current.number} : ${INTERVENTION_STATUS_LABELS[input.status].toLowerCase()}`,
            body: `Nouveau stade : ${INTERVENTION_STATUS_LABELS[input.status]}.`,
            link: this.link(id),
          },
          { mail: false, db: tx },
        );
      }
    });
  }

  async reassign(
    principal: Principal,
    id: string,
    input: z.output<typeof reassignSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, settings, notifications } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.reassign', current);
    if (CLOSED_STATUSES.includes(current.status))
      throw new AppError('CONFLICT', 'Cette demande est clôturée.');
    if (input.service === current.service)
      throw new AppError('VALIDATION_ERROR', 'La demande est déjà dans ce service.');
    const config = await settings.interventions();
    if (!config.breakdownTypes[input.service].includes(input.breakdownType)) {
      throw new AppError('VALIDATION_ERROR', 'Type de panne inconnu pour ce service.', [
        { path: 'breakdownType', message: 'Type de panne inconnu.' },
      ]);
    }
    await prisma.$transaction(async (tx) => {
      // Le prestataire d'un autre service ne suit pas la demande.
      await tx.interventionRequest.update({
        where: { id },
        data: { service: input.service, breakdownType: input.breakdownType, providerId: null },
      });
      await this.addEvent(tx, id, principal, {
        type: 'REASSIGNED',
        text: input.note ?? null,
        data: { from: current.service, to: input.service },
        visibleToStore: true,
      });
      await audit.record(
        {
          action: 'intervention.reassign',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          before: { service: current.service },
          after: { service: input.service },
          request,
        },
        tx,
      );
      const handlers = await notifications.serviceHandlers(
        input.service,
        current.store.legalEntityId,
        'di.qualify',
        tx,
      );
      await notifications.notify(
        handlers,
        {
          type: 'intervention.reassigned',
          title: `Demande transférée – ${current.number}`,
          body: `Transférée vers le service ${INTERVENTION_SERVICE_LABELS[input.service]}.`,
          link: this.link(id),
        },
        { mail: false, db: tx },
      );
    });
  }

  // ─── Devis, factures, validation du paiement ─────────────────────────────────────────────────

  private async assertAttachment(
    db: Tx,
    requestId: string,
    attachmentId: string | undefined,
  ): Promise<string | null> {
    if (!attachmentId) return null;
    const found = await db.interventionAttachment.findFirst({
      where: { id: attachmentId, requestId, scanStatus: 'CLEAN' },
    });
    if (!found)
      throw new AppError('VALIDATION_ERROR', 'Pièce jointe introuvable sur ce dossier.', [
        { path: 'attachmentId', message: 'Pièce invalide.' },
      ]);
    return found.id;
  }

  async addQuote(
    principal: Principal,
    id: string,
    input: z.output<typeof quoteCreateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.edit', current);
    this.assertInTreatment(current);
    await prisma.$transaction(async (tx) => {
      const attachmentId = await this.assertAttachment(tx, id, input.attachmentId);
      const quote = await tx.quote.create({
        data: {
          requestId: id,
          reference: input.reference,
          amountCents: input.amountCents,
          receivedAt: new Date(`${input.receivedAt}T00:00:00Z`),
          attachmentId,
          createdById: principal.userId,
        },
      });
      await this.addEvent(tx, id, principal, {
        type: 'QUOTE_ADDED',
        text: `Devis ${input.reference}`,
        data: { quoteId: quote.id, amountCents: input.amountCents },
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'intervention.quote',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          after: quote,
          request,
        },
        tx,
      );
    });
  }

  async decideQuote(
    principal: Principal,
    id: string,
    quoteId: string,
    decision: 'APPROVED' | 'REJECTED',
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.edit', current);
    const quote = await prisma.quote.findFirst({ where: { id: quoteId, requestId: id } });
    if (!quote) throw new AppError('NOT_FOUND', 'Devis introuvable.');
    if (quote.status !== 'PENDING') throw new AppError('CONFLICT', 'Ce devis a déjà été traité.');
    await prisma.$transaction(async (tx) => {
      await tx.quote.update({
        where: { id: quoteId },
        data: { status: decision, decidedAt: new Date(), decidedById: principal.userId },
      });
      await this.addEvent(tx, id, principal, {
        type: 'QUOTE_DECIDED',
        text: `Devis ${quote.reference} ${decision === 'APPROVED' ? 'validé' : 'refusé'}`,
        data: { quoteId, decision },
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'intervention.quote.decide',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          after: { quoteId, decision },
          request,
        },
        tx,
      );
    });
  }

  async addInvoice(
    principal: Principal,
    id: string,
    input: z.output<typeof invoiceCreateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.edit', current);
    if (PRE_REQUEST_STATUSES.includes(current.status) || current.status === 'CANCELLED') {
      throw new AppError('CONFLICT', 'Cette demande n’est pas en cours de traitement.');
    }
    await prisma.$transaction(async (tx) => {
      const attachmentId = await this.assertAttachment(tx, id, input.attachmentId);
      const invoice = await tx.invoice.create({
        data: {
          requestId: id,
          reference: input.reference,
          amountCents: input.amountCents,
          invoiceDate: new Date(`${input.invoiceDate}T00:00:00Z`),
          attachmentId,
          createdById: principal.userId,
        },
      });
      await this.addEvent(tx, id, principal, {
        type: 'INVOICE_ADDED',
        text: `Facture ${input.reference}`,
        data: { invoiceId: invoice.id, amountCents: input.amountCents },
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'intervention.invoice',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          after: invoice,
          request,
        },
        tx,
      );
    });
  }

  /** Étapes exigées pour un montant (C1) : l'étape 2 au-delà du seuil, toujours si aucun seuil n'est fixé. */
  async requiredSteps(amountCents: number): Promise<number[]> {
    const { paymentStep2ThresholdCents } = await this.services.settings.interventions();
    return paymentStep2ThresholdCents !== null && amountCents <= paymentStep2ThresholdCents
      ? [1]
      : [1, 2];
  }

  /**
   * Validation du paiement : étape 1 (pay.1) puis étape 2 (pay.2) si le seuil l'exige. L'étape 2 est
   * faite par une autre personne que l'étape 1 (hypothèse : double regard).
   */
  async validatePayment(
    principal: Principal,
    id: string,
    invoiceId: string,
    step: 1 | 2,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, step === 1 ? 'pay.1' : 'pay.2', current);
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, requestId: id },
      include: { validations: true },
    });
    if (!invoice) throw new AppError('NOT_FOUND', 'Facture introuvable.');
    const required = await this.requiredSteps(invoice.amountCents);
    if (!required.includes(step))
      throw new AppError('VALIDATION_ERROR', 'Cette étape n’est pas requise pour ce montant.');
    if (invoice.validations.some((validation) => validation.step === step))
      throw new AppError('CONFLICT', 'Cette étape est déjà validée.');
    if (step === 2) {
      const first = invoice.validations.find((validation) => validation.step === 1);
      if (!first) throw new AppError('CONFLICT', 'L’étape 1 doit être validée d’abord.');
      if (first.validatedById === principal.userId)
        throw new AppError(
          'FORBIDDEN',
          'L’étape 2 est validée par une autre personne que l’étape 1.',
        );
    }
    const person = await this.person(principal);
    await prisma.$transaction(async (tx) => {
      await tx.paymentValidation.create({
        data: {
          invoiceId,
          step,
          validatedById: principal.userId,
          validatedBy: this.authorLabel(principal, person),
        },
      });
      await this.addEvent(tx, id, principal, {
        type: 'PAYMENT_VALIDATED',
        text: `Paiement de la facture ${invoice.reference} : étape ${String(step)} validée`,
        data: { invoiceId, step },
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'intervention.payment',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          after: { invoiceId, step, amountCents: invoice.amountCents },
          request,
        },
        tx,
      );
    });
  }

  // ─── Relances ─────────────────────────────────────────────────────────────────────────────────

  async addReminder(
    principal: Principal,
    id: string,
    input: z.output<typeof reminderCreateSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.edit', current);
    await prisma.$transaction(async (tx) => {
      const reminder = await tx.reminder.create({
        data: {
          requestId: id,
          dueAt: new Date(input.dueAt),
          note: input.note,
          createdById: principal.userId,
        },
      });
      await this.addEvent(tx, id, principal, {
        type: 'REMINDER_ADDED',
        text: input.note,
        data: { reminderId: reminder.id, dueAt: input.dueAt },
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'intervention.reminder',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          after: reminder,
          request,
        },
        tx,
      );
    });
  }

  async completeReminder(
    principal: Principal,
    id: string,
    reminderId: string,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const current = await this.load(principal, id);
    this.assertCan(principal, 'di.edit', current);
    const reminder = await prisma.reminder.findFirst({
      where: { id: reminderId, requestId: id, doneAt: null },
    });
    if (!reminder) throw new AppError('NOT_FOUND', 'Relance introuvable.');
    await prisma.$transaction(async (tx) => {
      await tx.reminder.update({ where: { id: reminderId }, data: { doneAt: new Date() } });
      await this.addEvent(tx, id, principal, {
        type: 'REMINDER_DONE',
        text: reminder.note,
        data: { reminderId },
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'intervention.reminder.done',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: id,
          request,
        },
        tx,
      );
    });
  }

  /** Tâche planifiée : relances échues → notification au créateur de la relance et au service. */
  async notifyDueReminders(now = new Date()): Promise<number> {
    const { prisma, notifications } = this.services;
    const due = await prisma.reminder.findMany({
      where: { doneAt: null, notifiedAt: null, dueAt: { lte: now } },
      include: { request: { include: REQUEST_INCLUDE } },
      take: 100,
    });
    for (const reminder of due) {
      await prisma.$transaction(async (tx) => {
        const claimed = await tx.reminder.updateMany({
          where: { id: reminder.id, notifiedAt: null },
          data: { notifiedAt: now },
        });
        if (claimed.count !== 1) return;
        await this.addEvent(tx, reminder.requestId, null, {
          type: 'REMINDER_DUE',
          text: reminder.note,
          data: { reminderId: reminder.id },
          visibleToStore: false,
        });
        await notifications.notify(
          [reminder.createdById],
          {
            type: 'intervention.reminder',
            title: `Relance échue – ${reminder.request.number}`,
            body: reminder.note,
            link: this.link(reminder.requestId),
          },
          { db: tx },
        );
      });
    }
    return due.length;
  }

  // ─── Lecture ──────────────────────────────────────────────────────────────────────────────────

  async detail(
    principal: Principal,
    id: string,
    request: FastifyRequest,
  ): Promise<InterventionDetail | (ReturnType<typeof toTrack> & { trackOnly: true })> {
    const { prisma, audit } = this.services;
    const view = interventionView(principal);
    const current = await this.load(principal, id);
    if (view === 'track') return { ...toTrack(current), trackOnly: true };
    const storeView = view === 'store';
    const [full, requiredByInvoice] = await Promise.all([
      prisma.interventionRequest.findUniqueOrThrow({
        where: { id },
        include: {
          ...REQUEST_INCLUDE,
          // Un magasin ne reçoit jamais les événements ni les pièces internes au siège.
          events: {
            where: storeView ? { visibleToStore: true } : {},
            orderBy: { createdAt: 'asc' },
          },
          attachments: {
            where: storeView ? { visibleToStore: true } : {},
            orderBy: { createdAt: 'asc' },
          },
          quotes: { orderBy: { createdAt: 'asc' } },
          invoices: {
            orderBy: { createdAt: 'asc' },
            include: { validations: { orderBy: { step: 'asc' } } },
          },
          workOrders: {
            orderBy: { createdAt: 'asc' },
            include: { provider: { select: { name: true } } },
          },
          reminders: { orderBy: { dueAt: 'asc' } },
        },
      }),
      this.services.settings.interventions(),
    ]);
    await audit.recordSafely({
      action: 'read',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'intervention',
      resourceId: id,
      request,
    });
    const steps = (amount: number) =>
      requiredByInvoice.paymentStep2ThresholdCents !== null &&
      amount <= requiredByInvoice.paymentStep2ThresholdCents
        ? [1]
        : [1, 2];
    const now = Date.now();
    return {
      ...toSummary(full, storeView ? 'store' : 'full'),
      comment: full.comment,
      statusReason: full.statusReason,
      declarantName: full.declarantName,
      declarantRole: full.declarantRole,
      viaSharedAccount: full.viaSharedAccount,
      deadline: isoDate(full.deadline),
      activity: full.activity,
      startDate: isoDate(full.startDate),
      endDate: isoDate(full.endDate),
      arrivalAt: iso(full.arrivalAt),
      departureAt: iso(full.departureAt),
      qualityRating: full.qualityRating,
      events: full.events.map((event) => ({
        id: event.id,
        type: event.type,
        createdAt: event.createdAt.toISOString(),
        authorLabel: event.authorLabel,
        declarantName: event.declarantName,
        declarantRole: event.declarantRole,
        viaSharedAccount: event.viaSharedAccount,
        text: event.text,
        // Les montants des événements restent internes.
        data: storeView ? null : event.data,
        visibleToStore: event.visibleToStore,
      })),
      attachments: full.attachments.map((attachment) => ({
        id: attachment.id,
        kind: attachment.kind,
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        size: attachment.size,
        scanStatus: attachment.scanStatus,
        visibleToStore: attachment.visibleToStore,
        createdAt: attachment.createdAt.toISOString(),
      })),
      ...(storeView
        ? {}
        : {
            hqComment: full.hqComment,
            quotes: full.quotes.map((quote) => ({
              id: quote.id,
              reference: quote.reference,
              amountCents: quote.amountCents,
              receivedAt: quote.receivedAt.toISOString().slice(0, 10),
              status: quote.status,
              attachmentId: quote.attachmentId,
            })),
            invoices: full.invoices.map((invoice) => ({
              id: invoice.id,
              reference: invoice.reference,
              amountCents: invoice.amountCents,
              invoiceDate: invoice.invoiceDate.toISOString().slice(0, 10),
              attachmentId: invoice.attachmentId,
              validations: invoice.validations.map((validation) => ({
                step: validation.step,
                validatedBy: validation.validatedBy,
                validatedAt: validation.validatedAt.toISOString(),
              })),
              requiredSteps: steps(invoice.amountCents),
            })),
            workOrders: full.workOrders.map((order) => ({
              id: order.id,
              provider: order.provider.name,
              recipients: order.recipients,
              status: order.status,
              attempts: order.attempts,
              lastError: order.lastError,
              sentAt: iso(order.sentAt),
              createdAt: order.createdAt.toISOString(),
            })),
            reminders: full.reminders.map((reminder) => ({
              id: reminder.id,
              dueAt: reminder.dueAt.toISOString(),
              note: reminder.note,
              doneAt: iso(reminder.doneAt),
              overdue: !reminder.doneAt && reminder.dueAt.getTime() < now,
            })),
          }),
    };
  }

  serviceLabel(service: ServiceCode): string {
    return INTERVENTION_SERVICE_LABELS[service];
  }
}
