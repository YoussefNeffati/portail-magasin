import {
  attachmentSchema,
  commentCreateSchema,
  interventionCreateSchema,
  interventionDetailSchema,
  interventionListQuerySchema,
  interventionListResponseSchema,
  interventionSettingsSchema,
  interventionStatsSchema,
  interventionSummarySchema,
  interventionTrackSchema,
  invoiceCreateSchema,
  mailboxSettingsSchema,
  notificationSchema,
  paymentValidationSchema,
  qualificationSchema,
  quoteCreateSchema,
  quoteDecisionSchema,
  reassignSchema,
  reminderCreateSchema,
  statusChangeSchema,
  treatmentUpdateSchema,
  workOrderSendSchema,
  INTERVENTION_SERVICES,
} from '@portail/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { mailboxKey } from '../settings/settings-service.js';
import { AttachmentService } from './attachments.js';
import { buildInterventionsWorkbook } from './export.js';
import type { InterventionService } from './intervention-service.js';
import { MAX_ATTACHMENT_BYTES } from './files.js';
import { buildStatsPdf } from './pdf.js';
import { InterventionQueries } from './queries.js';
import type { WorkOrderService } from './work-orders.js';

const READ = ['di.view', 'di.own', 'track'] as const;
const idParams = z.object({ id: z.uuid() });
const noContent = { 204: z.null() };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface InterventionModule {
  interventions: InterventionService;
  workOrders: WorkOrderService;
}

