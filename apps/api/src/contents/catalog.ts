import type {
  contactInputSchema,
  staffRequestInputSchema,
  staffRequestUpdateSchema,
  trainingInputSchema,
} from '@portail/shared';
import { type ContactDto, type StaffRequestDto, type TrainingDto } from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { declarantColumns } from '../declarant.js';
import { AppError } from '../errors.js';
import { dayDate, isoDay } from '../finance/numbers.js';
import type { Prisma } from '../generated/prisma/client.js';
import { canEditContent, TRAINING_SPACE } from '../policy/contents.js';
import { can, storeScope, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { bannerFilter, visibleBanners } from './contents.js';

const REQUEST_INCLUDE = {
  store: { select: { id: true, gescode: true, name: true, legalEntityId: true } },
  training: { select: { id: true, title: true } },
} satisfies Prisma.StaffRequestInclude;
type RequestRow = Prisma.StaffRequestGetPayload<{ include: typeof REQUEST_INCLUDE }>;

/** Formations, demandes de formation ou de recrutement, contacts utiles (prompt 07, tâches 4-5). */
export class CatalogService {
  constructor(private readonly services: AppServices) {}

  // ─── Formations ───────────────────────────────────────────────────────────────────────────────

  async trainings(includeInactive: boolean): Promise<{ items: TrainingDto[] }> {
    const rows = await this.services.prisma.training.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ category: 'desc' }, { title: 'asc' }],
    });
    return {
      items: rows.map((row) => ({
        id: row.id,
        title: row.title,
        category: row.category as TrainingDto['category'],
        audience: row.audience,
        durationHours: row.durationHours,
        reference: row.reference,
        isActive: row.isActive,
      })),
    };
  }

  async saveTraining(
    principal: Principal,
    id: string | null,
    input: z.output<typeof trainingInputSchema>,
    request: FastifyRequest,
  ) {
    if (!canEditContent(principal, TRAINING_SPACE)) throw new AppError('FORBIDDEN');
    const data = { ...input, reference: input.reference ?? null };
    const row = id
      ? await this.services.prisma.training.update({ where: { id }, data }).catch(() => {
          throw new AppError('NOT_FOUND', 'Formation introuvable.');
        })
      : await this.services.prisma.training.create({ data });
    await this.services.audit.record({
      action: 'training.save',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'training',
      resourceId: row.id,
      after: input,
      request,
    });
    return row.id;
  }

  // ─── Demandes de formation et de recrutement ──────────────────────────────────────────────────

  private scope(principal: Principal): Prisma.StaffRequestWhereInput {
    if (
      !can(principal, 'hr.requests.create') &&
      !can(principal, 'hr.requests.process', { space: 'HR' })
    )
      return { id: { in: [] } };
    return { store: storeScope(principal) };
  }

  private toDto(row: RequestRow): StaffRequestDto {
    return {
      id: row.id,
      kind: row.kind as StaffRequestDto['kind'],
      store: { id: row.store.id, gescode: row.store.gescode, name: row.store.name },
      training: row.training,
      jobTitle: row.jobTitle,
      headcount: row.headcount,
      desiredDate: row.desiredDate ? isoDay(row.desiredDate) : null,
      details: row.details,
      status: row.status as StaffRequestDto['status'],
      response: row.response,
      declarantName: row.declarantName,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async requests(principal: Principal) {
    const rows = await this.services.prisma.staffRequest.findMany({
      where: this.scope(principal),
      include: REQUEST_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    return { items: rows.map((row) => this.toDto(row)) };
  }

  async createRequest(
    principal: Principal,
    input: z.output<typeof staffRequestInputSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit, notifications } = this.services;
    const storeId =
      principal.kind === 'STORE_ACCOUNT' && principal.storeIds !== 'ALL'
        ? principal.storeIds[0]
        : input.storeId;
    if (!storeId)
      throw new AppError('VALIDATION_ERROR', 'Choisissez le magasin.', [
        { path: 'storeId', message: 'Choisissez le magasin.' },
      ]);
    const store = await prisma.store.findUnique({ where: { id: storeId } });
    if (
      !store ||
      !can(principal, 'hr.requests.create', {
        storeId: store.id,
        legalEntityId: store.legalEntityId,
      })
    )
      throw new AppError('FORBIDDEN');
    if (
      input.trainingId &&
      !(await prisma.training.findFirst({ where: { id: input.trainingId, isActive: true } }))
    )
      throw new AppError('VALIDATION_ERROR', 'Formation inconnue.');
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const declarant = declarantColumns(principal, person, input.declarant);
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.staffRequest.create({
        data: {
          kind: input.kind,
          storeId: store.id,
          trainingId: input.kind === 'TRAINING' ? (input.trainingId ?? null) : null,
          jobTitle: input.kind === 'RECRUITMENT' ? (input.jobTitle ?? null) : null,
          headcount: input.kind === 'RECRUITMENT' ? (input.headcount ?? 1) : null,
          desiredDate: input.desiredDate ? dayDate(input.desiredDate) : null,
          details: input.details,
          createdById: principal.userId,
          ...declarant,
        },
        include: REQUEST_INCLUDE,
      });
      await audit.record(
        {
          action: 'staff-request.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'staff-request',
          resourceId: created.id,
          after: { kind: input.kind, storeId: store.id },
          request,
        },
        tx,
      );
      await notifications.notify(
        await notifications.spaceHandlers('HR', store.legalEntityId, 'hr.requests.process', tx),
        {
          type: 'hr.staff-request',
          title:
            input.kind === 'TRAINING'
              ? 'Nouvelle demande de formation'
              : 'Nouvelle demande de recrutement',
          body: `Magasin ${store.gescode}.`,
          link: '/formations/demandes',
        },
        { mail: false, db: tx },
      );
      return created;
    });
    return this.toDto(row);
  }

  async updateRequest(
    principal: Principal,
    id: string,
    input: z.output<typeof staffRequestUpdateSchema>,
    request: FastifyRequest,
  ) {
    const row = await this.services.prisma.staffRequest.findFirst({
      where: { id, ...this.scope(principal) },
      include: REQUEST_INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Demande introuvable.');
    if (
      !can(principal, 'hr.requests.process', {
        storeId: row.storeId,
        legalEntityId: row.store.legalEntityId,
        space: 'HR',
      })
    )
      throw new AppError('FORBIDDEN');
    const updated = await this.services.prisma.$transaction(async (tx) => {
      const saved = await tx.staffRequest.update({
        where: { id },
        data: { status: input.status, response: input.response ?? null },
        include: REQUEST_INCLUDE,
      });
      await this.services.audit.record(
        {
          action: 'staff-request.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'staff-request',
          resourceId: id,
          before: { status: row.status },
          after: { status: input.status },
          request,
        },
        tx,
      );
      await this.services.notifications.notify(
        [...(await this.services.notifications.storeAccounts(row.storeId, tx)), row.createdById],
        {
          type: 'hr.staff-request.status',
          title: 'Demande RH mise à jour',
          body: `Nouveau statut pour la demande du magasin ${row.store.gescode}.`,
          link: '/formations/demandes',
        },
        { mail: false, db: tx },
      );
      return saved;
    });
    return this.toDto(updated);
  }

  // ─── Contacts utiles ──────────────────────────────────────────────────────────────────────────

  private contactDto(row: Prisma.ContactGetPayload<object>): ContactDto {
    return {
      id: row.id,
      category: row.category as ContactDto['category'],
      name: row.name,
      role: row.role,
      phone: row.phone,
      email: row.email,
      banner: row.banner,
      order: row.order,
    };
  }

  /** Contacts selon l'enseigne du magasin (docs/04). */
  async contacts(principal: Principal) {
    const banners = await visibleBanners(this.services, principal);
    const rows = await this.services.prisma.contact.findMany({
      where: bannerFilter(banners),
      orderBy: [{ category: 'asc' }, { order: 'asc' }, { name: 'asc' }],
    });
    return { items: rows.map((row) => this.contactDto(row)) };
  }

  async saveContact(
    principal: Principal,
    id: string | null,
    input: z.output<typeof contactInputSchema>,
    request: FastifyRequest,
  ) {
    if (!canEditContent(principal, 'GENERAL')) throw new AppError('FORBIDDEN');
    const data = {
      ...input,
      role: input.role ?? null,
      phone: input.phone ?? null,
      email: input.email?.toLowerCase() ?? null,
    };
    const row = id
      ? await this.services.prisma.contact.update({ where: { id }, data }).catch(() => {
          throw new AppError('NOT_FOUND', 'Contact introuvable.');
        })
      : await this.services.prisma.contact.create({ data });
    await this.services.audit.record({
      action: 'contact.save',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'contact',
      resourceId: row.id,
      request,
    });
    return this.contactDto(row);
  }

  async deleteContact(principal: Principal, id: string, request: FastifyRequest) {
    if (!canEditContent(principal, 'GENERAL')) throw new AppError('FORBIDDEN');
    const deleted = await this.services.prisma.contact.deleteMany({ where: { id } });
    if (deleted.count === 0) throw new AppError('NOT_FOUND', 'Contact introuvable.');
    await this.services.audit.record({
      action: 'contact.delete',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'contact',
      resourceId: id,
      request,
    });
  }
}
