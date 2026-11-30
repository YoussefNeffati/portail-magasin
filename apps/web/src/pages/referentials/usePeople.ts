import { personSchema } from '@portail/shared';
import { z } from 'zod';
import { useApi } from '../../api/useApi';

const schema = z.object({ items: z.array(personSchema) });

/** Personnes visibles de l'organigramme (le serveur applique le périmètre). */
export function usePeople(status: 'active' | 'all' = 'active') {
  const result = useApi(`/people?status=${status}`, schema);
  return { people: result.data?.items ?? [], ...result };
}
