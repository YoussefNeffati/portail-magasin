import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env.js';
import { AppError } from '../errors.js';

/**
 * Limites de l'API (phase 8, tâche 5) : une seule source pour les plafonds de liste, les
 * délais et la limitation de débit par catégorie de route.
 */

/** Plafond d'une liste sans pagination (référentiels, contenus) : au-delà, filtrer. */
export const LIST_CAP = 2000;

/** Délai maximal de traitement d'une requête (exports compris), en millisecondes. */
export const REQUEST_TIMEOUT_MS = 120_000;

export type RateCategory = 'auth' | 'upload' | 'export' | 'search' | 'write' | 'read';

/** Requêtes autorisées par minute et par clé (utilisateur connecté, sinon adresse IP). */
export const RATE_PER_MINUTE: Readonly<Record<RateCategory, number>> = {
  // Par adresse IP : les magasins peuvent sortir par une passerelle commune (rush du matin).
  // La force brute reste bloquée par la limitation des échecs, en base (auth/throttle.ts).
  auth: 300,
  upload: 30,
  export: 20,
  search: 60,
  write: 120,
  read: 600,
};

/** Catégorie d'une route ; null : jamais limitée (sondes de santé). */
export function rateCategory(method: string, url: string): RateCategory | null {
  if (url === '/health' || url === '/ready') return null;
  if (url.startsWith('/auth/') && method !== 'GET') return 'auth';
  if (
    method === 'POST' &&
    (url.endsWith('/attachments') || url === '/documents' || url.endsWith('/preview'))
  )
    return 'upload';
  if (url.startsWith('/exports/') || /\.(pdf|xlsx|csv)$/.test(url) || url.endsWith('/download'))
    return 'export';
  if (url === '/search') return 'search';
  return method === 'GET' || method === 'HEAD' ? 'read' : 'write';
}

/**
 * Clé de limitation : l'utilisateur authentifié (les utilisateurs du siège partagent souvent une
 * adresse IP), sinon l'adresse IP. Le contrôle d'accès s'exécute avant : la session est validée.
 */
function keyOf(request: FastifyRequest): string {
  const userId = request.auth?.session.user.id;
  return userId ? `user:${userId}` : `ip:${request.ip}`;
}

/**
 * Limitation de débit par catégorie (mémoire de l'instance). Elle complète l'anti-force brute de
 * la connexion, stocké en base. Désactivable pour les tests unitaires (RATE_LIMITS=off).
 */
export async function registerRateLimits(app: FastifyInstance, config: AppConfig): Promise<void> {
  if (config.RATE_LIMITS === 'off') return;
  app.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const category = rateCategory(methods[0] ?? 'GET', route.url);
    route.config = {
      ...route.config,
      rateLimit: category ? { max: RATE_PER_MINUTE[category], timeWindow: 60_000 } : false,
    };
  });
  await app.register(rateLimit, {
    global: true,
    keyGenerator: keyOf,
    errorResponseBuilder: () =>
      new AppError('RATE_LIMITED', 'Trop de requêtes en peu de temps. Réessayez dans une minute.'),
  });
}
