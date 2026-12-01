import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api } from '../api/client';

const preferenceSchema = z.object({ value: z.unknown() });

/**
 * État mémorisé **côté serveur** pour l'utilisateur (prompt 07, tâche 12 : filtres mémorisés) :
 * lu une fois depuis /me/preferences/:key, puis enregistré peu après chaque changement. Rien
 * n'est gardé dans le navigateur. La valeur relue est validée par le schéma de l'écran.
 */
export function useSavedState<T>(
  key: string,
  initial: T,
  schema: z.ZodType<T>,
): [T, (value: T) => void, { loaded: boolean; reset: () => void }] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const dirty = useRef(false);
  const initialRef = useRef(initial);

  useEffect(() => {
    const controller = new AbortController();
    api(`/me/preferences/${key}`, { schema: preferenceSchema, signal: controller.signal })
      .then((data) => {
        const parsed = schema.safeParse(data.value);
        if (parsed.success && !dirty.current) setValue(parsed.data);
      })
      .catch(() => {
        // préférence absente ou illisible : on garde la valeur par défaut
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoaded(true);
      });
    return () => {
      controller.abort();
    };
  }, [key, schema]);

  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => {
      void api(`/me/preferences/${key}`, { method: 'PUT', body: { value } }).catch(() => {
        // enregistrement best effort : l'écran reste utilisable
      });
    }, 600);
    return () => {
      clearTimeout(timer);
    };
  }, [key, value]);

  const update = (next: T) => {
    dirty.current = true;
    setValue(next);
  };
  return [
    value,
    update,
    {
      loaded,
      reset: () => {
        update(initialRef.current);
      },
    },
  ];
}
