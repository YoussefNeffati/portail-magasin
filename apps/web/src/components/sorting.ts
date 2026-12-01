export type SortOrder = 'asc' | 'desc';
export interface SortState<K extends string> {
  key: K;
  order: SortOrder;
}

/** Tri local stable (libellés en français, nombres, dates ISO). */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: SortState<K>,
  value: (row: T, key: K) => string | number | null,
): T[] {
  const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
  const direction = sort.order === 'asc' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const left = value(a.row, sort.key);
      const right = value(b.row, sort.key);
      if (left === right) return a.index - b.index;
      if (left === null) return 1;
      if (right === null) return -1;
      const compared =
        typeof left === 'number' && typeof right === 'number'
          ? left - right
          : collator.compare(String(left), String(right));
      return compared * direction || a.index - b.index;
    })
    .map((item) => item.row);
}
