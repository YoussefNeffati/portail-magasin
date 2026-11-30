import {
  actionPlanInputSchema,
  actionPlanSchema,
  actionPlanUpdateSchema,
  auditModelInputSchema,
  auditModelSchema,
  discrepancyCreateSchema,
  discrepancyListQuerySchema,
  discrepancyListResponseSchema,
  discrepancyReceiptSchema,
  discrepancySchema,
  discrepancyStatsSchema,
  financeAuditCreateSchema,
  financeAuditDetailSchema,
  financeAuditDraftSchema,
  financeAuditListQuerySchema,
  financeAuditListResponseSchema,
  financeAuditStatsSchema,
  financeSettingsSchema,
  safeFundDetailSchema,
  safeFundListQuerySchema,
  safeFundMovementInputSchema,
  safeFundReferenceInputSchema,
  safeFundSummarySchema,
  sanctionPrefillSchema,
} from '@portail/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { Principal } from '../policy/policy.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { financeMailboxKey, financeRecipientsKey } from '../settings/settings-service.js';
import type { FinanceAuditService } from './audits.js';
import { DiscrepancyService } from './discrepancies.js';
import {
  buildAuditsWorkbook,
  buildDiscrepanciesWorkbook,
  buildSafeFundsWorkbook,
} from './export.js';
import { buildAuditReportPdf, buildAuditStatsPdf, buildDiscrepancyStatsPdf } from './pdf.js';
import { SafeFundService } from './safe-fund.js';

const idParams = z.object({ id: z.uuid() });
const noContent = { 204: z.null() };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Deux pièces de 3 Mo encodées en base64, plus le reste du formulaire. */
const DISCREPANCY_BODY_LIMIT = 9 * 1024 * 1024;
const AUDIT_READ = [
  'finance.audit.view',
  'finance.audit.create',
  'finance.audit.model.edit',
] as const;
const GROUP_LABELS = { banner: 'enseigne', manager: 'MR', director: 'DR', month: 'mois' } as const;
const auditStatsQuery = financeAuditListQuerySchema.extend({
  groupBy: z.enum(['banner', 'manager', 'director', 'month']).default('banner'),
});

function periodLabel(query: { from?: string | undefined; to?: string | undefined }): string {
  const format = (value: string) => value.split('-').reverse().join('/');
  return (
    [query.from ? `du ${format(query.from)}` : '', query.to ? `au ${format(query.to)}` : '']
      .filter(Boolean)
      .join(' ') || 'toutes périodes'
  );
}

function sendFile(reply: FastifyReply, type: string, name: string, body: Buffer, inline = false) {
  return reply
    .header('content-type', type)
    .header(
      'content-disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(name)}"`,
    )
    .header('cache-control', 'private, no-store')
    .header('x-content-type-options', 'nosniff')
    .send(body);
}

