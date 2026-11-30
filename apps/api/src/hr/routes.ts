import {
  hrAdminSettingsSchema,
  inspectionCreateSchema,
  inspectionFollowUpSchema,
  inspectionSchema,
  misconductSchema,
  personCriteriaSchema,
  receiptSchema,
  sanctionCreateSchema,
  sanctionDetailSchema,
  sanctionEventsResponseSchema,
  sanctionListQuerySchema,
  sanctionListResponseSchema,
  sanctionNoteSchema,
  sanctionReplySchema,
  sanctionStatsSchema,
  sanctionStatusItemSchema,
  sanctionEventSchema,
  sanctionTransitionSchema,
  type HrAdminSettings,
} from '@portail/shared';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { MAX_ATTACHMENT_BYTES } from '../interventions/files.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { hrRecipientsKey } from '../settings/settings-service.js';
import type { HrComplianceService } from './compliance.js';
import { buildHrStatsPdf, buildHrStatsWorkbook } from './export.js';
import { InspectionService } from './inspections.js';
import type { SanctionService } from './sanctions.js';

const idParams = z.object({ id: z.uuid() });
const noContent = { 204: z.null() };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const STATUS_READ = ['hr.sanction.create', 'hr.sanction.view', 'hr.sanction.process'] as const;
const DETAIL_READ = ['hr.sanction.view', 'hr.sanction.process'] as const;
const INSPECTION_READ = ['hr.inspection.view', 'hr.inspection.process'] as const;

function sendFile(reply: FastifyReply, type: string, name: string, body: Buffer) {
  return reply
    .header('content-type', type)
    .header('content-disposition', `attachment; filename="${encodeURIComponent(name)}"`)
    .header('cache-control', 'private, no-store')
    .send(body);
}

export interface HrModule {
  sanctions: SanctionService;
  compliance: HrComplianceService;
}

