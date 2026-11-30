import type { InterventionStatus } from '@portail/shared';

/** Famille de couleur d'un stade (pré-demande, en cours, terminée, arrêtée). */
export function statusTone(
  status: InterventionStatus,
): 'pending' | 'progress' | 'done' | 'stopped' {
  if (status === 'NEW' || status === 'TO_CLARIFY') return 'pending';
  if (status === 'REFUSED' || status === 'CANCELLED' || status === 'STANDBY') return 'stopped';
  if (status.startsWith('DONE')) return 'done';
  return 'progress';
}

export function formatDateTime(value: string): string {
  return new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

export function formatDay(value: string | null): string {
  return value
    ? new Date(`${value}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })
    : '—';
}

/** « 1 234,56 » → 123456 centimes ; vide → null ; saisie invalide → undefined. */
export function parseEuros(value: string): number | null | undefined {
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  if (normalized === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return undefined;
  return Math.round(Number(normalized) * 100);
}

export function centsToInput(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? '' : (cents / 100).toFixed(2).replace('.', ',');
}
