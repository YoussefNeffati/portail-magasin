import type { documentMetaSchema } from '@portail/shared';
import { type DocumentDto, type DocumentType } from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { generateStorageKey } from '../adapters/index.js';
import { AppError } from '../errors.js';
import { dayDate, isoDay } from '../finance/numbers.js';
import type { Prisma } from '../generated/prisma/client.js';
import { displayName, LINK_TTL_SECONDS, sha256Hex, sniffType } from '../interventions/files.js';
import { canEditContent, DOCUMENT_SPACE } from '../policy/contents.js';
import { can, storeScope, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { bannerFilter, visibleBanners } from './contents.js';

export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;

const INCLUDE = {
  store: { select: { id: true, gescode: true, name: true, legalEntityId: true } },
} as const;
type Row = Prisma.DocumentGetPayload<{ include: typeof INCLUDE }>;

/**
 * Documents (prompt 07, tâche 3) : référentiels communs (filtrés par enseigne) ou propres à un
 * magasin (DUERP, au périmètre). Téléchargement **uniquement** par lien temporaire signé lié à
 * l'utilisateur : aucune URL publique permanente.
 */
export class DocumentService {
  constructor(private readonly services: AppServices) {}

  /** Documents visibles : partagés (selon l'enseigne) ou du magasin, au périmètre. */
  async scope(principal: Principal): Promise<Prisma.DocumentWhereInput> {
    const banners = await visibleBanners(this.services, principal);
    return {
      OR: [{ storeId: null, ...bannerFilter(banners) }, { store: storeScope(principal) }],
    };
  }

  private toDto(row: Row): DocumentDto {
    return {
      id: row.id,
      type: row.type as DocumentType,
      title: row.title,
      banner: row.banner,
      store: row.store
        ? { id: row.store.id, gescode: row.store.gescode, name: row.store.name }
        : null,
      version: row.version,
      documentDate: isoDay(row.documentDate),
      fileName: row.fileName,
      size: row.size,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async list(
    principal: Principal,
    filters: { type?: DocumentType | undefined; storeId?: string | undefined },
  ) {
    const rows = await this.services.prisma.document.findMany({
      where: {
        AND: [
          await this.scope(principal),
          ...(filters.type ? [{ type: filters.type }] : []),
          ...(filters.storeId ? [{ storeId: filters.storeId }] : []),
        ],
      },
      include: INCLUDE,
      orderBy: [{ type: 'asc' }, { title: 'asc' }, { version: 'desc' }],
      take: 500,
    });
    // Seule la dernière version de chaque document (titre, magasin, type) est proposée.
    const seen = new Set<string>();
    const latest = rows.filter((row) => {
      const key = `${row.type}|${row.storeId ?? ''}|${row.banner ?? ''}|${row.title}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return { items: latest.map((row) => this.toDto(row)) };
  }

  /** DUERP le plus récent d'un magasin : lien direct côté magasin, sélecteur côté siège. */
  async duerp(principal: Principal, storeId: string | undefined) {
    const id =
      principal.kind === 'STORE_ACCOUNT' && principal.storeIds !== 'ALL'
        ? principal.storeIds[0]
        : storeId;
    if (!id) throw new AppError('VALIDATION_ERROR', 'Choisissez le magasin.');
    const row = await this.services.prisma.document.findFirst({
      where: { type: 'DUERP', storeId: id, store: storeScope(principal) },
      include: INCLUDE,
      orderBy: [{ documentDate: 'desc' }, { version: 'desc' }],
    });
    return { document: row ? this.toDto(row) : null };
  }

  async upload(
    principal: Principal,
    meta: z.output<typeof documentMetaSchema>,
    input: { fileName: string | undefined; content: Buffer | null },
    request: FastifyRequest,
  ) {
    const { prisma, adapters, audit } = this.services;
    if (!canEditContent(principal, DOCUMENT_SPACE[meta.type])) throw new AppError('FORBIDDEN');
    if (meta.type === 'DUERP' && !meta.storeId)
      throw new AppError('VALIDATION_ERROR', 'Un DUERP est propre à un magasin.', [
        { path: 'storeId', message: 'Choisissez le magasin.' },
      ]);
    if (meta.storeId) {
      const store = await prisma.store.findUnique({ where: { id: meta.storeId } });
      if (
        !store ||
        !can(principal, 'content.edit', { storeId: store.id, legalEntityId: store.legalEntityId })
      )
        throw new AppError('FORBIDDEN');
    }
    const content = input.content;
    if (!content || content.length === 0)
      throw new AppError('VALIDATION_ERROR', 'Envoyez un fichier PDF ou une image.');
    if (content.length > MAX_DOCUMENT_BYTES)
      throw new AppError('PAYLOAD_TOO_LARGE', 'Fichier trop volumineux (20 Mo au maximum).');
    const type = sniffType(content);
    if (!type)
      throw new AppError(
        'VALIDATION_ERROR',
        'Type de fichier refusé : PDF, JPEG ou PNG uniquement.',
      );
    if ((await adapters.scanner.scan(content)) !== 'CLEAN')
      throw new AppError('VALIDATION_ERROR', 'Fichier refusé par l’analyse antivirus.');
    const storageKey = generateStorageKey('documents');
    await adapters.storage.put(storageKey, content, type);
    const row = await prisma.$transaction(async (tx) => {
      const previous = await tx.document.findFirst({
        where: { type: meta.type, storeId: meta.storeId, banner: meta.banner, title: meta.title },
        orderBy: { version: 'desc' },
      });
      const created = await tx.document.create({
        data: {
          type: meta.type,
          title: meta.title,
          banner: meta.banner,
          storeId: meta.storeId,
          version: (previous?.version ?? 0) + 1,
          documentDate: dayDate(meta.documentDate),
          storageKey,
          fileName: displayName(input.fileName, type),
          contentType: type,
          size: content.length,
          sha256: sha256Hex(content),
          uploadedById: principal.userId,
        },
        include: INCLUDE,
      });
      await audit.record(
        {
          action: 'document.upload',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'document',
          resourceId: created.id,
          after: { ...meta, version: created.version },
          request,
        },
        tx,
      );
      return created;
    });
    return this.toDto(row);
  }

  private async load(principal: Principal, id: string): Promise<Row> {
    const row = await this.services.prisma.document.findFirst({
      where: { AND: [{ id }, await this.scope(principal)] },
      include: INCLUDE,
    });
    if (!row) throw new AppError('NOT_FOUND', 'Document introuvable.');
    return row;
  }

  /** Lien temporaire signé, lié à l'utilisateur (5 minutes). */
  async link(principal: Principal, id: string) {
    await this.load(principal, id);
    const expires = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS;
    const signature = this.services.secrets.signLink(
      `document:${id}:${principal.userId}:${String(expires)}`,
    );
    return {
      url: `/documents/${id}/download?exp=${String(expires)}&sig=${signature}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  async download(
    principal: Principal,
    id: string,
    expires: number,
    signature: string,
    request: FastifyRequest,
  ) {
    if (
      expires < Math.floor(Date.now() / 1000) ||
      !this.services.secrets.verifyLink(
        `document:${id}:${principal.userId}:${String(expires)}`,
        signature,
      )
    )
      throw new AppError('FORBIDDEN', 'Ce lien a expiré. Rouvrez le document depuis le portail.');
    const row = await this.load(principal, id);
    const file = await this.services.adapters.storage.get(row.storageKey);
    await this.services.audit.recordSafely({
      action: 'document.download',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'document',
      resourceId: id,
      request,
    });
    return { row, stream: file.stream };
  }
}
