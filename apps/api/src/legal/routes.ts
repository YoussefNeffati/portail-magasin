import {
  legalAnalyticsSchema,
  legalCaseUpdateSchema,
  legalDeclarationSchema,
  legalDetailSchema,
  legalEventsResponseSchema,
  legalListQuerySchema,
  legalListResponseSchema,
  legalNoteSchema,
  legalSettingsSchema,
  legalStatusChangeSchema,
  legalStoreCaseSchema,
  legalSummarySchema,
  receiptSchema,
  safetyActionInputSchema,
  safetyActionSchema,
  safetyActionUpdateSchema,
} from '@portail/shared';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { MAX_ATTACHMENT_BYTES } from '../interventions/files.js';
import { canSeeDeductible } from '../policy/legal.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { legalRecipientsKey } from '../settings/settings-service.js';
import { LegalCaseService } from './cases.js';
import {
  buildLegalAnalyticsPdf,
  buildLegalAnalyticsWorkbook,
  buildLegalWorkbook,
} from './export.js';
import { SafetyActionService } from './safety.js';

const idParams = z.object({ id: z.uuid() });
const noContent = { 204: z.null() };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const VIEW = ['legal.view', 'legal.edit'] as const;
const ANY = ['legal.declare', 'legal.view', 'legal.edit'] as const;

function sendFile(reply: FastifyReply, type: string, name: string, body: Buffer) {
  return reply
    .header('content-type', type)
    .header('content-disposition', `attachment; filename="${encodeURIComponent(name)}"`)
    .header('cache-control', 'private, no-store')
    .send(body);
}