/** Flux financier (prompt 04) : écarts de caisse, fonds de coffre, audits de magasin. */
export function financeRoutes(module: {
  audits: FinanceAuditService;
}): FastifyPluginCallbackZod<{ services: AppServices }> {
  return (app, { services }, done) => {
    const discrepancies = new DiscrepancyService(services);
    const safeFunds = new SafeFundService(services);
    const { audits } = module;

    const recordExport = (
      principal: Principal,
      request: FastifyRequest,
      resourceType: string,
      metadata: Record<string, unknown>,
    ) =>
      services.audit.record({
        action: 'export',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        resourceType,
        metadata,
        request,
      });

    // ─── Écarts de caisse ─────────────────────────────────────────────────────────────────────

    app.post(
      '/cash-discrepancies',
      {
        config: { access: { permission: 'finance.discrepancy.create' } },
        bodyLimit: DISCREPANCY_BODY_LIMIT,
        schema: { body: discrepancyCreateSchema, response: { 201: discrepancyReceiptSchema } },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await discrepancies.create(requirePrincipal(request), request.body, request)),
    );

    app.get(
      '/cash-discrepancies',
      {
        config: { access: { permission: 'finance.discrepancy.view' } },
        schema: {
          querystring: discrepancyListQuerySchema,
          response: { 200: discrepancyListResponseSchema },
        },
      },
      async (request) => discrepancies.list(requirePrincipal(request), request.query),
    );

    app.get(
      '/cash-discrepancies/:id',
      {
        config: { access: { permission: 'finance.discrepancy.view' } },
        schema: { params: idParams, response: { 200: discrepancySchema } },
      },
      async (request) => discrepancies.detail(requirePrincipal(request), request.params.id),
    );

    app.get(
      '/cash-discrepancies/:id/files/:fileId',
      {
        config: { access: { permission: 'finance.discrepancy.view' } },
        schema: {
          params: z.object({ id: z.uuid(), fileId: z.union([z.uuid(), z.literal('summary')]) }),
        },
      },
      async (request, reply) => {
        const file = await discrepancies.file(
          requirePrincipal(request),
          request.params.id,
          request.params.fileId,
          request,
        );
        return reply
          .header('content-type', file.contentType)
          .header('content-disposition', `inline; filename="${encodeURIComponent(file.fileName)}"`)
          .header('cache-control', 'private, no-store')
          .header('x-content-type-options', 'nosniff')
          .send(file.stream);
      },
    );

    app.get(
      '/cash-discrepancies/:id/sanction-prefill',
      {
        config: { access: { permission: 'finance.discrepancy.view' } },
        schema: { params: idParams, response: { 200: sanctionPrefillSchema } },
      },
      async (request) =>
        discrepancies.sanctionPrefill(requirePrincipal(request), request.params.id),
    );

    app.get(
      '/cash-discrepancies-stats',
      {
        config: { access: { permission: 'finance.discrepancy.view' } },
        schema: {
          querystring: discrepancyListQuerySchema,
          response: { 200: discrepancyStatsSchema },
        },
      },
      async (request) => discrepancies.stats(requirePrincipal(request), request.query),
    );

    app.get(
      '/exports/cash-discrepancies.xlsx',
      {
        config: { access: { permission: 'finance.discrepancy.view' } },
        schema: { querystring: discrepancyListQuerySchema },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const [list, stats] = await Promise.all([
          discrepancies.list(principal, request.query, 5000),
          discrepancies.stats(principal, request.query),
        ]);
        const file = await buildDiscrepanciesWorkbook(list.items, stats);
        await recordExport(principal, request, 'cash-discrepancies', {
          rows: list.items.length,
          query: request.query,
        });
        return sendFile(
          reply,
          XLSX,
          `ecarts-de-caisse-${new Date().toISOString().slice(0, 10)}.xlsx`,
          file,
        );
      },
    );

    app.get(
      '/exports/cash-discrepancies-stats.pdf',
      {
        config: { access: { permission: 'finance.discrepancy.view' } },
        schema: { querystring: discrepancyListQuerySchema },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const stats = await discrepancies.stats(principal, request.query);
        const pdf = await buildDiscrepancyStatsPdf(
          stats,
          `vos magasins, ${periodLabel(request.query)}`,
        );
        await recordExport(principal, request, 'cash-discrepancies-stats', {
          query: request.query,
        });
        return sendFile(reply, 'application/pdf', 'ecarts-de-caisse-statistiques.pdf', pdf);
      },
    );

    // ─── Fonds de coffre ──────────────────────────────────────────────────────────────────────

    app.get(
      '/safe-funds',
      {
        config: { access: { permission: 'finance.safefund.view' } },
        schema: {
          querystring: safeFundListQuerySchema,
          response: { 200: z.object({ items: z.array(safeFundSummarySchema) }) },
        },
      },
      async (request) => ({
        items: await safeFunds.list(requirePrincipal(request), request.query),
      }),
    );

    app.get(
      '/safe-funds/:id',
      {
        config: { access: { permission: 'finance.safefund.view' } },
        schema: { params: idParams, response: { 200: safeFundDetailSchema } },
      },
      async (request) => safeFunds.detail(requirePrincipal(request), request.params.id),
    );

    app.put(
      '/safe-funds',
      {
        config: { access: { permission: 'finance.safefund.edit' } },
        schema: {
          body: safeFundReferenceInputSchema,
          response: { 200: z.object({ id: z.uuid() }) },
        },
      },
      async (request) => {
        const row = await safeFunds.setReference(requirePrincipal(request), request.body, request);
        return { id: row.id };
      },
    );

    app.post(
      '/safe-funds/:id/movements',
      {
        config: { access: { permission: 'finance.safefund.edit' } },
        schema: {
          params: idParams,
          body: safeFundMovementInputSchema,
          response: { 201: z.object({ id: z.uuid() }) },
        },
      },
      async (request, reply) => {
        const movement = await safeFunds.addMovement(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(201).send({ id: movement.id });
      },
    );

    app.post(
      '/safe-funds/archive',
      {
        config: { access: { permission: 'finance.safefund.edit' } },
        schema: {
          body: z.object({ year: z.number().int().min(2000).max(2100) }),
          response: { 200: z.object({ archived: z.number().int() }) },
        },
      },
      async (request) =>
        safeFunds.archiveYear(requirePrincipal(request), request.body.year, request),
    );

    app.get(
      '/exports/safe-funds.xlsx',
      {
        config: { access: { permission: 'finance.safefund.view' } },
        schema: { querystring: safeFundListQuerySchema },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const items = await safeFunds.list(principal, request.query);
        const file = await buildSafeFundsWorkbook(items);
        await recordExport(principal, request, 'safe-funds', {
          rows: items.length,
          query: request.query,
        });
        return sendFile(
          reply,
          XLSX,
          `fonds-de-coffre-${new Date().toISOString().slice(0, 10)}.xlsx`,
          file,
        );
      },
    );

    // ─── Modèles d'audit ──────────────────────────────────────────────────────────────────────

    app.get(
      '/finance-audit-models',
      {
        config: { access: { permission: [...AUDIT_READ] } },
        schema: { response: { 200: z.object({ items: z.array(auditModelSchema) }) } },
      },
      async () => ({ items: await audits.models() }),
    );

    app.post(
      '/finance-audit-models',
      {
        config: { access: { permission: 'finance.audit.model.edit' } },
        schema: { body: auditModelInputSchema, response: { 201: auditModelSchema } },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await audits.publishModel(requirePrincipal(request), request.body, request)),
    );

    // ─── Audits ───────────────────────────────────────────────────────────────────────────────

    app.get(
      '/finance-audits',
      {
        config: { access: { permission: 'finance.audit.view' } },
        schema: {
          querystring: financeAuditListQuerySchema,
          response: { 200: financeAuditListResponseSchema },
        },
      },
      async (request) => audits.list(requirePrincipal(request), request.query),
    );

    app.post(
      '/finance-audits',
      {
        config: { access: { permission: 'finance.audit.create' } },
        schema: {
          body: financeAuditCreateSchema,
          response: { 201: z.object({ id: z.uuid(), number: z.string() }) },
        },
      },
      async (request, reply) => {
        const row = await audits.create(requirePrincipal(request), request.body, request);
        return reply.status(201).send({ id: row.id, number: row.number });
      },
    );

    app.get(
      '/finance-audits/:id',
      {
        config: { access: { permission: 'finance.audit.view' } },
        schema: { params: idParams, response: { 200: financeAuditDetailSchema } },
      },
      async (request) => audits.detail(requirePrincipal(request), request.params.id),
    );

    app.put(
      '/finance-audits/:id/draft',
      {
        config: { access: { permission: 'finance.audit.create' } },
        schema: {
          params: idParams,
          body: financeAuditDraftSchema,
          response: { 200: z.object({ savedAt: z.string() }) },
        },
      },
      async (request) =>
        audits.saveDraft(requirePrincipal(request), request.params.id, request.body),
    );

    app.post(
      '/finance-audits/:id/validate',
      {
        config: { access: { permission: 'finance.audit.create' } },
        schema: { params: idParams, response: { 200: financeAuditDetailSchema } },
      },
      async (request) => audits.validate(requirePrincipal(request), request.params.id, request),
    );

    app.post(
      '/finance-audits/:id/action-plans',
      {
        config: { access: { permission: 'finance.audit.create' } },
        schema: {
          params: idParams,
          body: actionPlanInputSchema,
          response: { 201: actionPlanSchema },
        },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(
            await audits.addPlan(
              requirePrincipal(request),
              request.params.id,
              request.body,
              request,
            ),
          ),
    );

    app.patch(
      '/finance-audits/:id/action-plans/:planId',
      {
        config: { access: { permission: 'finance.audit.create' } },
        schema: {
          params: z.object({ id: z.uuid(), planId: z.uuid() }),
          body: actionPlanUpdateSchema,
          response: { 200: actionPlanSchema },
        },
      },
      async (request) =>
        audits.updatePlan(
          requirePrincipal(request),
          request.params.id,
          request.params.planId,
          request.body,
          request,
        ),
    );

    app.get(
      '/finance-audits/:id/report.pdf',
      {
        config: { access: { permission: 'finance.audit.view' } },
        schema: { params: idParams },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const detail = await audits.detail(principal, request.params.id);
        const pdf = await buildAuditReportPdf({
          ...detail,
          criticalItems: detail.criticalItems,
          actionPlans: detail.actionPlans,
        });
        await recordExport(principal, request, 'finance-audit', { id: detail.id });
        return sendFile(reply, 'application/pdf', `audit-${detail.number}.pdf`, pdf, true);
      },
    );

    app.get(
      '/finance-audits-stats',
      {
        config: { access: { permission: 'stats' } },
        schema: { querystring: auditStatsQuery, response: { 200: financeAuditStatsSchema } },
      },
      async (request) => {
        const principal = requirePrincipal(request);
        return audits.stats(principal, request.query, request.query.groupBy);
      },
    );

    app.get(
      '/exports/finance-audits.xlsx',
      {
        config: { access: { permission: 'stats' } },
        schema: { querystring: auditStatsQuery },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const [list, stats] = await Promise.all([
          audits.list(principal, { ...request.query, page: 1, pageSize: 5000 }),
          audits.stats(principal, request.query, request.query.groupBy),
        ]);
        const file = await buildAuditsWorkbook(
          list.items,
          stats,
          GROUP_LABELS[request.query.groupBy],
        );
        await recordExport(principal, request, 'finance-audits', {
          rows: list.items.length,
          query: request.query,
        });
        return sendFile(reply, XLSX, `audits-${new Date().toISOString().slice(0, 10)}.xlsx`, file);
      },
    );

    app.get(
      '/exports/finance-audits-stats.pdf',
      {
        config: { access: { permission: 'stats' } },
        schema: { querystring: auditStatsQuery },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const stats = await audits.stats(principal, request.query, request.query.groupBy);
        const pdf = await buildAuditStatsPdf(
          stats,
          `vos magasins, ${periodLabel(request.query)}`,
          GROUP_LABELS[request.query.groupBy],
        );
        await recordExport(principal, request, 'finance-audits-stats', { query: request.query });
        return sendFile(reply, 'application/pdf', 'audits-statistiques.pdf', pdf);
      },
    );

    // ─── Paramètres ───────────────────────────────────────────────────────────────────────────

    app.get(
      '/admin/settings/finance',
      {
        config: { access: { permission: 'admin' } },
        schema: { response: { 200: financeSettingsSchema } },
      },
      async (request) => {
        const principal = requirePrincipal(request);
        const entities = await Promise.all(
          principal.legalEntityIds.map(async (legalEntityId) => {
            const [routing, sender] = await Promise.all([
              services.settings.discrepancyRouting(legalEntityId),
              services.settings.getJson(financeMailboxKey(legalEntityId)),
            ]);
            return {
              legalEntityId,
              recipients: routing.recipients,
              sender: typeof sender === 'string' && sender ? sender : null,
              copy: routing.copyRegionalManagers,
            };
          }),
        );
        return {
          discrepancy: {
            entities: entities.map(({ copy: _copy, ...entity }) => entity),
            copyRegionalManagers: entities[0]?.copy ?? true,
          },
          audit: await services.settings.auditSettings(),
        };
      },
    );

    app.put(
      '/admin/settings/finance',
      {
        config: { access: { permission: 'admin' } },
        schema: { body: financeSettingsSchema, response: noContent },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const { discrepancy, audit } = request.body;
        for (const entity of discrepancy.entities) {
          if (!principal.legalEntityIds.includes(entity.legalEntityId))
            throw new AppError('FORBIDDEN', 'Entité hors de votre périmètre.');
        }
        const before = await services.settings.auditSettings();
        await services.prisma.$transaction(async (tx) => {
          for (const entity of discrepancy.entities) {
            await services.settings.setJson(
              financeRecipientsKey(entity.legalEntityId),
              [...new Set(entity.recipients.map((email) => email.toLowerCase()))],
              principal.userId,
              tx,
            );
            await services.settings.setJson(
              financeMailboxKey(entity.legalEntityId),
              entity.sender?.toLowerCase() ?? '',
              principal.userId,
              tx,
            );
          }
          await services.settings.setJson(
            'finance.discrepancy.copyRegionalManagers',
            discrepancy.copyRegionalManagers,
            principal.userId,
            tx,
          );
          await services.settings.setJson(
            'finance.audit.thresholds',
            audit.thresholds,
            principal.userId,
            tx,
          );
          await services.settings.setJson(
            'finance.audit.storeSeesActionPlans',
            audit.storeSeesActionPlans,
            principal.userId,
            tx,
          );
          await services.audit.record(
            {
              action: 'settings.finance',
              outcome: 'SUCCESS',
              actor: actorOf(principal),
              resourceType: 'setting',
              before: { audit: before },
              after: request.body,
              request,
            },
            tx,
          );
        });
        return reply.status(204).send(null);
      },
    );

    done();
  };
}
