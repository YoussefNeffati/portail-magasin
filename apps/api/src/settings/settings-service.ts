import {
  alertRuleSchema,
  auditSettingsSchema,
  misconductSchema,
  type AlertRule,
  type Misconduct,
  interventionSettingsSchema,
  type AuditSettings,
  type InterventionService,
  type InterventionSettings,
} from '@portail/shared';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

type Db = PrismaClient | Prisma.TransactionClient;

/** Valeurs de repli si une ligne manque (la migration de données les charge normalement). */
const DEFAULTS: InterventionSettings = {
  blockThreshold: 5,
  paymentStep2ThresholdCents: null,
  photoMaxBytes: 2_000_000,
  breakdownTypes: { TECHNICAL: ['Autre'], IT: ['Autre'], LEGAL_COOWNERSHIP: ['Autre'] },
};

const KEYS = {
  blockThreshold: 'interventions.blockThreshold',
  paymentStep2ThresholdCents: 'interventions.paymentStep2ThresholdCents',
  photoMaxBytes: 'interventions.photoMaxBytes',
  breakdownTypes: 'interventions.breakdownTypes',
} as const satisfies Record<keyof InterventionSettings, string>;

const SERVICE_SENDER = { TECHNICAL: 'technical', IT: 'it', LEGAL_COOWNERSHIP: 'legal' } as const;

export function mailboxKey(service: InterventionService, legalEntityId: string): string {
  return `mail.mailbox.${SERVICE_SENDER[service]}@${legalEntityId}`;
}

const AUDIT_DEFAULTS: AuditSettings = {
  thresholds: { satisfactoryMinBp: 9_000, toImproveMinBp: 7_000 },
  storeSeesActionPlans: false,
};

export function legalRecipientsKey(legalEntityId: string): string {
  return `legal.recipients@${legalEntityId}`;
}

export function hrRecipientsKey(legalEntityId: string): string {
  return `hr.recipients@${legalEntityId}`;
}

export interface HrNotifySettings {
  hrService: boolean;
  hrOfficer: boolean;
  store: boolean;
  regionalManager: boolean;
  regionalDirector: boolean;
}

export function financeMailboxKey(legalEntityId: string): string {
  return `mail.mailbox.finance@${legalEntityId}`;
}

export function financeRecipientsKey(legalEntityId: string): string {
  return `finance.discrepancy.recipients@${legalEntityId}`;
}

/** Paramètres en base (docs/01, « configuration en base, pas en dur »), éditables par l'administrateur. */
export class SettingsService {
  constructor(private readonly prisma: PrismaClient) {}

  async interventions(db: Db = this.prisma): Promise<InterventionSettings> {
    const rows = await db.setting.findMany({ where: { key: { in: Object.values(KEYS) } } });
    const byKey = new Map(rows.map((row) => [row.key, row.value]));
    const raw = Object.fromEntries(
      (Object.keys(KEYS) as (keyof InterventionSettings)[]).map((name) => [
        name,
        byKey.has(KEYS[name]) ? byKey.get(KEYS[name]) : DEFAULTS[name],
      ]),
    );
    const parsed = interventionSettingsSchema.safeParse(raw);
    return parsed.success ? parsed.data : DEFAULTS;
  }

  async saveInterventions(value: InterventionSettings, userId: string): Promise<void> {
    await this.prisma.$transaction(
      (Object.keys(KEYS) as (keyof InterventionSettings)[]).map((name) =>
        this.prisma.setting.upsert({
          where: { key: KEYS[name] },
          create: {
            key: KEYS[name],
            value: value[name] as Prisma.InputJsonValue,
            updatedById: userId,
          },
          update: { value: value[name] as Prisma.InputJsonValue, updatedById: userId },
        }),
      ),
    );
  }

  /**
   * Adresse d'expédition d'un service pour une entité (F2) ; à défaut l'adresse sans réponse ; à
   * défaut null (l'adaptateur de mail choisit alors son expéditeur par défaut).
   */
  async mailbox(service: InterventionService, legalEntityId: string): Promise<string | null> {
    return this.senderAddress(mailboxKey(service, legalEntityId));
  }

  /** Boîte d'envoi du service Flux financier pour une entité (F2), à défaut l'adresse sans réponse. */
  async financeMailbox(legalEntityId: string): Promise<string | null> {
    return this.senderAddress(financeMailboxKey(legalEntityId));
  }

