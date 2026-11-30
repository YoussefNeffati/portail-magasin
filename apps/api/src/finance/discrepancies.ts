import type { discrepancyCreateSchema, discrepancyListQuerySchema } from '@portail/shared';
import {
  DISCREPANCY_MAX_ATTACHMENT_BYTES,
  DISCREPANCY_REASON_LABELS,
  type DiscrepancyDto,
  type DiscrepancyStatRow,
  type DiscrepancyStats,
  type SanctionPrefill,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { generateStorageKey } from '../adapters/index.js';
import { declarantColumns } from '../declarant.js';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import { displayName, sha256Hex, sniffType } from '../interventions/files.js';
import { canFinance, discrepancyScope } from '../policy/finance.js';
import type { Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { dayDate, isoDay, nextNumber, todayInParis } from './numbers.js';
import { buildDiscrepancySummaryPdf } from './pdf.js';

export type DiscrepancyCreateInput = z.output<typeof discrepancyCreateSchema>;
export type DiscrepancyQuery = z.output<typeof discrepancyListQuerySchema>;

const INCLUDE = {
  store: { select: { id: true, gescode: true, name: true, banner: true, legalEntityId: true } },
  attachments: {
    select: { id: true, fileName: true, contentType: true, size: true },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.CashDiscrepancyInclude;

type Row = Prisma.CashDiscrepancyGetPayload<{ include: typeof INCLUDE }>;

export function discrepancyWhere(
  principal: Principal,
  query: Partial<DiscrepancyQuery>,
): Prisma.CashDiscrepancyWhereInput {
  const and: Prisma.CashDiscrepancyWhereInput[] = [discrepancyScope(principal)];
  if (query.from) and.push({ date: { gte: dayDate(query.from) } });
  if (query.to) and.push({ date: { lte: dayDate(query.to) } });
  if (query.storeIds?.length) and.push({ storeId: { in: query.storeIds } });
  if (query.banner) and.push({ store: { banner: query.banner } });
  if (query.regionalManagerId) and.push({ store: { regionalManagerId: query.regionalManagerId } });
  if (query.regionalDirectorId)
    and.push({ store: { regionalManager: { managerId: query.regionalDirectorId } } });
  if (query.reason) and.push({ reason: query.reason });
  if (query.sign === 'positive') and.push({ amountCents: { gt: 0 } });
  if (query.sign === 'negative') and.push({ amountCents: { lt: 0 } });
  if (query.q) {
    and.push({
      OR: [
        { number: { contains: query.q, mode: 'insensitive' } },
        { comment: { contains: query.q, mode: 'insensitive' } },
        { store: { gescode: { startsWith: query.q } } },
        { store: { name: { contains: query.q, mode: 'insensitive' } } },
      ],
    });
  }
  return { AND: and };
}

function orderBy(query: DiscrepancyQuery): Prisma.CashDiscrepancyOrderByWithRelationInput[] {
  switch (query.sort) {
    case 'amount':
      return [{ amountCents: query.order }, { date: 'desc' }];
    case 'store':
      return [{ store: { gescode: query.order } }, { date: 'desc' }];
    case 'createdAt':
      return [{ createdAt: query.order }];
    default:
      return [{ date: query.order }, { createdAt: 'desc' }];
  }
}

interface PreparedFile {
  storageKey: string;
  fileName: string;
  contentType: string;
  size: number;
  sha256: string;
  content: Buffer;
}

/**
 * Écarts de caisse (docs/04) : déclaration avec déclarant, envoi au service Flux financier (copie
 * MR et DR) avec un PDF récapitulatif. L'écart et le mail sont écrits dans la même transaction :
 * pas d'écart enregistré sans envoi en file.
 */
export class DiscrepancyService {
  constructor(private readonly services: AppServices) {}

  private async resolveStore(principal: Principal, storeId: string | undefined) {
    const id =
      principal.kind === 'STORE_ACCOUNT' && principal.storeIds !== 'ALL'
        ? principal.storeIds[0]
        : storeId;
    if (!id)
      throw new AppError('VALIDATION_ERROR', 'Choisissez le magasin.', [
        { path: 'storeId', message: 'Choisissez le magasin.' },
      ]);
    const store = await this.services.prisma.store.findUnique({
      where: { id },
      include: {
        legalEntity: { select: { name: true } },
        regionalManager: {
          select: {
            email: true,
            isActive: true,
            manager: { select: { email: true, isActive: true } },
          },
        },
      },
    });
    if (!store || !canFinance(principal, 'finance.discrepancy.create', store))
      throw new AppError('FORBIDDEN');
    if (!store.isActive) throw new AppError('VALIDATION_ERROR', 'Ce magasin est inactif.');
    return store;
  }

  /** Pièces : 3 Mo au plus, PDF ou image reconnus par leur contenu, analysées par l'antivirus. */
  private async prepareFiles(
    files: DiscrepancyCreateInput['attachments'],
  ): Promise<PreparedFile[]> {
    const prepared: PreparedFile[] = [];
    for (const [index, file] of files.entries()) {
      const content = Buffer.from(file.contentBase64, 'base64');
      const path = `attachments.${String(index)}`;
      if (content.length === 0)
        throw new AppError('VALIDATION_ERROR', 'Fichier vide.', [
          { path, message: 'Fichier vide.' },
        ]);
      if (content.length > DISCREPANCY_MAX_ATTACHMENT_BYTES)
        throw new AppError('PAYLOAD_TOO_LARGE', `« ${file.fileName} » dépasse 3 Mo.`, [
          { path, message: 'Fichier trop volumineux (3 Mo au maximum).' },
        ]);
      const type = sniffType(content);
      if (!type)
        throw new AppError(
          'VALIDATION_ERROR',
          `« ${file.fileName} » : type refusé (PDF, JPEG ou PNG uniquement).`,
          [{ path, message: 'Type de fichier refusé : PDF, JPEG ou PNG uniquement.' }],
        );
      if ((await this.services.adapters.scanner.scan(content)) !== 'CLEAN')
        throw new AppError(
          'VALIDATION_ERROR',
          `« ${file.fileName} » a été refusé par l’analyse antivirus.`,
          [{ path, message: 'Fichier refusé par l’analyse antivirus.' }],
        );
      prepared.push({
        storageKey: generateStorageKey('finance'),
        fileName: displayName(file.fileName, type),
        contentType: type,
        size: content.length,
        sha256: sha256Hex(content),
        content,
      });
    }
    return prepared;
  }

  async create(principal: Principal, input: DiscrepancyCreateInput, request: FastifyRequest) {
    const { prisma, adapters, audit, outbox, settings } = this.services;
    const store = await this.resolveStore(principal, input.storeId);
    if (input.date > todayInParis())
      throw new AppError('VALIDATION_ERROR', 'La date ne peut pas être dans le futur.', [
        { path: 'date', message: 'La date ne peut pas être dans le futur.' },
      ]);
    const person = await prisma.user.findUniqueOrThrow({
      where: { id: principal.userId },
      select: { firstName: true, lastName: true },
    });
    const declarant = declarantColumns(principal, person, input.declarant);
    const routing = await settings.discrepancyRouting(store.legalEntityId);
    if (routing.recipients.length === 0)
      throw new AppError(
        'VALIDATION_ERROR',
        'Aucun destinataire « Flux financier » n’est paramétré pour l’entité de ce magasin : prévenez l’administrateur. L’écart n’a pas été enregistré.',
      );
    const manager = store.regionalManager;
    const copies = routing.copyRegionalManagers
      ? [
          manager?.isActive ? manager.email : null,
          manager?.manager?.isActive ? manager.manager.email : null,
        ].filter((email): email is string => !!email && !routing.recipients.includes(email))
      : [];
    const files = await this.prepareFiles(input.attachments);
    const createdAt = new Date();
    const summaryKey = generateStorageKey('finance');
    const stored: string[] = [];

    try {
      for (const file of files) {
        await adapters.storage.put(file.storageKey, file.content, file.contentType);
        stored.push(file.storageKey);
      }
      const result = await prisma.$transaction(async (tx) => {
        const number = await nextNumber(tx, 'EC', Number(input.date.slice(0, 4)));
        const pdf = await buildDiscrepancySummaryPdf({
          number,
          store,
          entityName: store.legalEntity.name,
          date: input.date,
          amountCents: input.amountCents,
          reason: input.reason,
          comment: input.comment ?? null,
          declarant: `${declarant.declarantName} (${declarant.declarantRole})`,
          attachments: files.map((file) => file.fileName),
          createdAt,
        });
        await adapters.storage.put(summaryKey, pdf, 'application/pdf');
        stored.push(summaryKey);
        const outboxId = await outbox.enqueue(
          {
            sender: 'finance',
            from: await settings.financeMailbox(store.legalEntityId),
            to: routing.recipients,
            cc: copies,
            subject: `Écart de caisse ${number} – ${store.gescode} ${store.name}`,
            text: [
              'Bonjour,',
              '',
              `Un écart de caisse a été déclaré par le magasin ${store.gescode} ${store.name} :`,
              `- date : ${input.date.split('-').reverse().join('/')}`,
              `- motif : ${DISCREPANCY_REASON_LABELS[input.reason]}`,
              '',
              'Le détail figure dans le récapitulatif joint et dans le portail.',
            ].join('\n'),
            attachments: [
              {
                fileName: `ecart-${number}.pdf`,
                contentType: 'application/pdf',
                storageKey: summaryKey,
              },
              ...files.map((file) => ({
                fileName: file.fileName,
                contentType: file.contentType,
                storageKey: file.storageKey,
              })),
            ],
          },
          tx,
        );
        const row = await tx.cashDiscrepancy.create({
          data: {
            number,
            storeId: store.id,
            date: dayDate(input.date),
            amountCents: input.amountCents,
            reason: input.reason,
            comment: input.comment ?? null,
            createdById: principal.userId,
            ...declarant,
            recipients: routing.recipients,
            copies,
            summaryKey,
            outboxId,
            createdAt,
            attachments: {
              create: files.map((file) => ({
                storageKey: file.storageKey,
                fileName: file.fileName,
                contentType: file.contentType,
                size: file.size,
                sha256: file.sha256,
                scanStatus: 'CLEAN' as const,
              })),
            },
          },
        });
        await audit.record(
          {
            action: 'finance.discrepancy.create',
            outcome: 'SUCCESS',
            actor: actorOf(principal),
            resourceType: 'cash-discrepancy',
            resourceId: row.id,
            after: {
              number,
              storeId: store.id,
              date: input.date,
              amountCents: input.amountCents,
              reason: input.reason,
              attachments: files.length,
              recipients: routing.recipients.length,
              copies: copies.length,
            },
            request,
          },
          tx,
        );
        return row;
      });
      // Envoi immédiat ; la tâche de fond reprend en cas d'échec.
      await outbox.processDue();
      return {
        id: result.id,
        number: result.number,
        recipients: result.recipients,
        copies: result.copies,
      };
    } catch (error) {
      // Rien n'est enregistré : on retire les fichiers déjà déposés.
      await Promise.all(stored.map((key) => adapters.storage.delete(key).catch(() => undefined)));
      throw error;
    }
  }

  private async mailStatuses(rows: readonly Row[]) {
    const outboxes = await this.services.prisma.mailOutbox.findMany({
      where: { id: { in: rows.map((row) => row.outboxId) } },
      select: { id: true, status: true },
    });
    return new Map(outboxes.map((item) => [item.id, item.status]));
  }

  private toDto(row: Row, status: DiscrepancyDto['mailStatus']): DiscrepancyDto {
    return {
      id: row.id,
      number: row.number,
      store: {
        id: row.store.id,
        gescode: row.store.gescode,
        name: row.store.name,
        banner: row.store.banner,
      },
      date: isoDay(row.date),
      amountCents: row.amountCents,
      reason: row.reason,
      comment: row.comment,
      declarantName: row.declarantName,
      declarantRole: row.declarantRole,
      viaSharedAccount: row.viaSharedAccount,
      recipients: row.recipients,
      copies: row.copies,
      mailStatus: status,
      attachments: row.attachments,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(principal: Principal, query: DiscrepancyQuery, limitOverride?: number) {
    const { prisma } = this.services;
    const where = discrepancyWhere(principal, query);
    const take = limitOverride ?? query.pageSize;
    const [rows, total, sum] = await Promise.all([
      prisma.cashDiscrepancy.findMany({
        where,
        include: INCLUDE,
        orderBy: orderBy(query),
        skip: limitOverride ? 0 : (query.page - 1) * query.pageSize,
        take,
      }),
      prisma.cashDiscrepancy.count({ where }),
      prisma.cashDiscrepancy.aggregate({ where, _sum: { amountCents: true } }),
    ]);
    const statuses = await this.mailStatuses(rows);
    return {
      items: rows.map((row) => this.toDto(row, statuses.get(row.outboxId) ?? 'PENDING')),
      total,
      page: query.page,
      pageSize: take,
      totalCents: sum._sum.amountCents ?? 0,
    };
  }

  async load(principal: Principal, id: string): Promise<Row> {
    const row = await this.services.prisma.cashDiscrepancy.findFirst({
      where: { id, ...discrepancyScope(principal) },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Écart introuvable.');
    return row;
  }

  async detail(principal: Principal, id: string): Promise<DiscrepancyDto> {
    const row = await this.load(principal, id);
    const statuses = await this.mailStatuses([row]);
    return this.toDto(row, statuses.get(row.outboxId) ?? 'PENDING');
  }

  /** Fichier d'un écart (pièce ou récapitulatif), dans le périmètre ; la lecture est tracée. */
  async file(principal: Principal, id: string, fileId: string, request: FastifyRequest) {
    const row = await this.load(principal, id);
    const file =
      fileId === 'summary'
        ? {
            storageKey: (
              await this.services.prisma.cashDiscrepancy.findUniqueOrThrow({
                where: { id },
                select: { summaryKey: true },
              })
            ).summaryKey,
            fileName: `ecart-${row.number}.pdf`,
            contentType: 'application/pdf',
          }
        : await this.services.prisma.cashDiscrepancyAttachment.findFirst({
            where: { id: fileId, discrepancyId: id },
          });
    if (!file) throw new AppError('NOT_FOUND', 'Fichier introuvable.');
    const content = await this.services.adapters.storage.get(file.storageKey);
    await this.services.audit.recordSafely({
      action: 'finance.discrepancy.file',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'cash-discrepancy',
      resourceId: id,
      metadata: { file: fileId },
      request,
    });
    return { ...file, stream: content.stream };
  }

  /** Contrat de pré-remplissage d'une demande de sanction (le formulaire RH arrive en phase 5). */
  async sanctionPrefill(principal: Principal, id: string): Promise<SanctionPrefill> {
    const row = await this.load(principal, id);
    const sign = row.amountCents < 0 ? 'manque' : 'excédent';
    return {
      source: { type: 'CASH_DISCREPANCY', id: row.id, number: row.number },
      storeId: row.storeId,
      factsDate: isoDay(row.date),
      category: 'CASH_DISCREPANCY',
      summary: `Écart de caisse ${row.number} du ${isoDay(row.date).split('-').reverse().join('/')} (${sign}), motif : ${DISCREPANCY_REASON_LABELS[row.reason]}.`,
      amountCents: row.amountCents,
    };
  }

  /** Statistiques dans le périmètre (MR/DR/siège) : comptages et cumuls exacts en centimes. */
  async stats(principal: Principal, query: Partial<DiscrepancyQuery>): Promise<DiscrepancyStats> {
    const rows = await this.services.prisma.cashDiscrepancy.findMany({
      where: discrepancyWhere(principal, query),
      select: {
        date: true,
        amountCents: true,
        reason: true,
        store: {
          select: {
            id: true,
            gescode: true,
            name: true,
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
    const groups = {
      byStore: new Map<string, DiscrepancyStatRow>(),
      byManager: new Map<string, DiscrepancyStatRow>(),
      byDirector: new Map<string, DiscrepancyStatRow>(),
      byReason: new Map<string, DiscrepancyStatRow>(),
      byMonth: new Map<string, DiscrepancyStatRow>(),
    };
    const add = (
      map: Map<string, DiscrepancyStatRow>,
      key: string,
      label: string,
      cents: number,
    ) => {
      const entry = map.get(key) ?? {
        key,
        label,
        count: 0,
        totalCents: 0,
        positiveCents: 0,
        negativeCents: 0,
      };
      entry.count += 1;
      entry.totalCents += cents;
      if (cents > 0) entry.positiveCents += cents;
      else entry.negativeCents += cents;
      map.set(key, entry);
    };
    let totalCents = 0;
    let positiveCents = 0;
    let negativeCents = 0;
    for (const row of rows) {
      const cents = row.amountCents;
      totalCents += cents;
      if (cents > 0) positiveCents += cents;
      else negativeCents += cents;
      const manager = row.store.regionalManager;
      const director = manager?.manager;
      add(groups.byStore, row.store.id, `${row.store.gescode} – ${row.store.name}`, cents);
      add(
        groups.byManager,
        manager?.id ?? 'none',
        manager ? `${manager.firstName} ${manager.lastName}` : 'Sans MR',
        cents,
      );
      add(
        groups.byDirector,
        director?.id ?? 'none',
        director ? `${director.firstName} ${director.lastName}` : 'Sans DR',
        cents,
      );
      add(groups.byReason, row.reason, DISCREPANCY_REASON_LABELS[row.reason], cents);
      const month = isoDay(row.date).slice(0, 7);
      add(groups.byMonth, month, month, cents);
    }
    const byCount = (map: Map<string, DiscrepancyStatRow>) =>
      [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return {
      count: rows.length,
      totalCents,
      positiveCents,
      negativeCents,
      byStore: byCount(groups.byStore),
      byManager: byCount(groups.byManager),
      byDirector: byCount(groups.byDirector),
      byReason: byCount(groups.byReason),
      byMonth: [...groups.byMonth.values()].sort((a, b) => a.key.localeCompare(b.key)),
    };
  }
}
