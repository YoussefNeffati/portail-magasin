import {
  interventionSettingsSchema,
  type InterventionService,
  type InterventionSettings,
} from '@portail/shared';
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
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: [mailboxKey(service, legalEntityId), 'mail.noReply'] } },
    });
    const value = (key: string) => {
      const found = rows.find((row) => row.key === key)?.value;
      return typeof found === 'string' && found ? found : null;
    };
    return value(mailboxKey(service, legalEntityId)) ?? value('mail.noReply');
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
}