  private async senderAddress(key: string): Promise<string | null> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: [key, 'mail.noReply'] } },
    });
    const value = (key: string) => {
      const found = rows.find((row) => row.key === key)?.value;
      return typeof found === 'string' && found ? found : null;
    };
    return value(key) ?? value('mail.noReply');
  }

  async allMailboxes(): Promise<{ key: string; value: string | null }[]> {
    const rows = await this.prisma.setting.findMany({ where: { key: { startsWith: 'mail.' } } });
    return rows.map((row) => ({
      key: row.key,
      value: typeof row.value === 'string' ? row.value : null,
    }));
  }

  async setString(key: string, value: string | null, userId: string): Promise<void> {
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: value as Prisma.InputJsonValue, updatedById: userId },
      update: { value: value as Prisma.InputJsonValue, updatedById: userId },
    });
  }

  async getJson(key: string, db: Db = this.prisma): Promise<unknown> {
    return (await db.setting.findUnique({ where: { key } }))?.value ?? null;
  }

  async setJson(
    key: string,
    value: unknown,
    userId: string | null,
    db: Db = this.prisma,
  ): Promise<void> {
    const json = value as Prisma.InputJsonValue;
    await db.setting.upsert({
      where: { key },
      create: { key, value: json, updatedById: userId },
      update: { value: json, updatedById: userId },
    });
  }

  /** Destinataires « Flux financier » d'une entité, et copie MR/DR (F2, D1). */
  async discrepancyRouting(
    legalEntityId: string,
    db: Db = this.prisma,
  ): Promise<{ recipients: string[]; copyRegionalManagers: boolean }> {
    const [recipients, copy] = await Promise.all([
      this.getJson(financeRecipientsKey(legalEntityId), db),
      this.getJson('finance.discrepancy.copyRegionalManagers', db),
    ]);
    return {
      recipients: Array.isArray(recipients)
        ? recipients.filter((item): item is string => typeof item === 'string' && item !== '')
        : [],
      copyRegionalManagers: copy !== false,
    };
  }

  async auditSettings(db: Db = this.prisma): Promise<AuditSettings> {
    const [thresholds, storeSeesActionPlans] = await Promise.all([
      this.getJson('finance.audit.thresholds', db),
      this.getJson('finance.audit.storeSeesActionPlans', db),
    ]);
    const parsed = auditSettingsSchema.safeParse({ thresholds, storeSeesActionPlans });
    return parsed.success ? parsed.data : AUDIT_DEFAULTS;
  }

  /** Manquements (liste codée éditable, docs/04). */
  async misconducts(db: Db = this.prisma): Promise<Misconduct[]> {
    const parsed = z.array(misconductSchema).safeParse(await this.getJson('hr.misconducts', db));
    return parsed.success ? parsed.data : [];
  }

  /** Règles d'alerte de délai (E2) : lues en configuration, aucune n'est écrite dans le code. */
  async alertRules(db: Db = this.prisma): Promise<AlertRule[]> {
    const parsed = z.array(alertRuleSchema).safeParse(await this.getJson('hr.alertRules', db));
    return parsed.success ? parsed.data : [];
  }

  async hrNumber(
    key: string,
    fallback: number | null,
    db: Db = this.prisma,
  ): Promise<number | null> {
    const value = await this.getJson(key, db);
    return typeof value === 'number' && Number.isInteger(value) ? value : fallback;
  }

  async hrNotify(db: Db = this.prisma): Promise<HrNotifySettings> {
    const value = await this.getJson('hr.notify', db);
    const all = {
      hrService: true,
      hrOfficer: true,
      store: true,
      regionalManager: true,
      regionalDirector: true,
    };
    if (!value || typeof value !== 'object') return all;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(all).map((key) => [key, record[key] !== false]),
    ) as unknown as HrNotifySettings;
  }

  async hrRecipients(legalEntityId: string, db: Db = this.prisma): Promise<string[]> {
    const value = await this.getJson(hrRecipientsKey(legalEntityId), db);
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item !== '')
      : [];
  }

  async legalRecipients(legalEntityId: string, db: Db = this.prisma): Promise<string[]> {
    const value = await this.getJson(legalRecipientsKey(legalEntityId), db);
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item !== '')
      : [];
  }
}
