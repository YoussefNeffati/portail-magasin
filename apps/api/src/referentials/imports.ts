import {
  IMPORT_KIND_LABELS,
  importKindSchema,
  importPreviewSchema,
  importResultSchema,
  XLSX_CONTENT_TYPE,
  type ImportKindKey,
  type ImportPreview,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { ImportKind, Prisma } from '../generated/prisma/client.js';
import { can, type Principal } from '../policy/policy.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import { sendExport } from '../documents/export-kit.js';
import type { AppServices } from '../services.js';
import {
  buildWorkbook,
  normalizeHeader,
  readWorkbook,
  UnreadableFileError,
  type RawRow,
} from './excel.js';
import { userImportSpec } from '../users/user-import-spec.js';
import {
  IMPORT_SPECS as REFERENTIAL_SPECS,
  type AnalyzedRow,
  type AnyImportSpec,
} from './import-specs.js';

/** Tous les imports : référentiels et comptes utilisateurs. */
const IMPORT_SPECS: Readonly<Record<ImportKindKey, AnyImportSpec>> = {
  ...REFERENTIAL_SPECS,
  users: userImportSpec,
};

/** Une prévisualisation reste valable une heure. */
const PREVIEW_TTL_MS = 3_600_000;
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const DB_KIND: Readonly<Record<ImportKindKey, ImportKind>> = {
  stores: 'STORES',
  people: 'PEOPLE',
  providers: 'PROVIDERS',
  equipment: 'EQUIPMENT',
  'safe-funds': 'SAFE_FUNDS',
  users: 'USERS',
};
const KIND_OF: Readonly<Record<ImportKind, ImportKindKey>> = {
  STORES: 'stores',
  PEOPLE: 'people',
  PROVIDERS: 'providers',
  EQUIPMENT: 'equipment',
  SAFE_FUNDS: 'safe-funds',
  USERS: 'users',
};

interface StoredBatch {
  fileErrors: string[];
  ignoredColumns: string[];
  raw: RawRow[];
  rows: {
    line: number;
    label: string;
    action: 'create' | 'update' | null;
    errors: { column: string | null; message: string }[];
  }[];
}

/** Tout ce que le droit d'importer exige : la permission propre au référentiel. */
function assertMayImport(principal: Principal, spec: AnyImportSpec): void {
  if (!can(principal, spec.permission)) throw new AppError('FORBIDDEN');
}

/**
 * Import Excel en deux temps (prompt 02) : l'analyse produit une prévisualisation enregistrée,
 * avec un rapport d'erreurs ligne par ligne ; rien n'est écrit dans les référentiels avant la
 * confirmation, refusée tant qu'il reste une erreur. La confirmation revalide tout contre la base
 * du moment, dans une seule transaction, et trace chaque création ou modification.
 */
export class ImportService {
  constructor(private readonly services: AppServices) {}

  async template(principal: Principal, kind: ImportKindKey): Promise<Buffer> {
    const spec = IMPORT_SPECS[kind];
    assertMayImport(principal, spec);
    return buildWorkbook(
      spec.sheetName,
      spec.columns,
      [spec.columns.map((column) => column.example)],
      spec.columns.map((column) => [column.header, column.required ? 'oui' : 'non', column.rule]),
    );
  }

  /** En-têtes reconnus (sans tenir compte des accents ni de la casse), colonnes manquantes ou ignorées. */
  private mapHeaders(spec: AnyImportSpec, headers: string[], raw: RawRow[]) {
    const byNormalized = new Map(
      spec.columns.map((column) => [normalizeHeader(column.header), column.header]),
    );
    const fileErrors: string[] = [];
    const ignoredColumns = headers.filter((header) => !byNormalized.has(normalizeHeader(header)));
    const present = new Set(headers.map(normalizeHeader));
    const missing = spec.columns.filter(
      (column) => column.required && !present.has(normalizeHeader(column.header)),
    );
    if (missing.length > 0) {
      fileErrors.push(
        `Colonne(s) obligatoire(s) absente(s) : ${missing.map((column) => column.header).join(', ')}.`,
      );
    }
    if (raw.length === 0) fileErrors.push('Le fichier ne contient aucune ligne de données.');
    const rows = raw.map((row) => ({
      line: row.line,
      cells: Object.fromEntries(
        Object.entries(row.cells)
          .map(([header, value]) => [byNormalized.get(normalizeHeader(header)), value] as const)
          .filter((entry): entry is readonly [string, string] => entry[0] !== undefined),
      ),
    }));
    return { fileErrors, ignoredColumns, rows };
  }

  private async analyze(
    spec: AnyImportSpec,
    raw: RawRow[],
    principal: Principal,
    db: Prisma.TransactionClient,
  ) {
    return (await spec.analyze(raw, { db, principal })) as AnalyzedRow<unknown>[];
  }

  async preview(
    principal: Principal,
    kind: ImportKindKey,
    fileName: string,
    buffer: Buffer,
    request: FastifyRequest,
  ): Promise<ImportPreview> {
    const { prisma, audit } = this.services;
    const spec = IMPORT_SPECS[kind];
    assertMayImport(principal, spec);
    let sheet;
    try {
      sheet = await readWorkbook(buffer);
    } catch (error) {
      if (error instanceof UnreadableFileError)
        throw new AppError('VALIDATION_ERROR', error.message);
      throw error;
    }
    const {
      fileErrors,
      ignoredColumns,
      rows: raw,
    } = this.mapHeaders(spec, sheet.headers, sheet.rows);
    const analyzed = fileErrors.length > 0 ? [] : await this.analyze(spec, raw, principal, prisma);
    const stored: StoredBatch = {
      fileErrors,
      ignoredColumns,
      raw,
      rows: analyzed.map(({ line, label, action, errors }) => ({ line, label, action, errors })),
    };
    const errorCount = fileErrors.length + analyzed.filter((row) => row.errors.length > 0).length;
    const batch = await prisma.importBatch.create({
      data: {
        kind: DB_KIND[kind],
        fileName: fileName.slice(0, 200),
        createdById: principal.userId,
        expiresAt: new Date(Date.now() + PREVIEW_TTL_MS),
        rows: stored as unknown as Prisma.InputJsonValue,
        errorCount,
      },
    });
    await audit.record({
      action: 'import.preview',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'import',
      resourceId: batch.id,
      metadata: { kind, fileName: batch.fileName, rows: raw.length, errorCount },
      request,
    });
    return this.toPreview(batch.id, kind, batch.fileName, 'PREVIEWED', stored, errorCount);
  }

  private toPreview(
    id: string,
    kind: ImportKindKey,
    fileName: string,
    status: 'PREVIEWED' | 'APPLIED',
    stored: StoredBatch,
    errorCount: number,
  ): ImportPreview {
    return {
      id,
      kind,
      fileName,
      status,
      fileErrors: [
        ...stored.fileErrors,
        ...(stored.ignoredColumns.length > 0
          ? [`Colonne(s) ignorée(s) : ${stored.ignoredColumns.join(', ')}.`]
          : []),
      ],
      total: stored.raw.length,
      errorCount,
      rows: stored.rows,
    };
  }

  /** Prévisualisation de l'utilisateur qui l'a créée (sinon 404), encore valable. */
  private async load(principal: Principal, id: string) {
    const batch = await this.services.prisma.importBatch.findFirst({
      where: { id, createdById: principal.userId },
    });
    if (!batch) throw new AppError('NOT_FOUND', 'Import introuvable.');
    return { batch, stored: batch.rows as unknown as StoredBatch, kind: KIND_OF[batch.kind] };
  }

  async get(principal: Principal, id: string): Promise<ImportPreview> {
    const { batch, stored, kind } = await this.load(principal, id);
    return this.toPreview(batch.id, kind, batch.fileName, batch.status, stored, batch.errorCount);
  }

  async confirm(principal: Principal, id: string, request: FastifyRequest) {
    const { prisma, audit } = this.services;
    const { batch, stored, kind } = await this.load(principal, id);
    const spec = IMPORT_SPECS[kind];
    assertMayImport(principal, spec);
    if (batch.status === 'APPLIED')
      throw new AppError('CONFLICT', 'Cet import a déjà été appliqué.');
    if (batch.expiresAt < new Date())
      throw new AppError(
        'CONFLICT',
        'Cette prévisualisation a expiré : déposez de nouveau le fichier.',
      );
    if (batch.errorCount > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Le fichier contient des erreurs : corrigez-les puis déposez-le de nouveau. Rien n’a été importé.',
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        // Revalidation contre la base du moment : elle a pu changer depuis la prévisualisation.
        const analyzed = await this.analyze(spec, stored.raw, principal, tx);
        const invalid = analyzed.filter((row) => row.errors.length > 0);
        if (invalid.length > 0) {
          throw new AppError(
            'CONFLICT',
            'Les référentiels ont changé depuis la prévisualisation : déposez de nouveau le fichier.',
            invalid.slice(0, 20).flatMap((row) =>
              row.errors.map((error) => ({
                path: `ligne ${String(row.line)}`,
                message: error.message,
              })),
            ),
          );
        }
        const applied = await (
          spec.apply as (
            rows: readonly AnalyzedRow<unknown>[],
            context: { db: Prisma.TransactionClient; principal: Principal },
          ) => ReturnType<AnyImportSpec['apply']>
        )(analyzed, { db: tx, principal });
        for (const [list, action] of [
          [applied.created, 'create'],
          [applied.updated, 'update'],
        ] as const) {
          for (const change of list) {
            await audit.record(
              {
                action: `${change.type}.${action}`,
                outcome: 'SUCCESS',
                actor: actorOf(principal),
                resourceType: change.type,
                resourceId: change.id,
                after: change.after,
                metadata: { importId: id },
                request,
              },
              tx,
            );
          }
        }
        await tx.importBatch.update({
          where: { id },
          data: { status: 'APPLIED', appliedAt: new Date() },
        });
        await audit.record(
          {
            action: 'import.apply',
            outcome: 'SUCCESS',
            actor: actorOf(principal),
            resourceType: 'import',
            resourceId: id,
            metadata: { kind, created: applied.created.length, updated: applied.updated.length },
            request,
          },
          tx,
        );
        return { created: applied.created, updated: applied.updated.length };
      },
      { timeout: 60_000 },
    );
    // Suites hors transaction (mails) : un échec est signalé, l'import reste acquis.
    const notices = spec.afterCommit
      ? await spec.afterCommit(result.created, { services: this.services, principal, request })
      : [];
    return {
      created: result.created.length,
      updated: result.updated,
      ...(notices.length > 0 ? { notices } : {}),
    };
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const kindParams = z.object({ kind: importKindSchema });
const idParams = z.object({ id: z.uuid() });
const ANY_IMPORT = [
  'admin',
  'org.edit',
  'presta.edit',
  'inv.edit',
  'finance.safefund.edit',
  'users.manage',
] as const;

export const importRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const imports = new ImportService(services);

  // Fichier envoyé tel quel (corps binaire), limité en taille ; le type réel est vérifié à la lecture.
  app.addContentTypeParser(
    XLSX_CONTENT_TYPE,
    { parseAs: 'buffer', bodyLimit: MAX_UPLOAD_BYTES },
    (_request, body, next) => {
      next(null, body);
    },
  );

  app.get(
    '/imports/templates/:kind',
    { config: { access: { permission: ANY_IMPORT } }, schema: { params: kindParams } },
    async (request, reply) => {
      const { kind } = request.params;
      const file = await imports.template(requirePrincipal(request), kind);
      return sendExport(reply, { base: `modele-import-${kind}`, extension: 'xlsx', body: file });
    },
  );

  app.post(
    '/imports/:kind/preview',
    {
      config: { access: { permission: ANY_IMPORT } },
      bodyLimit: MAX_UPLOAD_BYTES,
      schema: { params: kindParams, response: { 201: importPreviewSchema } },
    },
    async (request, reply) => {
      if (request.headers['content-type'] !== XLSX_CONTENT_TYPE || !Buffer.isBuffer(request.body)) {
        throw new AppError('VALIDATION_ERROR', 'Déposez un classeur Excel (.xlsx).');
      }
      const rawName = request.headers['x-file-name'];
      const fileName =
        typeof rawName === 'string'
          ? safeDecode(rawName)
          : `${IMPORT_KIND_LABELS[request.params.kind]}.xlsx`;
      const preview = await imports.preview(
        requirePrincipal(request),
        request.params.kind,
        fileName,
        request.body,
        request,
      );
      return reply.status(201).send(preview);
    },
  );

  app.get(
    '/imports/:id',
    {
      config: { access: { permission: ANY_IMPORT } },
      schema: { params: idParams, response: { 200: importPreviewSchema } },
    },
    async (request) => imports.get(requirePrincipal(request), request.params.id),
  );

  app.post(
    '/imports/:id/confirm',
    {
      config: { access: { permission: ANY_IMPORT } },
      schema: { params: idParams, response: { 200: importResultSchema } },
    },
    async (request) => imports.confirm(requirePrincipal(request), request.params.id, request),
  );

  done();
};
