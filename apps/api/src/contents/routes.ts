import {
  contactInputSchema,
  contactSchema,
  contentDetailSchema,
  contentInputSchema,
  contentKindSchema,
  contentSpaceSchema,
  contentSummarySchema,
  contentVersionSchema,
  documentMetaSchema,
  documentSchema,
  documentTypeSchema,
  notificationPreferencesSchema,
  preferenceKeySchema,
  recentItemInputSchema,
  recentItemSchema,
  signedLinkSchema,
  staffRequestInputSchema,
  staffRequestSchema,
  staffRequestUpdateSchema,
  trainingInputSchema,
  trainingSchema,
} from '@portail/shared';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { CatalogService } from './catalog.js';
import { ContentService } from './contents.js';
import { DocumentService, MAX_DOCUMENT_BYTES } from './documents.js';
import { MeService, NOTIFICATION_PREFERENCE_KEY } from './me.js';
import { PrintableService } from './printables.js';
import { createContentStructure } from './structure.js';

const AUTH = { authenticated: true } as const;
const idParams = z.object({ id: z.uuid() });
const pageParams = z.object({ space: contentSpaceSchema, slug: z.string().max(80) });
const noContent = { 204: z.null() };

function sendPdf(reply: FastifyReply, name: string, body: Buffer) {
  return reply
    .header('content-type', 'application/pdf')
    .header('content-disposition', `inline; filename="${encodeURIComponent(name)}"`)
    .header('cache-control', 'private, no-store')
    .send(body);
}

