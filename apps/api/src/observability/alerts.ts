import type { FastifyBaseLogger } from 'fastify';
import type { MailProvider } from '../adapters/mail/mail-provider.js';
import type { AuditService } from '../audit/audit-service.js';
import type { AppConfig } from '../config/env.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { SettingsService } from '../settings/settings-service.js';
import type { Metrics } from './metrics.js';

export const ALERT_RULES = [
  'SERVER_ERRORS',
  'MAIL_FAILURES',
  'QUEUE_DELAY',
  'LOGIN_FAILURES',
  'TEST',
] as const;
export type AlertRule = (typeof ALERT_RULES)[number];

const LAST_SENT_KEY = 'ops.alerts.lastSent';
/** Une même alerte n'est renvoyée qu'après ce délai (pas de rafale de mails). */
export const ALERT_COOLDOWN_MS = 60 * 60_000;

export interface Alert {
  rule: AlertRule;
  title: string;
  /** Constat chiffré, sans aucune donnée personnelle. */
  detail: string;
  /** Section du runbook à suivre. */
  runbook: string;
}

export interface OpsState {
  failedMailsLastHour: number;
  oldestPendingMailMinutes: number;
}

/**
 * Alertes d'exploitation (phase 8, tâche 7) : erreurs 5xx, échecs d'envoi de mail, file en
 * retard, échecs de connexion anormaux. Le mail d'alerte part **directement** par l'adaptateur
 * (pas par la file, qui peut être la cause de l'incident) et l'alerte est aussi journalisée en
 * niveau « error » pour la supervision (Application Insights).
 */
export class AlertService {
  constructor(
    private readonly deps: {
      prisma: PrismaClient;
      mail: MailProvider;
      settings: SettingsService;
      audit: AuditService;
      metrics: Metrics;
      config: AppConfig;
      logger: FastifyBaseLogger;
    },
  ) {}

  async opsState(now = new Date()): Promise<OpsState> {
    const { prisma } = this.deps;
    const [failed, oldest] = await Promise.all([
      prisma.mailOutbox.count({
        where: { status: 'FAILED', createdAt: { gte: new Date(now.getTime() - 3_600_000) } },
      }),
      prisma.mailOutbox.findFirst({
        where: { status: { in: ['PENDING', 'SENDING'] }, nextAttemptAt: { lte: now } },
        orderBy: { nextAttemptAt: 'asc' },
        select: { nextAttemptAt: true },
      }),
    ]);
    return {
      failedMailsLastHour: failed,
      oldestPendingMailMinutes: oldest
        ? Math.floor((now.getTime() - oldest.nextAttemptAt.getTime()) / 60_000)
        : 0,
    };
  }

  /** Règles déclenchées à cet instant. */
  async detect(now = new Date()): Promise<Alert[]> {
    const { metrics, config } = this.deps;
    const alerts: Alert[] = [];
    const errors = metrics.serverErrorsSince(now.getTime() - 5 * 60_000);
    if (errors >= config.ALERT_SERVER_ERRORS)
      alerts.push({
        rule: 'SERVER_ERRORS',
        title: 'Erreurs serveur (5xx) en hausse',
        detail: `${String(errors)} erreur(s) 5xx en 5 minutes (seuil ${String(config.ALERT_SERVER_ERRORS)}).`,
        runbook: 'Service indisponible ou dégradé',
      });
    const state = await this.opsState(now);
    if (state.failedMailsLastHour > 0)
      alerts.push({
        rule: 'MAIL_FAILURES',
        title: 'Échecs d’envoi de mail',
        detail: `${String(state.failedMailsLastHour)} mail(s) définitivement en échec dans l’heure.`,
        runbook: 'Mails bloqués',
      });
    if (state.oldestPendingMailMinutes >= config.ALERT_QUEUE_DELAY_MINUTES)
      alerts.push({
        rule: 'QUEUE_DELAY',
        title: 'File des mails en retard',
        detail: `Le plus ancien mail attend depuis ${String(state.oldestPendingMailMinutes)} min (seuil ${String(config.ALERT_QUEUE_DELAY_MINUTES)}).`,
        runbook: 'Mails bloqués',
      });
    const failures = metrics.loginFailuresSince(now.getTime() - 15 * 60_000);
    if (failures >= config.ALERT_LOGIN_FAILURES)
      alerts.push({
        rule: 'LOGIN_FAILURES',
        title: 'Échecs de connexion anormaux',
        detail: `${String(failures)} échec(s) de connexion en 15 minutes (seuil ${String(config.ALERT_LOGIN_FAILURES)}).`,
        runbook: 'Compte ou mot de passe magasin compromis',
      });
    return alerts;
  }

  /** Évalue les règles et envoie les alertes nouvelles (délai de répétition d'une heure). */
  async evaluate(now = new Date()): Promise<Alert[]> {
    const fired = await this.detect(now);
    if (fired.length === 0) return [];
    const lastSent = ((await this.deps.settings.getJson(LAST_SENT_KEY)) ?? {}) as Record<
      string,
      string
    >;
    const fresh = fired.filter((alert) => {
      const previous = lastSent[alert.rule];
      return !previous || now.getTime() - Date.parse(previous) >= ALERT_COOLDOWN_MS;
    });
    for (const alert of fresh) await this.send(alert, now);
    if (fresh.length > 0)
      await this.deps.settings.setJson(
        LAST_SENT_KEY,
        {
          ...lastSent,
          ...Object.fromEntries(fresh.map((alert) => [alert.rule, now.toISOString()])),
        },
        null,
      );
    return fresh;
  }

  /** Destinataires : OPS_ALERT_EMAILS, sinon les administrateurs actifs. */
  private async recipients(): Promise<string[]> {
    const configured = this.deps.config.OPS_ALERT_EMAILS;
    if (configured)
      return configured
        .split(',')
        .map((email) => email.trim())
        .filter(Boolean);
    const admins = await this.deps.prisma.user.findMany({
      where: { role: 'ADMIN', kind: 'PERSON', isActive: true },
      select: { login: true },
      take: 20,
    });
    return admins.map((admin) => admin.login);
  }

  async send(alert: Alert, now = new Date()): Promise<void> {
    const { mail, logger, audit, config } = this.deps;
    logger.error({ alert: { rule: alert.rule, detail: alert.detail } }, `ALERTE : ${alert.title}`);
    const to = await this.recipients();
    try {
      if (to.length > 0)
        await mail.send({
          sender: 'noreply',
          to,
          subject: `[Portail magasin] ALERTE – ${alert.title}`,
          text: [
            alert.detail,
            `Détectée le ${now.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}.`,
            `Procédure : docs/exploitation/runbook.md, section « ${alert.runbook} ».`,
            `Supervision : ${config.APP_BASE_URL}`,
          ].join('\n'),
        });
    } catch (error) {
      // L'alerte reste dans les journaux (niveau error) même si le mail ne part pas.
      logger.error({ err: error, alert: { rule: alert.rule } }, 'Mail d’alerte non envoyé');
    }
    await audit.recordSafely({
      action: 'ops.alert',
      outcome: 'SUCCESS',
      metadata: { rule: alert.rule, recipients: to.length },
    });
  }
}
