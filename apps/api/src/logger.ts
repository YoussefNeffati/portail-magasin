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

export function loggerOptions(config: AppConfig): LoggerOptions {
  return {
    level: config.LOG_LEVEL,
    redact: { paths: REDACTED_PATHS, censor: '[masqué]' },
    ...(config.NODE_ENV === 'development'
      ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss' } } }
      : {}),
  };
}

export function createLogger(config: AppConfig): Logger {
  return pino(loggerOptions(config));
}
