/**
 * Bibliothèque d'agrégation partagée par les modules (prompt 07, tâche 10) : comptages, sommes
 * exactes (entiers), moyennes arrondies, regroupement par mois. Aucune virgule flottante sur les
 * montants : les entrées sont des centimes ou des nombres entiers.
 */
export interface CountRow {
  key: string;
  label: string;
  count: number;
}

export function countBy<T>(
  rows: readonly T[],
  keyOf: (row: T) => string | readonly string[] | null | undefined,
  labelOf: (key: string) => string = (key) => key,
): CountRow[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const keys = keyOf(row);
    for (const key of typeof keys === 'string' ? [keys] : (keys ?? []))
      counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: labelOf(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function sumBy<T>(
  rows: readonly T[],
  valueOf: (row: T) => number | null | undefined,
): number {
  return rows.reduce((sum, row) => sum + (valueOf(row) ?? 0), 0);
}

/** Moyenne arrondie à l'entier, la moitié vers le haut ; liste vide → null. */
export function meanInt(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return Math.floor((2 * total + values.length) / (2 * values.length));
}

export function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

/** Comptage par mois, trié chronologiquement. */
export function countByMonth<T>(rows: readonly T[], dateOf: (row: T) => Date): CountRow[] {
  return countBy(rows, (row) => monthKey(dateOf(row))).sort((a, b) => a.key.localeCompare(b.key));
}