/** RH (prompt 05) : demandes de sanction, inspection du travail, conformité. */
export function hrRoutes(module: HrModule): FastifyPluginCallbackZod<{ services: AppServices }> {
  return (app, { services }, done) => {
    const { sanctions, compliance } = module;
    const inspections = new InspectionService(services);

    // Pièces jointes : le corps est le fichier (types vérifiés ensuite sur le contenu réel).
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
      '/hr/misconducts',
      {
        config: { access: { permission: [...STATUS_READ, 'hr.sanction.stats'] } },
        schema: { response: { 200: z.object({ items: z.array(misconductSchema) }) } },
      },
      async () => ({ items: await services.settings.misconducts() }),
    );

    // ─── Demandes de sanction ─────────────────────────────────────────────────────────────────

    app.post(
      '/hr/sanctions',
      {
        config: { access: { permission: 'hr.sanction.create' } },
        schema: { body: sanctionCreateSchema, response: { 201: receiptSchema } },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await sanctions.create(requirePrincipal(request), request.body, request)),
    );

    app.get(
      '/hr/sanction-statuses',
      {
        config: { access: { permission: [...STATUS_READ] } },
        schema: { response: { 200: z.object({ items: z.array(sanctionStatusItemSchema) }) } },
      },
      async (request) => sanctions.statuses(requirePrincipal(request), request),
    );

    app.get(
      '/hr/sanction-statuses/:id',
      {
        config: { access: { permission: [...STATUS_READ] } },
        schema: {
          params: idParams,
          response: {
            200: sanctionStatusItemSchema.extend({
              events: z.array(sanctionEventSchema),
              canReply: z.boolean(),
              canUpload: z.boolean(),
            }),
          },
        },
      },
      async (request) =>
        sanctions.statusDetail(requirePrincipal(request), request.params.id, request),
    );

    app.get(
      '/hr/sanctions',
      {
        config: { access: { permission: [...DETAIL_READ] } },
        schema: {
          querystring: sanctionListQuerySchema,
          response: { 200: sanctionListResponseSchema },
        },
      },
      async (request) => sanctions.list(requirePrincipal(request), request.query, request),
    );

    app.get(
      '/hr/sanctions/:id',
      {
        config: { access: { permission: [...DETAIL_READ] } },
        schema: { params: idParams, response: { 200: sanctionDetailSchema } },
      },
      async (request) => sanctions.detail(requirePrincipal(request), request.params.id, request),
    );

    app.get(
      '/hr/sanctions/:id/events',
      {
        config: { access: { permission: [...STATUS_READ] } },
        schema: { params: idParams, response: { 200: sanctionEventsResponseSchema } },
      },
      async (request) =>
        sanctions.events(requirePrincipal(request), request.params.id, 'store', request),
    );

    app.get(
      '/hr/sanctions/:id/internal-events',
      {
        config: { access: { permission: 'hr.sanction.process' } },
        schema: { params: idParams, response: { 200: sanctionEventsResponseSchema } },
      },
      async (request) =>
        sanctions.events(requirePrincipal(request), request.params.id, 'internal', request),
    );

    app.post(
      '/hr/sanctions/:id/attachments',
      {
        config: { access: { permission: ['hr.sanction.create', 'hr.sanction.process'] } },
        bodyLimit: MAX_ATTACHMENT_BYTES,
        schema: {
          params: idParams,
          querystring: z.object({
            declarantFirstName: z.string().max(200).optional(),
            declarantLastName: z.string().max(200).optional(),
            declarantJobTitle: z.string().max(200).optional(),
          }),
          response: { 201: z.object({ id: z.uuid(), fileName: z.string() }) },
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
        const created = await sanctions.upload(
          requirePrincipal(request),
          request.params.id,
          {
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
        return reply.status(201).send(created);
      },
    );

    app.get(
      '/hr/sanctions/:id/attachments/:attachmentId',
      {
        config: { access: { permission: [...DETAIL_READ] } },
        schema: { params: z.object({ id: z.uuid(), attachmentId: z.uuid() }) },
      },
      async (request, reply) => {
        const file = await sanctions.attachment(
          requirePrincipal(request),
          request.params.id,
          request.params.attachmentId,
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

    app.post(
      '/hr/sanctions/:id/reply',
      {
        config: { access: { permission: 'hr.sanction.create' } },
        schema: { params: idParams, body: sanctionReplySchema, response: noContent },
      },
      async (request, reply) => {
        await sanctions.reply(requirePrincipal(request), request.params.id, request.body, request);
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/hr/sanctions/:id/transition',
      {
        config: { access: { permission: 'hr.sanction.process' } },
        schema: { params: idParams, body: sanctionTransitionSchema, response: noContent },
      },
      async (request, reply) => {
        await sanctions.transition(
          requirePrincipal(request),
          request.params.id,
          request.body,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/hr/sanctions/:id/notes',
      {
        config: { access: { permission: 'hr.sanction.process' } },
        schema: { params: idParams, body: sanctionNoteSchema, response: noContent },
      },
      async (request, reply) => {
        await sanctions.addNote(
          requirePrincipal(request),
          request.params.id,
          request.body.text,
          request,
        );
        return reply.status(204).send(null);
      },
    );

    app.get(
      '/hr/sanctions-stats',
      {
        config: { access: { permission: 'hr.sanction.stats' } },
        schema: { querystring: sanctionListQuerySchema, response: { 200: sanctionStatsSchema } },
      },
      async (request) => sanctions.stats(requirePrincipal(request), request.query),
    );

    app.get(
      '/exports/hr-sanctions-stats.xlsx',
      {
        config: { access: { permission: 'hr.sanction.stats' } },
        schema: { querystring: sanctionListQuerySchema },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const stats = await sanctions.stats(principal, request.query);
        await services.audit.record({
          action: 'export',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'hr-sanctions-stats',
          metadata: { query: request.query },
          request,
        });
        return sendFile(
          reply,
          XLSX,
          'sanctions-statistiques.xlsx',
          await buildHrStatsWorkbook(stats),
        );
      },
    );

    app.get(
      '/exports/hr-sanctions-stats.pdf',
      {
        config: { access: { permission: 'hr.sanction.stats' } },
        schema: { querystring: sanctionListQuerySchema },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const stats = await sanctions.stats(principal, request.query);
        await services.audit.record({
          action: 'export',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'hr-sanctions-stats',
          metadata: { query: request.query },
          request,
        });
        return sendFile(
          reply,
          'application/pdf',
          'sanctions-statistiques.pdf',
          await buildHrStatsPdf(stats, 'vos magasins'),
        );
      },
    );

    // ─── Inspection du travail ────────────────────────────────────────────────────────────────

    app.post(
      '/hr/inspections',
      {
        config: { access: { permission: 'hr.inspection.declare' } },
        schema: { body: inspectionCreateSchema, response: { 201: receiptSchema } },
      },
      async (request, reply) =>
        reply
          .status(201)
          .send(await inspections.declare(requirePrincipal(request), request.body, request)),
    );

    app.get(
      '/hr/inspections',
      {
        config: { access: { permission: [...INSPECTION_READ] } },
        schema: { response: { 200: z.object({ items: z.array(inspectionSchema) }) } },
      },
      async (request) => inspections.list(requirePrincipal(request), request),
    );

    app.get(
      '/hr/inspections/:id',
      {
        config: { access: { permission: [...INSPECTION_READ] } },
        schema: { params: idParams, response: { 200: inspectionSchema } },
      },
      async (request) => inspections.detail(requirePrincipal(request), request.params.id, request),
    );

    app.post(
      '/hr/inspections/:id/follow-up',
      {
        config: { access: { permission: 'hr.inspection.process' } },
        schema: {
          params: idParams,
          body: inspectionFollowUpSchema,
          response: { 200: inspectionSchema },
        },
      },
      async (request) =>
        inspections.followUp(requirePrincipal(request), request.params.id, request.body, request),
    );

    // ─── Paramètres et droits des personnes (administrateur) ──────────────────────────────────

    app.get(
      '/admin/settings/hr',
      {
        config: { access: { permission: 'admin' } },
        schema: { response: { 200: hrAdminSettingsSchema } },
      },
      async (request): Promise<HrAdminSettings> => {
        const principal = requirePrincipal(request);
        const { settings } = services;
        return {
          misconducts: await settings.misconducts(),
          compliance: {
            alertRules: await settings.alertRules(),
            alertHour: (await settings.hrNumber('hr.alertHour', 8)) ?? 8,
            sanctionRetentionMonths: await settings.hrNumber('hr.sanctionRetentionMonths', null),
            inspectionRetentionMonths: await settings.hrNumber(
              'hr.inspectionRetentionMonths',
              null,
            ),
            notify: await settings.hrNotify(),
            hrMailboxes: await Promise.all(
              principal.legalEntityIds.map(async (legalEntityId) => ({
                legalEntityId,
                recipients: await settings.hrRecipients(legalEntityId),
              })),
            ),
          },
        };
      },
    );

    app.put(
      '/admin/settings/hr',
      {
        config: { access: { permission: 'admin' } },
        schema: { body: hrAdminSettingsSchema, response: noContent },
      },
      async (request, reply) => {
        const principal = requirePrincipal(request);
        const { misconducts, compliance: values } = request.body;
        for (const mailbox of values.hrMailboxes) {
          if (!principal.legalEntityIds.includes(mailbox.legalEntityId))
            throw new AppError('FORBIDDEN', 'Entité hors de votre périmètre.');
        }
        const { settings } = services;
        await services.prisma.$transaction(async (tx) => {
          const entries: [string, unknown][] = [
            ['hr.misconducts', misconducts],
            ['hr.alertRules', values.alertRules],
            ['hr.alertHour', values.alertHour],
            ['hr.sanctionRetentionMonths', values.sanctionRetentionMonths],
            ['hr.inspectionRetentionMonths', values.inspectionRetentionMonths],
            ['hr.notify', values.notify],
            ...values.hrMailboxes.map((mailbox): [string, unknown] => [
              hrRecipientsKey(mailbox.legalEntityId),
              [...new Set(mailbox.recipients.map((email) => email.toLowerCase()))],
            ]),
          ];
          for (const [key, value] of entries)
            await settings.setJson(key, value, principal.userId, tx);
          await services.audit.record(
            {
              action: 'settings.hr',
              outcome: 'SUCCESS',
              actor: actorOf(principal),
              resourceType: 'setting',
              after: request.body,
              request,
            },
            tx,
          );
        });
        return reply.status(204).send(null);
      },
    );

    app.get(
      '/admin/hr/persons',
      {
        config: { access: { permission: 'admin' } },
        schema: {
          querystring: z.object({ q: z.string().max(80) }),
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  firstName: z.string(),
                  lastName: z.string(),
                  employeeNumber: z.string().nullable(),
                  requests: z.array(z.string()),
                }),
              ),
            }),
          },
        },
      },
      async (request) =>
        compliance.searchPersons(requirePrincipal(request), request.query.q, request),
    );

    app.post(
      '/admin/hr/persons/export',
      {
        config: { access: { permission: 'admin' } },
        schema: { body: personCriteriaSchema },
      },
      async (request, reply) => {
        const data = await compliance.exportPerson(
          requirePrincipal(request),
          request.body,
          request,
        );
        return reply
          .header('content-type', 'application/json; charset=utf-8')
          .header('content-disposition', 'attachment; filename="export-donnees-salarie.json"')
          .header('cache-control', 'private, no-store')
          .send(JSON.stringify(data, null, 2));
      },
    );

    app.post(
      '/admin/hr/persons/anonymize',
      {
        config: { access: { permission: 'admin' } },
        schema: {
          body: personCriteriaSchema,
          response: { 200: z.object({ anonymized: z.number() }) },
        },
      },
      async (request) =>
        compliance.anonymizePerson(requirePrincipal(request), request.body, request),
    );

    done();
  };
}