/** Juridique (prompt 06) : déclarations, suivi, analyses, commission de sécurité. */
export const legalRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const cases = new LegalCaseService(services);
  const safety = new SafetyActionService(services);

  for (const type of ['image/jpeg', 'image/png', 'application/pdf', 'application/octet-stream']) {
    app.addContentTypeParser(
      type,
      { parseAs: 'buffer', bodyLimit: MAX_ATTACHMENT_BYTES },
      (_request, body, next) => {
        next(null, body);
      },
    );
  }

  app.post(
    '/legal/cases',
    {
      config: { access: { permission: 'legal.declare' } },
      schema: { body: legalDeclarationSchema, response: { 201: receiptSchema } },
    },
    async (request, reply) =>
      reply.status(201).send(await cases.declare(requirePrincipal(request), request.body, request)),
  );

  // Vue magasin (E3) : ses propres déclarations, sans événement interne ni franchise.
  app.get(
    '/legal/my-cases',
    {
      config: { access: { permission: 'legal.declare' } },
      schema: { response: { 200: z.object({ items: z.array(legalSummarySchema) }) } },
    },
    async (request) => cases.ownList(requirePrincipal(request), request),
  );

  app.get(
    '/legal/my-cases/:id',
    {
      config: { access: { permission: 'legal.declare' } },
      schema: { params: idParams, response: { 200: legalStoreCaseSchema } },
    },
    async (request) => cases.ownDetail(requirePrincipal(request), request.params.id, request),
  );

  app.get(
    '/legal/cases',
    {
      config: { access: { permission: [...VIEW] } },
      schema: { querystring: legalListQuerySchema, response: { 200: legalListResponseSchema } },
    },
    async (request) => {
      const { rows: _rows, ...result } = await cases.list(
        requirePrincipal(request),
        request.query,
        request,
      );
      return result;
    },
  );

  app.get(
    '/legal/cases/:id',
    {
      config: { access: { permission: [...VIEW] } },
      schema: { params: idParams, response: { 200: legalDetailSchema } },
    },
    async (request) => cases.detail(requirePrincipal(request), request.params.id, request),
  );

  app.get(
    '/legal/cases/:id/events',
    {
      config: { access: { permission: [...ANY] } },
      schema: { params: idParams, response: { 200: legalEventsResponseSchema } },
    },
    async (request) => cases.events(requirePrincipal(request), request.params.id, 'store', request),
  );

  app.get(
    '/legal/cases/:id/internal-events',
    {
      config: { access: { permission: 'legal.edit' } },
      schema: { params: idParams, response: { 200: legalEventsResponseSchema } },
    },
    async (request) =>
      cases.events(requirePrincipal(request), request.params.id, 'internal', request),
  );

  app.post(
    '/legal/cases/:id/status',
    {
      config: { access: { permission: 'legal.edit' } },
      schema: { params: idParams, body: legalStatusChangeSchema, response: noContent },
    },
    async (request, reply) => {
      await cases.changeStatus(requirePrincipal(request), request.params.id, request.body, request);
      return reply.status(204).send(null);
    },
  );

  app.patch(
    '/legal/cases/:id',
    {
      config: { access: { permission: 'legal.edit' } },
      schema: {
        params: idParams,
        body: legalCaseUpdateSchema,
        response: { 200: legalDetailSchema },
      },
    },
    async (request) =>
      cases.update(requirePrincipal(request), request.params.id, request.body, request),
  );

  app.post(
    '/legal/cases/:id/notes',
    {
      config: { access: { permission: 'legal.edit' } },
      schema: { params: idParams, body: legalNoteSchema, response: noContent },
    },
    async (request, reply) => {
      await cases.addNote(requirePrincipal(request), request.params.id, request.body.text, request);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/legal/cases/:id/attachments',
    {
      config: { access: { permission: ['legal.declare', 'legal.edit'] } },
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
      const created = await cases.upload(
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
    '/legal/cases/:id/attachments/:attachmentId',
    {
      config: { access: { permission: [...VIEW] } },
      schema: { params: z.object({ id: z.uuid(), attachmentId: z.uuid() }) },
    },
    async (request, reply) => {
      const file = await cases.attachment(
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

  app.get(
    '/exports/legal-cases.xlsx',
    {
      config: { access: { permission: [...VIEW] } },
      schema: { querystring: legalListQuerySchema },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const { rows } = await cases.list(principal, request.query, request, 5000);
      const file = await buildLegalWorkbook(
        rows.map((row) => ({
          number: row.number,
          kind: row.kind,
          eventDate: row.eventDate,
          createdAt: row.createdAt,
          store: row.store,
          statusLabel: cases.toDetail(principal, row).statusLabel,
          subtype: cases.toDetail(principal, row).subtype,
          insurerReference: row.insurerReference,
          compensationCents: row.compensationCents,
          deductibleCents: row.deductibleCents,
        })),
        canSeeDeductible(principal),
      );
      await services.audit.record({
        action: 'export',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        resourceType: 'legal-cases',
        metadata: { rows: rows.length, query: request.query },
        request,
      });
      return sendFile(
        reply,
        XLSX,
        `declarations-juridiques-${new Date().toISOString().slice(0, 10)}.xlsx`,
        file,
      );
    },
  );

  // ─── Analyses (siège juridique hors consultation, direction, administrateur) ─────────────────

  app.get(
    '/legal/analytics',
    {
      config: { access: { permission: 'legal.analytics' } },
      schema: { querystring: legalListQuerySchema, response: { 200: legalAnalyticsSchema } },
    },
    async (request) => cases.analytics(requirePrincipal(request), request.query),
  );

  app.get(
    '/exports/legal-analytics.xlsx',
    {
      config: { access: { permission: 'legal.analytics' } },
      schema: { querystring: legalListQuerySchema },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const stats = await cases.analytics(principal, request.query);
      await services.audit.record({
        action: 'export',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        resourceType: 'legal-analytics',
        metadata: { query: request.query },
        request,
      });
      return sendFile(
        reply,
        XLSX,
        'analyses-juridiques.xlsx',
        await buildLegalAnalyticsWorkbook(stats),
      );
    },
  );

  app.get(
    '/exports/legal-analytics.pdf',
    {
      config: { access: { permission: 'legal.analytics' } },
      schema: { querystring: legalListQuerySchema },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const stats = await cases.analytics(principal, request.query);
      await services.audit.record({
        action: 'export',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        resourceType: 'legal-analytics',
        metadata: { query: request.query },
        request,
      });
      return sendFile(
        reply,
        'application/pdf',
        'analyses-juridiques.pdf',
        await buildLegalAnalyticsPdf(stats, 'vos magasins'),
      );
    },
  );

  // ─── Commission de sécurité ───────────────────────────────────────────────────────────────

  app.get(
    '/legal/safety-actions',
    {
      config: { access: { permission: [...ANY] } },
      schema: { response: { 200: z.object({ items: z.array(safetyActionSchema) }) } },
    },
    async (request) => safety.list(requirePrincipal(request)),
  );

  app.post(
    '/legal/safety-actions',
    {
      config: { access: { permission: 'legal.edit' } },
      schema: { body: safetyActionInputSchema, response: { 201: safetyActionSchema } },
    },
    async (request, reply) =>
      reply.status(201).send(await safety.create(requirePrincipal(request), request.body, request)),
  );

  app.patch(
    '/legal/safety-actions/:id',
    {
      config: { access: { permission: ['legal.declare', 'legal.edit'] } },
      schema: {
        params: idParams,
        body: safetyActionUpdateSchema,
        response: { 200: safetyActionSchema },
      },
    },
    async (request) =>
      safety.update(requirePrincipal(request), request.params.id, request.body, request),
  );

  // ─── Paramètres ───────────────────────────────────────────────────────────────────────────

  app.get(
    '/admin/settings/legal',
    {
      config: { access: { permission: 'admin' } },
      schema: { response: { 200: legalSettingsSchema } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      return {
        recipients: await Promise.all(
          principal.legalEntityIds.map(async (legalEntityId) => ({
            legalEntityId,
            emails: await services.settings.legalRecipients(legalEntityId),
          })),
        ),
      };
    },
  );

  app.put(
    '/admin/settings/legal',
    {
      config: { access: { permission: 'admin' } },
      schema: { body: legalSettingsSchema, response: noContent },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      for (const item of request.body.recipients)
        if (!principal.legalEntityIds.includes(item.legalEntityId))
          throw new AppError('FORBIDDEN', 'Entité hors de votre périmètre.');
      await services.prisma.$transaction(async (tx) => {
        for (const item of request.body.recipients)
          await services.settings.setJson(
            legalRecipientsKey(item.legalEntityId),
            [...new Set(item.emails.map((email) => email.toLowerCase()))],
            principal.userId,
            tx,
          );
        await services.audit.record(
          {
            action: 'settings.legal',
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

  done();
};