/** Demandes d'intervention (prompt 03). */
export function interventionRoutes(
  module: InterventionModule,
): FastifyPluginCallbackZod<{ services: AppServices }> {
  return (app, { services }, done) => {
    const { interventions, workOrders } = module;
    const attachments = new AttachmentService(services, interventions);
    const queries = new InterventionQueries(services);

    // Pièces jointes : corps binaire (photo ou PDF), type vérifié sur le contenu.
    for (const type of ['image/jpeg', 'image/png', 'application/pdf', 'application/octet-stream']) {
      app.addContentTypeParser(
        type,
        { parseAs: 'buffer', bodyLimit: MAX_ATTACHMENT_BYTES },
        (_request, body, next) => {
          next(null, body);
        },
      );
    }

    app.get(
      '/interventions',
      {
        config: { access: { permission: READ } },
        schema: {
          querystring: interventionListQuerySchema,
          response: { 200: interventionListResponseSchema },
        },
      },
      async (request) => {
        const { rows: _rows, ...result } = await queries.list(
          requirePrincipal(request),
          request.query,
        );
        return result;
      },
    );

    app.post(
      '/interventions',
      {
        config: { access: { permission: 'di.create' } },
        schema: { body: interventionCreateSchema, response: { 201: interventionSummarySchema } },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await interventions.create(requirePrincipal(request), request.body, request)),
    );

    app.get(
      '/interventions/:id',
      {
        config: { access: { permission: READ } },
        schema: {
          params: idParams,
          response: {
            200: z.union([
              interventionDetailSchema,
              interventionTrackSchema.extend({ trackOnly: z.literal(true) }),
            ]),
          },
        },
      },
      async (request) =>
        interventions.detail(requirePrincipal(request), request.params.id, request),
    );

    app.post(
      '/interventions/:id/qualification',
      {
        config: { access: { permission: 'di.qualify' } },
        schema: { params: idParams, body: qualificationSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.qualify(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/comments',
      {
        config: { access: { permission: 'di.comment' } },
        schema: { params: idParams, body: commentCreateSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.comment(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.patch(
      '/interventions/:id/treatment',
      {
        config: { access: { permission: 'di.edit' } },
        schema: { params: idParams, body: treatmentUpdateSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.updateTreatment(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/status',
      {
        config: { access: { permission: 'di.edit' } },
        schema: { params: idParams, body: statusChangeSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.changeStatus(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/reassign',
      {
        config: { access: { permission: 'di.reassign' } },
        schema: { params: idParams, body: reassignSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.reassign(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/quotes',
      {
        config: { access: { permission: 'di.edit' } },
        schema: { params: idParams, body: quoteCreateSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.addQuote(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/quotes/:quoteId/decision',
      {
        config: { access: { permission: 'di.edit' } },
        schema: {
          params: z.object({ id: z.uuid(), quoteId: z.uuid() }),
          body: quoteDecisionSchema,
          response: noContent,
        },
      },
      async (request, reply) => {
        await interventions.decideQuote(
          requirePrincipal(request),
          request.params.id,
          request.params.quoteId,
          request.body.decision,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/invoices',
      {
        config: { access: { permission: 'di.edit' } },
        schema: { params: idParams, body: invoiceCreateSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.addInvoice(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/invoices/:invoiceId/payments',
      {
        config: { access: { permission: ['pay.1', 'pay.2'] } },
        schema: {
          params: z.object({ id: z.uuid(), invoiceId: z.uuid() }),
          body: paymentValidationSchema,
          response: noContent,
        },
      },
      async (request, reply) => {
        await interventions.validatePayment(
          requirePrincipal(request),
          request.params.id,
          request.params.invoiceId,
          request.body.step,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/reminders',
      {
        config: { access: { permission: 'di.edit' } },
        schema: { params: idParams, body: reminderCreateSchema, response: noContent },
      },
      async (request, reply) => {
        await interventions.addReminder(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/interventions/:id/reminders/:reminderId/done',
      {
        config: { access: { permission: 'di.edit' } },
        schema: { params: z.object({ id: z.uuid(), reminderId: z.uuid() }), response: noContent },
      },
      async (request, reply) => {
        await interventions.completeReminder(
          requirePrincipal(request),
          request.params.id,
          request.params.reminderId,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    // ─── Pièces jointes ─────────────────────────────────────────────────────────────────────────

    app.post(
      '/interventions/:id/attachments',
      {
        config: { access: { permission: ['di.create', 'di.edit'] } },
        bodyLimit: MAX_ATTACHMENT_BYTES,
        schema: {
          params: idParams,
          querystring: z.object({
            kind: z.enum(['PHOTO', 'QUOTE', 'INVOICE', 'OTHER']).default('PHOTO'),
            visibleToStore: z.stringbool().default(true),
            /** Déclarant d'un dépôt depuis un compte magasin (le corps est le fichier lui-même). */
            declarantFirstName: z.string().max(200).optional(),
            declarantLastName: z.string().max(200).optional(),
            declarantJobTitle: z.string().max(200).optional(),
          }),
          response: { 201: attachmentSchema },
        },
      },
      async (request, reply) => {
        const rawName = request.headers['x-file-name'];
        let fileName: string | undefined;
        try {
          fileName = typeof rawName === 'string' ? decodeURIComponent(rawName) : undefined;
        } catch {
          fileName = undefined;
        }
        const row = await attachments.upload(
          requirePrincipal(request),
          request.params.id,
          {
            kind: request.query.kind,
            visibleToStore: request.query.visibleToStore,
            fileName,
            content: Buffer.isBuffer(request.body) ? request.body : null,
            declarant: {
              firstName: request.query.declarantFirstName,
              lastName: request.query.declarantLastName,
              jobTitle: request.query.declarantJobTitle,
            },
          },
          request,
        );
        return reply.status(201).send({ ...row, createdAt: row.createdAt.toISOString() });
      },
    );

    app.get(
      '/attachments/:id/link',
      {
        config: { access: { permission: ['di.view', 'di.own'] } },
        schema: {
          params: idParams,
          response: { 200: z.object({ url: z.string(), expiresAt: z.string() }) },
        },
      },
      async (request) => attachments.link(requirePrincipal(request), request.params.id),
    );

    app.get(
      '/attachments/:id/download',
      {
        config: { access: { permission: ['di.view', 'di.own'] } },
        schema: {
          params: idParams,
          querystring: z.object({ exp: z.coerce.number().int(), sig: z.string().max(100) }),
        },
      },
      async (request, reply) => {
        const { attachment, stream } = await attachments.download(
          requirePrincipal(request),
          request.params.id,
          request.query.exp,
          request.query.sig,
          request,
        );
        return reply
          .header('content-type', attachment.contentType)
          .header(
            'content-disposition',
            `inline; filename="${encodeURIComponent(attachment.fileName)}"`,
          )
          .header('cache-control', 'private, no-store')
          .header('x-content-type-options', 'nosniff')
          .send(stream);
      },
    );

    // ─── Bons d'intervention ────────────────────────────────────────────────────────────────────

    app.get(
      '/interventions/:id/work-order/preview',
      {
        config: { access: { permission: 'di.edit' } },
        schema: {
          params: idParams,
          querystring: z.object({ message: z.string().max(2000).optional() }),
        },
      },
      async (request, reply) => {
        const pdf = await workOrders.preview(
          requirePrincipal(request),
          request.params.id,
          request.query.message ?? null,
        );
        return reply
          .header('content-type', 'application/pdf')
          .header('content-disposition', 'inline; filename="apercu-bon.pdf"')
          .header('cache-control', 'no-store')
          .send(pdf);
      },
    );

    const workOrderResponse = z.object({
      id: z.uuid(),
      status: z.enum(['QUEUED', 'SENT', 'FAILED']),
      attempts: z.number().int(),
      lastError: z.string().nullable(),
    });

    app.post(
      '/interventions/:id/work-orders',
      {
        config: { access: { permission: 'di.edit' } },
        schema: {
          params: idParams,
          body: workOrderSendSchema,
          response: { 201: workOrderResponse },
        },
      },
      async (request, reply) => {
        const order = await workOrders.send(
          requirePrincipal(request),
          request.params.id,
          request.body.message ?? null,
          request,
        );
        return reply.status(201).send(order);
      },
    );

    app.post(
      '/interventions/:id/work-orders/:workOrderId/retry',
      {
        config: { access: { permission: 'di.edit' } },
        schema: {
          params: z.object({ id: z.uuid(), workOrderId: z.uuid() }),
          response: { 200: workOrderResponse },
        },
      },
      async (request) =>
        workOrders.retry(
          requirePrincipal(request),
          request.params.id,
          request.params.workOrderId,
          request,
        ),
    );

    // ─── Analyses, pilotage, exports ────────────────────────────────────────────────────────────

    app.get(
      '/interventions-stats',
      {
        config: { access: { permission: 'stats' } },
        schema: {
          querystring: interventionListQuerySchema,
          response: { 200: interventionStatsSchema },
        },
      },
      async (request) => queries.stats(requirePrincipal(request), request.query),
    );

    app.get(
      '/interventions-pilotage',
      {
        config: { access: { permission: 'stats' } },
        schema: {
          querystring: interventionListQuerySchema.extend({
            groupBy: z.enum(['banner', 'director', 'manager']).default('banner'),
          }),
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  key: z.string(),
                  label: z.string(),
                  open: z.number(),
                  closed: z.number(),
                  amountCents: z.number(),
                }),
              ),
            }),
          },
        },
      },
      async (request) => ({
        items: await queries.pilotage(
          requirePrincipal(request),
          request.query,
          request.query.groupBy,
        ),
      }),
    );

    app.get(
      '/exports/interventions.xlsx',
      {
        config: { access: { permission: READ } },
        schema: { querystring: interventionListQuerySchema },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const { rows } = await queries.list(principal, request.query, 5000);
        const file = await buildInterventionsWorkbook(principal, rows);
        await services.audit.record({
          action: 'export',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'interventions',
          metadata: { rows: rows.length, query: request.query },
          request,
        });
        return reply
          .header('content-type', XLSX)
          .header(
            'content-disposition',
            `attachment; filename="demandes-intervention-${new Date().toISOString().slice(0, 10)}.xlsx"`,
          )
          .header('cache-control', 'no-store')
          .send(file);
      },
    );

    app.get(
      '/exports/interventions-stats.pdf',
      {
        config: { access: { permission: 'stats' } },
        schema: { querystring: interventionListQuerySchema },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const stats = await queries.stats(principal, request.query);
        const scope =
          [
            request.query.from && `du ${request.query.from}`,
            request.query.to && `au ${request.query.to}`,
          ]
            .filter(Boolean)
            .join(' ') || 'toutes périodes';
        const pdf = await buildStatsPdf(stats, `vos magasins, ${scope}`);
        await services.audit.record({
          action: 'export',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'interventions-stats',
          metadata: { query: request.query },
          request,
        });
        return reply
          .header('content-type', 'application/pdf')
          .header(
            'content-disposition',
            'attachment; filename="analyses-demandes-intervention.pdf"',
          )
          .header('cache-control', 'no-store')
          .send(pdf);
      },
    );

    // ─── Paramètres ─────────────────────────────────────────────────────────────────────────────

    app.get(
      '/settings/interventions',
      {
        config: { access: { authenticated: true } },
        schema: { response: { 200: interventionSettingsSchema } },
      },
      async () => services.settings.interventions(),
    );

    app.put(
      '/admin/settings/interventions',
      {
        config: { access: { permission: 'admin' } },
        schema: { body: interventionSettingsSchema, response: noContent },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const before = await services.settings.interventions();
        await services.settings.saveInterventions(request.body, principal.userId);
        await services.audit.record({
          action: 'settings.interventions',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'setting',
          before,
          after: request.body,
          request,
        });
        return reply.status(204).send(null);
      },
    );

    app.get(
      '/admin/settings/mailboxes',
      {
        config: { access: { permission: 'admin' } },
        schema: { response: { 200: mailboxSettingsSchema } },
      },
      async (request) => {
        const principal = requirePrincipal(request);
        const values = new Map(
          (await services.settings.allMailboxes()).map((row) => [row.key, row.value]),
        );
        return {
          noReply: values.get('mail.noReply') ?? null,
          mailboxes: principal.legalEntityIds.flatMap((legalEntityId) =>
            INTERVENTION_SERVICES.map((service) => ({
              legalEntityId,
              service,
              email: values.get(mailboxKey(service, legalEntityId)) ?? null,
            })),
          ),
        };
      },
    );

    app.put(
      '/admin/settings/mailboxes',
      {
        config: { access: { permission: 'admin' } },
        schema: { body: mailboxSettingsSchema, response: noContent },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        for (const mailbox of request.body.mailboxes) {
          if (!principal.legalEntityIds.includes(mailbox.legalEntityId))
            throw new AppError('FORBIDDEN', 'Entité hors de votre périmètre.');
        }
        await services.settings.setString(
          'mail.noReply',
          request.body.noReply?.toLowerCase() ?? null,
          principal.userId,
        );
        for (const mailbox of request.body.mailboxes) {
          await services.settings.setString(
            mailboxKey(mailbox.service, mailbox.legalEntityId),
            mailbox.email?.toLowerCase() ?? null,
            principal.userId,
          );
        }
        await services.audit.record({
          action: 'settings.mailboxes',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'setting',
          after: request.body,
          request,
        });
        return reply.status(204).send(null);
      },
    );

    // ─── Notifications ──────────────────────────────────────────────────────────────────────────

    app.get(
      '/notifications',
      {
        config: { access: { authenticated: true } },
        schema: {
          response: {
            200: z.object({ items: z.array(notificationSchema), unread: z.number().int() }),
          },
        },
      },
      async (request) => {
        const principal = requirePrincipal(request);
        const [items, unread] = await Promise.all([
          services.prisma.notification.findMany({
            where: { userId: principal.userId },
            orderBy: { createdAt: 'desc' },
            take: 50,
          }),
          services.prisma.notification.count({ where: { userId: principal.userId, readAt: null } }),
        ]);
        return {
          unread,
          items: items.map((item) => ({
            ...item,
            readAt: item.readAt?.toISOString() ?? null,
            createdAt: item.createdAt.toISOString(),
          })),
        };
      },
    );

    app.post(
      '/notifications/:id/read',
      {
        config: { access: { authenticated: true } },
        schema: { params: idParams, response: noContent },
      },
      async (request, reply) => {
        await services.prisma.notification.updateMany({
          where: { id: request.params.id, userId: requirePrincipal(request).userId, readAt: null },
          data: { readAt: new Date() },
        });
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/notifications/read-all',
      { config: { access: { authenticated: true } }, schema: { response: noContent } },
      async (request, reply) => {
        await services.prisma.notification.updateMany({
          where: { userId: requirePrincipal(request).userId, readAt: null },
          data: { readAt: new Date() },
        });
        return reply.status(204).send(null);
      },
    );

    done();
  };
}
