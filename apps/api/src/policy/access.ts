import { CORRELATION_ID_HEADER, PERMISSION_KEYS, type Permission } from '@portail/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from 'fastify';
import type { AuditService } from '../audit/audit-service.js';
import type { ActiveSession, SessionService } from '../auth/sessions.js';
import { safeEqual } from '../auth/crypto.js';
import { AppError } from '../errors.js';
import type { PrismaClient, SessionStage } from '../generated/prisma/client.js';
import { loadPrincipal } from './context.js';
import { canAny, type Principal } from './policy.js';

/**
 * Déclaration d'accès obligatoire sur chaque route (`config.access`). Le serveur refuse de démarrer
 * si une route n'en a pas : rien n'est accessible par oubli.
 * - `public` : sans session (santé, connexion, liens d'activation…).
 * - `authenticated` : toute session active ; `stages` élargit aux sessions en attente de MFA.
 * - `permission` : session active ET au moins une des permissions (docs/03).
 */
export type RouteAccess =
  | { public: true }
  | { authenticated: true; stages?: readonly SessionStage[] }
  | { permission: Permission | readonly Permission[] };

export interface AuditReadOption {
  /** Trace la lecture (docs/03 règle 8) : type de ressource et paramètre d'URL portant l'identifiant. */
  resourceType: string;
  idParam?: string;
}

export interface RequestAuth {
  session: ActiveSession;
  /** Présent dès que la route n'est pas publique et que la session est au stade ACTIVE. */
  principal: Principal | null;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess;
    auditRead?: AuditReadOption;
  }
  interface FastifyRequest {
    auth: RequestAuth | null;
  }
}

export interface RegisteredRoute {
  method: string;
  url: string;
  access: RouteAccess;
  /** Schéma du corps déclaré (Zod), pour les tests de robustesse (fuzzing). */
  bodySchema?: unknown;
}

export const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const KNOWN_PERMISSIONS = new Set<string>(PERMISSION_KEYS);

export function sessionCookieName(secure: boolean): string {
  // Le préfixe __Host- impose Secure, Path=/ et l'absence de Domain : réservé au HTTPS.
  return secure ? '__Host-portail_session' : 'portail_session';
}

export function requiredPermissions(access: RouteAccess): readonly Permission[] {
  if (!('permission' in access)) return [];
  return typeof access.permission === 'string' ? [access.permission] : access.permission;
}

function describeInvalidAccess(access: unknown): string | null {
  if (!access || typeof access !== 'object') return 'aucune déclaration d’accès (config.access)';
  if ('public' in access) return access.public === true ? null : 'public doit valoir true';
  if ('authenticated' in access)
    return access.authenticated === true ? null : 'authenticated doit valoir true';
  if ('permission' in access) {
    const list = requiredPermissions(access as RouteAccess);
    if (list.length === 0) return 'liste de permissions vide';
    const unknown = list.filter((permission) => !KNOWN_PERMISSIONS.has(permission));
    return unknown.length > 0 ? `permission inconnue : ${unknown.join(', ')}` : null;
  }
  return 'déclaration d’accès non reconnue';
}

export interface AccessDependencies {
  prisma: PrismaClient;
  sessions: SessionService;
  audit: AuditService;
  allowedOrigin: string;
  secureCookies: boolean;
}

/**
 * Point d'entrée unique de l'autorisation HTTP (CLAUDE.md : « le serveur décide »). Doit être
 * enregistré avant toute route.
 */
