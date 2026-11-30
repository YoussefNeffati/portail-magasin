import { useCallback, useEffect, useState } from 'react';
import type { z } from 'zod';
import { api, errorMessage } from './client';

interface Result<T> {
  key: string;
  data?: T;
  error?: string;
}

/**
 * Chargement simple d'une ressource GET, rechargeable. L'état n'est mis à jour qu'à l'arrivée de
 * la réponse ; « loading » se déduit de la clé de la dernière réponse reçue.
 */
export function useApi<T>(path: string | null, schema?: z.ZodType<T>) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result<T>>({ key: '' });
  const key = path === null ? '' : `${String(version)}:${path}`;

  useEffect(() => {
    if (path === null) return;
    const controller = new AbortController();
    api(path, { ...(schema ? { schema } : {}), signal: controller.signal })
      .then((data) => {
        setResult({ key, data });
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted)
          setResult((previous) => ({ ...previous, key, error: errorMessage(caught) }));
      });
    return () => {
      controller.abort();
    };
  }, [key, path, schema]);

  const reload = useCallback(() => {
    setVersion((value) => value + 1);
  }, []);
  // Pendant un rechargement, on garde les données précédentes à l'écran.
  return {
    data: result.data,
    error: result.error,
    loading: path !== null && result.key !== key,
    reload,
  };
}
