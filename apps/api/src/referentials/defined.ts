/**
 * Retire les clés `undefined` (champ non envoyé) : Prisma distingue « absent » de « null » et le
 * projet compile avec exactOptionalPropertyTypes.
 */
export function defined<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