export function registerAccessControl(
  app: FastifyInstance,
  deps: AccessDependencies,
): RegisteredRoute[] {
  const collected: RouteOptions[] = [];
  const registry: RegisteredRoute[] = [];
  const cookieName = sessionCookieName(deps.secureCookies);

  app.decorateRequest('auth', null);

  app.addHook('onRoute', (routeOptions) => {
    collected.push(routeOptions);
  });

  app.addHook('onReady', () => {
    const problems: string[] = [];
    for (const route of collected) {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      const access = route.config?.access;
      const problem = describeInvalidAccess(access);
      if (!access || problem) {
        problems.push(`${methods.join(',')} ${route.url} : ${problem ?? 'déclaration absente'}`);
        continue;
      }
      for (const method of methods)
        registry.push({ method, url: route.url, access, bodySchema: route.schema?.body });
    }
    if (problems.length > 0) {
      return Promise.reject(
        new Error(`Routes sans déclaration d'accès valide :\n  - ${problems.join('\n  - ')}`),
      );
    }
    return Promise.resolve();
  });

  app.addHook('onRequest', async (request, reply) => {
    const access = request.routeOptions.config.access;
    // Gestionnaire « route introuvable » : pas de déclaration, rien à protéger.
    if (!access) return;

    if (!SAFE_METHODS.has(request.method)) checkOrigin(request, deps.allowedOrigin);

    const token = request.cookies[cookieName];
    const session = token ? await deps.sessions.find(token) : null;
    if (token && !session) clearSessionCookie(reply, cookieName, deps.secureCookies);
    request.auth = session ? { session, principal: null } : null;

    if ('public' in access) return;

    if (!session) throw new AppError('UNAUTHENTICATED');

    const allowedStages: readonly SessionStage[] =
      'authenticated' in access ? (access.stages ?? ['ACTIVE']) : ['ACTIVE'];
    if (!allowedStages.includes(session.stage)) throw new AppError('MFA_REQUIRED');

    if (!SAFE_METHODS.has(request.method)) {
      const sent = request.headers[CSRF_HEADER];
      if (typeof sent !== 'string' || !safeEqual(sent, session.csrfToken)) {
        throw new AppError('CSRF_INVALID');
      }
    }

    if (session.stage !== 'ACTIVE') return;
    const principal = await loadPrincipal(deps.prisma, session.user);
    request.auth = { session, principal };

    const needed = requiredPermissions(access);
    if (needed.length > 0 && !canAny(principal, needed)) {
      await deps.audit.recordSafely({
        action: 'access.denied',
        outcome: 'DENIED',
        actor: { userId: principal.userId, login: principal.login },
        request,
        metadata: { method: request.method, route: request.routeOptions.url, needed },
      });
      throw new AppError('FORBIDDEN');
    }
  });

  // Lecture tracée AVANT l'envoi (docs/03 règle 8) : si la trace ne peut pas être écrite, la
  // donnée n'est pas transmise (l'erreur remonte au gestionnaire d'erreurs).
  app.addHook('onSend', async (request, reply, payload) => {
    const option = request.routeOptions.config.auditRead;
    const principal = request.auth?.principal;
    if (!option || !principal || reply.statusCode >= 400) return payload;
    const params = request.params as Record<string, string | undefined>;
    const resourceId = option.idParam ? params[option.idParam] : undefined;
    await deps.audit.record({
      action: 'read',
      outcome: 'SUCCESS',
      actor: { userId: principal.userId, login: principal.login },
      resourceType: option.resourceType,
      ...(resourceId ? { resourceId } : {}),
      request,
      metadata: {
        route: request.routeOptions.url,
        correlationId: reply.getHeader(CORRELATION_ID_HEADER),
      },
    });
    return payload;
  });

  return registry;
}

/**
 * Défense CSRF complémentaire : une requête qui modifie des données et vient d'une autre origine
 * est refusée (les navigateurs envoient toujours Origin sur ces requêtes).
 */
function checkOrigin(request: FastifyRequest, allowedOrigin: string): void {
  const origin = request.headers.origin;
  if (origin !== undefined && origin !== allowedOrigin) throw new AppError('CSRF_INVALID');
}

export function clearSessionCookie(reply: FastifyReply, name: string, secure: boolean): void {
  void reply.clearCookie(name, { path: '/', httpOnly: true, secure, sameSite: 'lax' });
}

export function setSessionCookie(
  reply: FastifyReply,
  name: string,
  token: string,
  expiresAt: Date,
  secure: boolean,
): void {
  void reply.setCookie(name, token, {
    path: '/',
    httpOnly: true,
    secure,
    sameSite: 'lax',
    expires: expiresAt,
  });
}
