import type { Prisma } from '../generated/prisma/client.js';

export interface PerimeterFilters {
  storeIds?: readonly string[] | undefined;
  banner?: 'FRANPRIX' | 'MONOP' | undefined;
  regionalManagerId?: string | undefined;
  regionalDirectorId?: string | undefined;
}

interface StoreBound {
  storeId?: { in: string[] };
  store?: Prisma.StoreWhereInput;
}

/**
 * Périmètre choisi à l'écran (prompt 07, tâche 10) : tous, une enseigne, un DR, un MR, plusieurs
 * magasins. **Un seul** point de traduction en filtre de base, partagé par toutes les listes,
 * statistiques et exports. Il s'ajoute toujours au périmètre de droits de l'utilisateur.
 */
export function perimeterFilters(query: PerimeterFilters): StoreBound[] {
  const filters: StoreBound[] = [];
  if (query.storeIds?.length) filters.push({ storeId: { in: [...query.storeIds] } });
  if (query.banner) filters.push({ store: { banner: query.banner } });
  if (query.regionalManagerId)
    filters.push({ store: { regionalManagerId: query.regionalManagerId } });
  if (query.regionalDirectorId)
    filters.push({ store: { regionalManager: { managerId: query.regionalDirectorId } } });
  return filters;
}

/** Même périmètre, exprimé sur le magasin lui-même. */
export function storePerimeter(query: PerimeterFilters): Prisma.StoreWhereInput {
  return {
    AND: [
      query.storeIds?.length ? { id: { in: [...query.storeIds] } } : {},
      query.banner ? { banner: query.banner } : {},
      query.regionalManagerId ? { regionalManagerId: query.regionalManagerId } : {},
      query.regionalDirectorId ? { regionalManager: { managerId: query.regionalDirectorId } } : {},
    ],
  };
}
