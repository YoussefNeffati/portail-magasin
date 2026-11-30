import { legalEntitySchema, personSchema, storeSummarySchema, type Role } from '@portail/shared';
import { z } from 'zod';
import { useApi } from '../../api/useApi';

const entitiesSchema = z.object({ items: z.array(legalEntitySchema) });
const storesSchema = z.object({ items: z.array(storeSummarySchema) });
const peopleSchema = z.object({ items: z.array(personSchema) });

export function useReferentials() {
  const entities = useApi('/legal-entities', entitiesSchema);
  const stores = useApi('/stores', storesSchema);
  const people = useApi('/people', peopleSchema);
  return {
    entities: entities.data?.items ?? [],
    stores: stores.data?.items ?? [],
    managers: (people.data?.items ?? []).filter(
      (person) => person.role === 'REGIONAL_MANAGER' || person.role === 'REGIONAL_DIRECTOR',
    ),
  };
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
