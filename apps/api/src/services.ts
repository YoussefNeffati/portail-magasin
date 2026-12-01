import type { FastifyBaseLogger } from 'fastify';
import type { Adapters } from './adapters/index.js';
import { AuditService } from './audit/audit-service.js';
import { AuthService } from './auth/auth-service.js';
import { SecretBox } from './auth/crypto.js';
import { SessionService } from './auth/sessions.js';
import { LoginThrottleService } from './auth/throttle.js';
import type { AppConfig } from './config/env.js';
import type { PrismaClient } from './generated/prisma/client.js';
import { MailOutboxService } from './mail/outbox.js';
import { NotificationService } from './notifications/notification-service.js';
import { AlertService } from './observability/alerts.js';
import { Metrics } from './observability/metrics.js';
import { sessionCookieName } from './policy/access.js';
import { SettingsService } from './settings/settings-service.js';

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
  settings: SettingsService;
  outbox: MailOutboxService;
  notifications: NotificationService;
  cookie: { name: string; secure: boolean };
  metrics: Metrics;
  alerts: AlertService;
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
  const settings = new SettingsService(prisma);
  const outbox = new MailOutboxService(prisma, adapters.mail, adapters.storage, logger);
  const notifications = new NotificationService(prisma, outbox, config.APP_BASE_URL);
  const metrics = new Metrics();
  const alerts = new AlertService({
    prisma,
    mail: adapters.mail,
    settings,
    audit,
    metrics,
    config,
    logger,
  });
  return {
    config,
    prisma,
    adapters,
    audit,
    sessions,
    throttle,
    secrets,
    auth,
    settings,
    outbox,
    notifications,
    cookie: { name: sessionCookieName(secure), secure },
    metrics,
    alerts,
  };
}
