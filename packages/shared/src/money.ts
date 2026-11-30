/**
 * Montants : toujours en centimes entiers (docs/05, critère de la phase 4). Aucun calcul en
 * virgule flottante : la saisie « 1 234,56 » est analysée comme du texte, chiffre par chiffre.
 */

const MAX_CENTS = 100_000_000_00;

/**
 * « 1 234,56 », « -12.5 », « 3 » → centimes. Vide → null. Plus de deux décimales, caractères
 * inattendus ou montant hors bornes → undefined (refusé, jamais arrondi en silence).
 */
export function parseEurosToCents(input: string): number | null | undefined {
  const text = input.replace(/[\s\u00a0\u202f\u20ac]/g, '').replace(',', '.');
  if (text === '') return null;
  const match = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return undefined;
  const [, sign, units = '0', decimals = ''] = match;
  if (units.length > 12) return undefined;
  const cents = Number(units) * 100 + Number(decimals.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > MAX_CENTS) return undefined;
  return sign === '-' ? -cents : cents;
}

/** Centimes → « 1 234,56 » (sans symbole), pour pré-remplir un champ de saisie. */
export function centsToInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  const units = Math.trunc(absolute / 100);
  const rest = absolute % 100;
  return `${sign}${String(units)},${String(rest).padStart(2, '0')}`;
}

/**
 * Part en points de base (1 % = 100) : arrondi au plus proche, la moitié vers le haut, en
 * arithmétique entière. Dénominateur nul → null (pas de score).
 */
export function ratioBasisPoints(numerator: number, denominator: number): number | null {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator) || denominator <= 0)
    return null;
  return Math.floor((numerator * 20_000 + denominator) / (2 * denominator));
}

/** 8 750 points de base → « 87,5 % ». */
export function formatBasisPoints(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  const units = Math.trunc(value / 100);
  const decimals = value % 100;
  if (decimals === 0) return `${String(units)} %`;
  const text = String(decimals).padStart(2, '0').replace(/0$/, '');
  return `${String(units)},${text} %`;
}
