import { legalEntitySchema, storeSummarySchema, type Role } from '@portail/shared';
import { z } from 'zod';
import { useApi } from '../../api/useApi';

const entitiesSchema = z.object({ items: z.array(legalEntitySchema) });
const storesSchema = z.object({ items: z.array(storeSummarySchema) });

export function useReferentials() {
  const entities = useApi('/legal-entities', entitiesSchema);
  const stores = useApi('/stores', storesSchema);
  return { entities: entities.data?.items ?? [], stores: stores.data?.items ?? [] };
}

/** Profils limités à une entité (docs/03 règle 11 ; hypothèse pour la consultation, B5). */
export const SINGLE_ENTITY_ROLES: readonly Role[] = ['MRDR', 'HQ_CONSULT'];
export const SPACE_LIMITED: readonly Role[] = [
  'HQ_HR',
  'HQ_LEGAL',
  'HQ_TECH',
  'HQ_IT',
  'HQ_FINANCE',
  'HQ_CONSULT',
];
