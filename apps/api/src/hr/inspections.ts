import type {
  InspectionDto,
  inspectionCreateSchema,
  inspectionFollowUpSchema,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { declarantColumns } from '../declarant.js';
import { AppError } from '../errors.js';
import { dayDate, isoDay, nextNumber, todayInParis } from '../finance/numbers.js';
import type { Prisma } from '../generated/prisma/client.js';
import { canHr, inspectionScope } from '../policy/hr.js';
import type { Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { HrMailer } from './mailer.js';

const INCLUDE = {
  store: { select: { id: true, gescode: true, name: true, banner: true, legalEntityId: true } },
  followUps: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.LaborInspectionVisitInclude;
type Row = Prisma.LaborInspectionVisitGetPayload<{ include: typeof INCLUDE }>;

/**
 * Visites de l'inspection du travail (docs/04) : déclaration par le magasin (commentaire
 * obligatoire), envoi à la RH avec copie chargé(e) RH et MR, suivi RH. Lectures tracées.
 */
export class InspectionService {
  private readonly mailer: HrMailer;

  constructor(private readonly services: AppServices) {
    this.mailer = new HrMailer(services);
  }

  async declare(
    principal: Principal,
    input: z.output<typeof inspectionCreateSchema>,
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
    if (!store || !canHr(principal, 'hr.inspection.declare', store))
      throw new AppError('FORBIDDEN');
    if (input.visitDate > todayInParis())
      throw new AppError('VALIDATION_ERROR', 'La visite ne peut pas être dans le futur.', [
        { path: 'visitDate', message: 'Date dans le futur.' },
      ]);
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const declarant = declarantColumns(principal, person, input.declarant);
    const row = await prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, 'IT', Number(input.visitDate.slice(0, 4)), 4);
      const created = await tx.laborInspectionVisit.create({
        data: {
          number,
          storeId: store.id,
          visitDate: dayDate(input.visitDate),
          visitTime: input.visitTime,
          inspectorName: input.inspectorName,
          comment: input.comment,
          createdById: principal.userId,
          ...declarant,
        },
      });
      await audit.record(
        {
          action: 'hr.inspection.declare',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'labor-inspection',
          resourceId: created.id,
          after: { number, storeId: store.id, visitDate: input.visitDate },
          request,
        },
        tx,
      );
      const handlers = await notifications.spaceHandlers(
        'HR',
        store.legalEntityId,
        'hr.inspection.process',
        tx,
      );
      await notifications.notify(
        handlers,
        {
          type: 'hr.inspection.declared',
          title: `Visite de l’inspection du travail – ${number}`,
          body: `Magasin ${store.gescode}.`,
          link: `/rh/inspections/${created.id}`,
        },
        { mail: false, db: tx },
      );
      await this.mailer.inspectionMail(tx, created.id);
      return created;
    });
    await this.services.outbox.processDue();
    return { id: row.id, number: row.number };
  }

  private toDto(row: Row): InspectionDto {
    return {
      id: row.id,
      number: row.number,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      visitDate: isoDay(row.visitDate),
      visitTime: row.visitTime,
      inspectorName: row.inspectorName,
      comment: row.comment,
      declarantName: row.declarantName,
      declarantRole: row.declarantRole,
      viaSharedAccount: row.viaSharedAccount,
      status: row.status,
      followUps: row.followUps.map((item) => ({
        id: item.id,
        status: item.status,
        text: item.text,
        author: item.author,
        createdAt: item.createdAt.toISOString(),
      })),
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(principal: Principal, request: FastifyRequest) {
    const rows = await this.services.prisma.laborInspectionVisit.findMany({
      where: inspectionScope(principal),
      include: INCLUDE,
      orderBy: [{ visitDate: 'desc' }, { createdAt: 'desc' }],
      take: 500,
    });
    await this.services.audit.record({
      action: 'hr.inspection.read.list',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'labor-inspection',
      metadata: { ids: rows.map((row) => row.id) },
      request,
    });
    return { items: rows.map((row) => this.toDto(row)) };
  }

  private async load(principal: Principal, id: string): Promise<Row> {
    const row = await this.services.prisma.laborInspectionVisit.findFirst({
      where: { AND: [{ id }, inspectionScope(principal)] },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Visite introuvable.');
    return row;
  }

  async detail(principal: Principal, id: string, request: FastifyRequest) {
    const row = await this.load(principal, id);
    await this.services.audit.record({
      action: 'hr.inspection.read.detail',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'labor-inspection',
      resourceId: id,
      request,
    });
    return this.toDto(row);
  }

  async followUp(
    principal: Principal,
    id: string,
    input: z.output<typeof inspectionFollowUpSchema>,
    request: FastifyRequest,
  ) {
    const { prisma, audit } = this.services;
    const row = await this.load(principal, id);
    if (!canHr(principal, 'hr.inspection.process', row.store)) throw new AppError('FORBIDDEN');
    if (row.status === 'CLOSED') throw new AppError('CONFLICT', 'Cette visite est close.');
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const author = [person.firstName, person.lastName].filter(Boolean).join(' ') || principal.login;
    await prisma.$transaction(async (tx) => {
      await tx.inspectionFollowUp.create({
        data: {
          visitId: id,
          status: input.status,
          text: input.text,
          authorId: principal.userId,
          author,
        },
      });
      await tx.laborInspectionVisit.update({
        where: { id },
        data: {
          status: input.status,
          ...(input.status === 'CLOSED' ? { closedAt: new Date() } : {}),
        },
      });
      await audit.record(
        {
          action: 'hr.inspection.follow-up',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'labor-inspection',
          resourceId: id,
          before: { status: row.status },
          after: { status: input.status },
          request,
        },
        tx,
      );
    });
    return this.detail(principal, id, request);
  }
}
