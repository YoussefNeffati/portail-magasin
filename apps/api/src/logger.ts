import { pino, type Logger, type LoggerOptions } from 'pino';
import type { AppConfig } from './config/env.js';

/**
 * Chemins masqués dans les logs : jamais de mot de passe, de code d'accès, de jeton ni de cookie.
 * Compléter cette liste à chaque nouveau champ sensible.
 */
export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.code',
  '*.token',
  '*.secret',
];

/** Chemin seul : la requête (« ?token=… », « ?q=<nom> ») n'est jamais journalisée. */
export function pathOnly(url: string | undefined): string | undefined {
  return url?.split('?')[0];
}

interface LoggedRequest {
  id?: unknown;
  method?: unknown;
  url?: string;
  routeOptions?: { url?: string };
}

interface LoggedError {
  name?: string;
  code?: unknown;
  message?: string;
  stack?: string;
}

/** Code technique d'erreur : identifiant court (P2002, ECONNREFUSED, 23505), jamais une valeur. */
function errorCodeOf(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code);
}

/**
 * Sérialiseurs des journaux (revue de sécurité 2026-12, LOG-1 et LOG-2) : la requête est réduite
 * à sa méthode, son chemin et sa route ; une erreur Prisma ne journalise ni son message ni sa pile,
 * qui peuvent reprendre les valeurs de la requête SQL (adresses, noms).
 */
export const LOG_SERIALIZERS = {
  req(request: LoggedRequest) {
    return {
      method: request.method,
      url: pathOnly(request.url),
      route: request.routeOptions?.url,
      correlationId: request.id,
    };
  },
  err(error: LoggedError) {
    const fromDatabase = error.name?.startsWith('PrismaClient') === true;
    return {
      type: error.name,
      code: error.code,
      // « *.code » est masqué (codes d'accès) : le code technique d'erreur (P1000, ECONNREFUSED…)
      // reste lisible sous ce nom, seulement s'il a la forme d'un identifiant.
      ...(errorCodeOf(error.code) ? { errorCode: error.code } : {}),
      message: fromDatabase ? '[message de la base masqué]' : error.message,
      ...(fromDatabase ? {} : { stack: error.stack }),
    };
  },
};

/** Options communes à tous les journaux du portail (serveur, tests). */
export function baseLoggerOptions(): LoggerOptions {
  return {
    redact: { paths: REDACTED_PATHS, censor: '[masqué]' },
    serializers: LOG_SERIALIZERS,
  };
}

export function loggerOptions(config: AppConfig): LoggerOptions {
  return {
    ...baseLoggerOptions(),
    level: config.LOG_LEVEL,
    ...(config.NODE_ENV === 'development'
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
      : {}),
  };
}

export function createLogger(config: AppConfig): Logger {
  return pino(loggerOptions(config));
}
