import { centsToInput, parseEurosToCents, type InterventionStatus } from '@portail/shared';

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

/** « 1 234,56 » → 123456 centimes, sans virgule flottante ; vide → null ; invalide ou négatif → undefined. */
export function parseEuros(value: string): number | null | undefined {
  const cents = parseEurosToCents(value);
  return cents !== null && cents !== undefined && cents < 0 ? undefined : cents;
}

export { centsToInput };
