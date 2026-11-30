import type { Prisma } from '../generated/prisma/client.js';

/**
 * Numéro lisible « PRÉFIXE-AA-00001 », séquence par type et par année (docs/02) : l'incrément est
 * fait par la base en une seule instruction, donc sans doublon même sous concurrence.
 */
export async function nextNumber(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  prefix: string,
  year: number,
  digits = 5,
): Promise<string> {
  const key = `${prefix}-${String(year)}`;
  const [row] = await tx.$queryRaw<[{ value: number }]>`
    INSERT INTO "NumberCounter" ("key", "value") VALUES (${key}, 1)
    ON CONFLICT ("key") DO UPDATE SET "value" = "NumberCounter"."value" + 1
    RETURNING "value"`;
  return `${prefix}-${String(year % 100).padStart(2, '0')}-${String(row.value).padStart(digits, '0')}`;
}

/** Date du jour à Paris (AAAA-MM-JJ) : référence des règles « pas dans le futur » et des retards. */
export function todayInParis(now = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
}

export function isoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function dayDate(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}
