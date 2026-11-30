import {
  adminUserSchema,
  createUserRequestSchema,
  createUserResponseSchema,
  permissionChangeSchema,
  permissionMatrixSchema,
  storeCodeResponseSchema,
  updateUserRequestSchema,
  userListQuerySchema,
  userListResponseSchema,
} from '@portail/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { LOCKED_GRANTS } from '../policy/defaults.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { toAdminUser, UserAdminService } from './user-admin-service.js';

const MANAGE = ['users.manage', 'users.manage.limited'] as const;
const idParams = z.object({ id: z.uuid() });
const noContent = { 204: z.null() };

/** Administration des comptes (administrateur ; compte DRH avec droits limités) et des droits. */
export const userAdminRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const users = new UserAdminService(services);
  const { prisma, audit } = services;

  app.get(
    '/admin/users',
    {
      config: { access: { permission: MANAGE } },
      schema: { querystring: userListQuerySchema, response: { 200: userListResponseSchema } },
    },
    async (request) => users.list(requirePrincipal(request), request.query),
  );

  app.get(
    '/admin/users/export.csv',
    { config: { access: { permission: MANAGE } } },
    async (request, reply) => {
      const csv = await users.exportActiveCsv(requirePrincipal(request), request);
      const date = new Date().toISOString().slice(0, 10);
      return reply
        .header('content-type', 'text/csv; charset=utf-8')
        .header('content-disposition', `attachment; filename="comptes-actifs-${date}.csv"`)
        .header('cache-control', 'no-store')
        .send(csv);
    },
  );

  app.get(
    '/admin/users/:id',
    {
      config: { access: { permission: MANAGE } },
      schema: { params: idParams, response: { 200: adminUserSchema } },
    },
    async (request) => toAdminUser(await users.get(requirePrincipal(request), request.params.id)),
  );

  app.post(
    '/admin/users',
    {
      config: { access: { permission: MANAGE } },
      schema: { body: createUserRequestSchema, response: { 201: createUserResponseSchema } },
    },
    async (request, reply) => {
      const result = await users.create(requirePrincipal(request), request.body, request);
      return reply.status(201).header('cache-control', 'no-store').send(result);
    },
  );

  app.patch(
    '/admin/users/:id',
    {
      config: { access: { permission: 'users.manage' } },
      schema: {
        params: idParams,
        body: updateUserRequestSchema,
        response: { 200: adminUserSchema },
      },
    },
    async (request) =>
      users.update(requirePrincipal(request), request.params.id, request.body, request),
  );

  app.post(
    '/admin/users/:id/deactivate',
    {
      config: { access: { permission: MANAGE } },
      schema: { params: idParams, response: { 200: adminUserSchema } },
    },
    async (request) =>
      users.setActive(requirePrincipal(request), request.params.id, false, request),
  );

  app.post(
    '/admin/users/:id/reactivate',
    {
      config: { access: { permission: MANAGE } },
      schema: { params: idParams, response: { 200: adminUserSchema } },
    },
    async (request) => users.setActive(requirePrincipal(request), request.params.id, true, request),
  );

  app.post(
    '/admin/users/:id/store-code',
    {
      config: { access: { permission: MANAGE } },
      schema: { params: idParams, response: { 200: storeCodeResponseSchema } },
    },
    async (request, reply) => {
      void reply.header('cache-control', 'no-store');
      return users.renewStoreCode(requirePrincipal(request), request.params.id, request);
    },
  );

  app.post(
    '/admin/users/:id/unlock',
    {
      config: { access: { permission: MANAGE } },
      schema: { params: idParams, response: noContent },
    },
    async (request, reply) => {
      await users.unlock(requirePrincipal(request), request.params.id, request);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/admin/users/:id/mfa-reset',
    {
      config: { access: { permission: 'users.manage' } },
      schema: { params: idParams, response: noContent },
    },
    async (request, reply) => {
      await users.resetMfa(requirePrincipal(request), request.params.id, request);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/admin/users/:id/activation',
    {
      config: { access: { permission: MANAGE } },
      schema: { params: idParams, response: noContent },
    },
    async (request, reply) => {
      await users.resendActivation(requirePrincipal(request), request.params.id, request);
      return reply.status(204).send(null);
    },
  );

  app.get(
    '/admin/permissions',
    {
      config: { access: { permission: 'admin' } },
      schema: { response: { 200: permissionMatrixSchema } },
    },
    async () => ({
      grants: (
        await prisma.permissionGrant.findMany({ orderBy: [{ role: 'asc' }, { permission: 'asc' }] })
      ).map(({ role, permission }) => ({ role, permission: permission as never })),
      locked: [...LOCKED_GRANTS],
    }),
  );

  app.put(
    '/admin/permissions',
    {
      config: { access: { permission: 'admin' } },
      schema: { body: permissionChangeSchema, response: noContent },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const { role, permission, granted } = request.body;
      if (
        !granted &&
        LOCKED_GRANTS.some((locked) => locked.role === role && locked.permission === permission)
      ) {
        throw new AppError('FORBIDDEN', 'Ce droit ne peut pas être retiré à ce profil.');
      }
      if (role === 'STORE' && permission.startsWith('users.')) {
        throw new AppError('FORBIDDEN', 'Un compte magasin ne peut pas gérer de comptes.');
      }
      if (granted) {
        await prisma.permissionGrant.upsert({
          where: { role_permission: { role, permission } },
          create: { role, permission },
          update: {},
        });
      } else {
        await prisma.permissionGrant.deleteMany({ where: { role, permission } });
      }
      await audit.record({
        action: granted ? 'permission.grant' : 'permission.revoke',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        resourceType: 'permission',
        resourceId: `${role}:${permission}`,
        request,
      });
      return reply.status(204).send(null);
    },
  );

  done();
};
