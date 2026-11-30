import type { FastifyBaseLogger } from 'fastify';
import type { Adapters } from './adapters/index.js';
import { AuditService } from './audit/audit-service.js';
import { AuthService } from './auth/auth-service.js';
import { SecretBox } from './auth/crypto.js';
import { SessionService } from './auth/sessions.js';
import { LoginThrottleService } from './auth/throttle.js';
import type { AppConfig } from './config/env.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { sessionCookieName } from './policy/access.js';

/** Services partagés par les modules, construits une fois au démarrage. */
export interface AppServices {
  config: AppConfig;
  prisma: PrismaClient;
  adapters: Adapters;
  audit: AuditService;
  sessions: SessionService;
  throttle: LoginThrottleService;
  secrets: SecretBox;
  auth: AuthService;
  cookie: { name: string; secure: boolean };
}

export function createServices(
  config: AppConfig,
  prisma: PrismaClient,
  adapters: Adapters,
  logger: FastifyBaseLogger,
): AppServices {
  const secure = config.APP_BASE_URL.startsWith('https://');
  const audit = new AuditService(prisma, logger);
  const sessions = new SessionService(prisma, config);
  const throttle = new LoginThrottleService(prisma, config);
  const secrets = new SecretBox(config.AUTH_SECRET_KEY);
  const auth = new AuthService({ prisma, config, adapters, sessions, throttle, audit, secrets });
  return {
    config,
    prisma,
    adapters,
    audit,
    sessions,
    throttle,
    secrets,
    auth,
    cookie: { name: sessionCookieName(secure), secure },
  };
}
