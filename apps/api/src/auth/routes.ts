import {
  backupCodesResponseSchema,
  loginRequestSchema,
  loginResponseSchema,
  mfaCodeRequestSchema,
  mfaEnrollmentResponseSchema,
  passwordChangeRequestSchema,
  passwordResetRequestSchema,
  sessionResponseSchema,
  tokenPasswordRequestSchema,
} from '@portail/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppServices } from '../services.js';
import { AppError } from '../errors.js';
import { clearSessionCookie, setSessionCookie } from '../policy/access.js';
import { loadPrincipal } from '../policy/context.js';
import { isMfaRequired } from './auth-service.js';
import { APP_VERSION } from '../version.js';
import type { SessionClient } from './sessions.js';

const PENDING_STAGES = ['MFA_REQUIRED', 'MFA_ENROLLMENT_REQUIRED', 'ACTIVE'] as const;
const noContent = { 204: z.null() };

function clientOf(request: FastifyRequest): SessionClient {
  return { ip: request.ip, userAgent: request.headers['user-agent'] ?? '' };
}

function requireSession(request: FastifyRequest) {
  const session = request.auth?.session;
  if (!session) throw new AppError('UNAUTHENTICATED');
  return session;
}

/** Connexion, session, double authentification, liens et mots de passe (docs/05). */
export const authRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const { auth, sessions, audit, prisma, config, cookie } = services;

  const writeCookie = (reply: FastifyReply, session: { token: string; expiresAt: Date }) => {
    setSessionCookie(reply, cookie.name, session.token, session.expiresAt, cookie.secure);
  };

  app.get(
    '/auth/session',
    { config: { access: { public: true } }, schema: { response: { 200: sessionResponseSchema } } },
    async (request, reply) => {
      void reply.header('cache-control', 'no-store');
      const session = request.auth?.session;
      if (!session) return { authenticated: false as const, environment: config.APP_ENVIRONMENT };
      const { user } = session;
      const principal = session.stage === 'ACTIVE' ? await loadPrincipal(prisma, user) : null;
      const entityCount = await prisma.userEntityAccess.count({ where: { userId: user.id } });
      return {
        authenticated: true as const,
        environment: config.APP_ENVIRONMENT,
        version: APP_VERSION,
        stage: session.stage,
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt.toISOString(),
        user: {
          id: user.id,
          kind: user.kind,
          role: user.role,
          login: user.login,
          firstName: user.firstName,
          lastName: user.lastName,
          mfaEnabled: user.mfaEnabledAt !== null,
          mfaRequired: isMfaRequired(config, user, entityCount),
        },
        permissions: principal ? [...principal.permissions].sort() : [],
        spaces: principal ? [...principal.spaces] : [],
      };
    },
  );

  app.post(
    '/auth/login',
    {
      config: { access: { public: true } },
      schema: { body: loginRequestSchema, response: { 200: loginResponseSchema } },
    },
    async (request, reply) => {
      const result = await auth.login(
        request.body.identifier,
        request.body.secret,
        clientOf(request),
        request,
        request.auth?.session.id,
      );
      writeCookie(reply, result);
      return { stage: result.stage };
    },
  );

  app.post(
    '/auth/logout',
    {
      config: { access: { authenticated: true, stages: PENDING_STAGES } },
      schema: { response: noContent },
    },
    async (request, reply) => {
      const session = requireSession(request);
      await sessions.revoke(session.id);
      await audit.record({
        action: 'auth.logout',
        outcome: 'SUCCESS',
        actor: { userId: session.user.id, login: session.user.login },
        request,
      });
      clearSessionCookie(reply, cookie.name, cookie.secure);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/auth/logout-all',
    { config: { access: { authenticated: true } }, schema: { response: noContent } },
    async (request, reply) => {
      const session = requireSession(request);
      const closed = await sessions.revokeAllForUser(session.user.id);
      await audit.record({
        action: 'auth.logout_all',
        outcome: 'SUCCESS',
        actor: { userId: session.user.id, login: session.user.login },
        request,
        metadata: { closedSessions: closed },
      });
      clearSessionCookie(reply, cookie.name, cookie.secure);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/auth/mfa/verify',
    {
      config: { access: { authenticated: true, stages: ['MFA_REQUIRED'] } },
      schema: { body: mfaCodeRequestSchema, response: { 200: loginResponseSchema } },
    },
    async (request, reply) => {
      const session = requireSession(request);
      const promoted = await auth.verifyMfa(
        session.user,
        request.body.code,
        session.id,
        clientOf(request),
        request,
      );
      writeCookie(reply, promoted);
      return { stage: 'ACTIVE' as const };
    },
  );

  app.post(
    '/auth/mfa/enrollment',
    {
      config: { access: { authenticated: true, stages: ['MFA_ENROLLMENT_REQUIRED', 'ACTIVE'] } },
      schema: { response: { 200: mfaEnrollmentResponseSchema } },
    },
    async (request, reply) => {
      void reply.header('cache-control', 'no-store');
      return auth.startMfaEnrollment(requireSession(request).user, request);
    },
  );

  app.post(
    '/auth/mfa/enrollment/confirm',
    {
      config: { access: { authenticated: true, stages: ['MFA_ENROLLMENT_REQUIRED', 'ACTIVE'] } },
      schema: { body: mfaCodeRequestSchema, response: { 200: backupCodesResponseSchema } },
    },
    async (request, reply) => {
      void reply.header('cache-control', 'no-store');
      const session = requireSession(request);
      const result = await auth.confirmMfaEnrollment(
        session.user,
        request.body.code,
        session.id,
        session.stage,
        clientOf(request),
        request,
      );
      if (result.session) writeCookie(reply, result.session);
      return { backupCodes: result.backupCodes };
    },
  );

  app.post(
    '/auth/activate',
    {
      config: { access: { public: true } },
      schema: { body: tokenPasswordRequestSchema, response: noContent },
    },
    async (request, reply) => {
      await auth.setPasswordWithToken(
        request.body.token,
        'ACTIVATION',
        request.body.password,
        request,
      );
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/auth/password-reset/request',
    {
      config: { access: { public: true } },
      schema: {
        body: passwordResetRequestSchema,
        response: { 202: z.object({ message: z.string() }) },
      },
    },
    async (request, reply) => {
      await auth.requestPasswordReset(request.body.identifier, request.ip, request);
      return reply.status(202).send({
        message:
          'Si un compte correspond à cet identifiant, un lien de réinitialisation vient d’être envoyé à son adresse e-mail (celle du magasin pour un compte magasin).',
      });
    },
  );

  app.post(
    '/auth/password-reset/confirm',
    {
      config: { access: { public: true } },
      schema: { body: tokenPasswordRequestSchema, response: noContent },
    },
    async (request, reply) => {
      await auth.setPasswordWithToken(
        request.body.token,
        'PASSWORD_RESET',
        request.body.password,
        request,
      );
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/auth/password',
    {
      config: { access: { authenticated: true } },
      schema: { body: passwordChangeRequestSchema, response: noContent },
    },
    async (request, reply) => {
      const session = requireSession(request);
      await auth.changePassword(
        session.user,
        request.body.currentPassword,
        request.body.newPassword,
        session.id,
        request,
      );
      return reply.status(204).send(null);
    },
  );

  done();
};