/** Contenus, documents, formations, contacts, données de l'utilisateur (prompt 07). */
export const contentRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const contents = new ContentService(services);
  const documents = new DocumentService(services);
  const catalog = new CatalogService(services);
  const printables = new PrintableService(services);
  const me = new MeService(services);

  for (const type of ['image/jpeg', 'image/png', 'application/pdf', 'application/octet-stream']) {
    app.addContentTypeParser(
      type,
      { parseAs: 'buffer', bodyLimit: MAX_DOCUMENT_BYTES },
      (_request, body, next) => {
        next(null, body);
      },
    );
  }

  // ─── Contenus éditoriaux ──────────────────────────────────────────────────────────────────

  app.get(
    '/contents',
    {
      config: { access: AUTH },
      schema: {
        querystring: z.object({
          space: contentSpaceSchema.optional(),
          kind: contentKindSchema.optional(),
        }),
        response: { 200: z.object({ items: z.array(contentSummarySchema) }) },
      },
    },
    async (request) => contents.list(requirePrincipal(request), request.query),
  );

  app.get(
    '/contents/:space/:slug',
    {
      config: { access: AUTH },
      schema: { params: pageParams, response: { 200: contentDetailSchema } },
    },
    async (request) =>
      contents.get(requirePrincipal(request), request.params.space, request.params.slug),
  );

  app.put(
    '/contents',
    {
      config: { access: { permission: 'content.edit' } },
      schema: { body: contentInputSchema, response: { 200: contentDetailSchema } },
    },
    async (request) => contents.save(requirePrincipal(request), request.body, request),
  );

  app.post(
    '/contents/structure',
    {
      config: { access: { permission: 'admin' } },
      schema: {
        response: { 200: z.object({ created: z.number().int(), existing: z.number().int() }) },
      },
    },
    async (request) => createContentStructure(services, requirePrincipal(request), request),
  );

  app.get(
    '/contents/:space/:slug/versions',
    {
      config: { access: { permission: 'content.edit' } },
      schema: {
        params: pageParams,
        response: { 200: z.object({ items: z.array(contentVersionSchema) }) },
      },
    },
    async (request) =>
      contents.versions(requirePrincipal(request), request.params.space, request.params.slug),
  );

  app.get(
    '/contents/:space/:slug/versions/:version',
    {
      config: { access: { permission: 'content.edit' } },
      schema: {
        params: pageParams.extend({ version: z.coerce.number().int().min(1) }),
        response: { 200: z.object({ version: z.number(), title: z.string(), body: z.string() }) },
      },
    },
    async (request) =>
      contents.versionBody(
        requirePrincipal(request),
        request.params.space,
        request.params.slug,
        request.params.version,
      ),
  );

  app.post(
    '/contents/:space/:slug/restore',
    {
      config: { access: { permission: 'content.edit' } },
      schema: {
        params: pageParams,
        body: z.object({ version: z.number().int().min(1) }),
        response: { 200: contentDetailSchema },
      },
    },
    async (request) =>
      contents.restore(
        requirePrincipal(request),
        request.params.space,
        request.params.slug,
        request.body.version,
        request,
      ),
  );

  // ─── Documents ────────────────────────────────────────────────────────────────────────────

  app.get(
    '/documents',
    {
      config: { access: AUTH },
      schema: {
        querystring: z.object({
          type: documentTypeSchema.optional(),
          storeId: z.uuid().optional(),
        }),
        response: { 200: z.object({ items: z.array(documentSchema) }) },
      },
    },
    async (request) => documents.list(requirePrincipal(request), request.query),
  );

  app.get(
    '/documents/duerp',
    {
      config: { access: AUTH },
      schema: {
        querystring: z.object({ storeId: z.uuid().optional() }),
        response: { 200: z.object({ document: documentSchema.nullable() }) },
      },
    },
    async (request) => documents.duerp(requirePrincipal(request), request.query.storeId),
  );

  app.post(
    '/documents',
    {
      config: { access: { permission: 'content.edit' } },
      bodyLimit: MAX_DOCUMENT_BYTES,
      schema: {
        querystring: z.object({
          type: documentTypeSchema,
          title: z.string().max(200),
          banner: z.enum(['FRANPRIX', 'MONOP']).optional(),
          storeId: z.uuid().optional(),
          documentDate: z.iso.date(),
        }),
        response: { 201: documentSchema },
      },
    },
    async (request, reply) => {
      const meta = documentMetaSchema.parse({
        type: request.query.type,
        title: request.query.title,
        banner: request.query.banner ?? null,
        storeId: request.query.storeId ?? null,
        documentDate: request.query.documentDate,
      });
      const rawName = request.headers['x-file-name'];
      let fileName: string | undefined;
      try {
        fileName = typeof rawName === 'string' ? decodeURIComponent(rawName) : undefined;
      } catch {
        fileName = undefined;
      }
      const created = await documents.upload(
        requirePrincipal(request),
        meta,
        { fileName, content: Buffer.isBuffer(request.body) ? request.body : null },
        request,
      );
      return reply.status(201).send(created);
    },
  );

  app.get(
    '/documents/:id/link',
    { config: { access: AUTH }, schema: { params: idParams, response: { 200: signedLinkSchema } } },
    async (request) => documents.link(requirePrincipal(request), request.params.id),
  );

  app.get(
    '/documents/:id/download',
    {
      config: { access: AUTH },
      schema: {
        params: idParams,
        querystring: z.object({ exp: z.coerce.number().int(), sig: z.string().max(100) }),
      },
    },
    async (request, reply) => {
      const { row, stream } = await documents.download(
        requirePrincipal(request),
        request.params.id,
        request.query.exp,
        request.query.sig,
        request,
      );
      return reply
        .header('content-type', row.contentType)
        .header('content-disposition', `inline; filename="${encodeURIComponent(row.fileName)}"`)
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff')
        .send(stream);
    },
  );

  app.get(
    '/stores/:id/printables/notices.pdf',
    { config: { access: AUTH }, schema: { params: idParams } },
    async (request, reply) =>
      sendPdf(
        reply,
        'affichages-obligatoires.pdf',
        await printables.notices(requirePrincipal(request), request.params.id),
      ),
  );

  app.get(
    '/stores/:id/printables/accident-form.pdf',
    { config: { access: AUTH }, schema: { params: idParams } },
    async (request, reply) =>
      sendPdf(
        reply,
        'formulaire-accident.pdf',
        await printables.accidentForm(requirePrincipal(request), request.params.id),
      ),
  );

  // ─── Formations, demandes, contacts ───────────────────────────────────────────────────────

  app.get(
    '/trainings',
    {
      config: { access: AUTH },
      schema: {
        querystring: z.object({ all: z.stringbool().default(false) }),
        response: { 200: z.object({ items: z.array(trainingSchema) }) },
      },
    },
    async (request) => catalog.trainings(request.query.all),
  );

  app.put(
    '/trainings',
    {
      config: { access: { permission: 'content.edit' } },
      schema: {
        body: trainingInputSchema.extend({ id: z.uuid().optional() }),
        response: { 200: z.object({ id: z.uuid() }) },
      },
    },
    async (request) => {
      const { id, ...input } = request.body;
      return {
        id: await catalog.saveTraining(requirePrincipal(request), id ?? null, input, request),
      };
    },
  );

  app.get(
    '/staff-requests',
    {
      config: { access: { permission: ['hr.requests.create', 'hr.requests.process'] } },
      schema: { response: { 200: z.object({ items: z.array(staffRequestSchema) }) } },
    },
    async (request) => catalog.requests(requirePrincipal(request)),
  );

  app.post(
    '/staff-requests',
    {
      config: { access: { permission: 'hr.requests.create' } },
      schema: { body: staffRequestInputSchema, response: { 201: staffRequestSchema } },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(await catalog.createRequest(requirePrincipal(request), request.body, request)),
  );

  app.patch(
    '/staff-requests/:id',
    {
      config: { access: { permission: 'hr.requests.process' } },
      schema: {
        params: idParams,
        body: staffRequestUpdateSchema,
        response: { 200: staffRequestSchema },
      },
    },
    async (request) =>
      catalog.updateRequest(requirePrincipal(request), request.params.id, request.body, request),
  );

  app.get(
    '/contacts',
    {
      config: { access: AUTH },
      schema: { response: { 200: z.object({ items: z.array(contactSchema) }) } },
    },
    async (request) => catalog.contacts(requirePrincipal(request)),
  );

  app.put(
    '/contacts',
    {
      config: { access: { permission: 'contacts.edit' } },
      schema: {
        body: contactInputSchema.extend({ id: z.uuid().optional() }),
        response: { 200: contactSchema },
      },
    },
    async (request) => {
      const { id, ...input } = request.body;
      return catalog.saveContact(requirePrincipal(request), id ?? null, input, request);
    },
  );

  app.delete(
    '/contacts/:id',
    {
      config: { access: { permission: 'contacts.edit' } },
      schema: { params: idParams, response: noContent },
    },
    async (request, reply) => {
      await catalog.deleteContact(requirePrincipal(request), request.params.id, request);
      return reply.status(204).send(null);
    },
  );

  // ─── Données de l'utilisateur ─────────────────────────────────────────────────────────────

  app.get(
    '/me/recent',
    {
      config: { access: AUTH },
      schema: { response: { 200: z.object({ items: z.array(recentItemSchema) }) } },
    },
    async (request) => me.recent(requirePrincipal(request)),
  );

  app.post(
    '/me/recent',
    { config: { access: AUTH }, schema: { body: recentItemInputSchema, response: noContent } },
    async (request, reply) => {
      await me.addRecent(requirePrincipal(request), request.body);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/me/notification-preferences',
    { config: { access: AUTH }, schema: { response: { 200: notificationPreferencesSchema } } },
    async (request) => me.notificationPreferences(requirePrincipal(request).userId),
  );

  app.put(
    '/me/notification-preferences',
    {
      config: { access: AUTH },
      schema: { body: notificationPreferencesSchema, response: noContent },
    },
    async (request, reply) => {
      await me.setPreference(requirePrincipal(request), NOTIFICATION_PREFERENCE_KEY, request.body);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/me/preferences/:key',
    {
      config: { access: AUTH },
      schema: {
        params: z.object({ key: preferenceKeySchema }),
        response: { 200: z.object({ value: z.unknown() }) },
      },
    },
    async (request) => ({
      value: await me.getPreference(requirePrincipal(request), request.params.key),
    }),
  );

  app.put(
    '/me/preferences/:key',
    {
      config: { access: AUTH },
      schema: {
        params: z.object({ key: preferenceKeySchema }),
        body: z.object({ value: z.unknown() }),
        response: noContent,
      },
    },
    async (request, reply) => {
      if (request.params.key === NOTIFICATION_PREFERENCE_KEY)
        throw new AppError('VALIDATION_ERROR', 'Utilisez les préférences de notification.');
      try {
        await me.setPreference(requirePrincipal(request), request.params.key, request.body.value);
      } catch {
        throw new AppError('PAYLOAD_TOO_LARGE', 'Préférence trop volumineuse.');
      }
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/admin/settings/notifications',
    {
      config: { access: { permission: 'admin' } },
      schema: { response: { 200: notificationPreferencesSchema } },
    },
    async () => {
      const parsed = notificationPreferencesSchema.safeParse(
        await services.settings.getJson('notifications.defaults'),
      );
      return parsed.success ? parsed.data : { mail: true, digest: false };
    },
  );

  app.put(
    '/admin/settings/notifications',
    {
      config: { access: { permission: 'admin' } },
      schema: { body: notificationPreferencesSchema, response: noContent },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      await services.settings.setJson('notifications.defaults', request.body, principal.userId);
      await services.audit.record({
        action: 'settings.notifications',
        outcome: 'SUCCESS',
        actor: { userId: principal.userId, login: principal.login },
        resourceType: 'setting',
        after: request.body,
        request,
      });
      return reply.status(204).send(null);
    },
  );

  done();
};
