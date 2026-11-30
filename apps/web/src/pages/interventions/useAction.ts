import { useState } from 'react';
import { ApiClientError, errorMessage } from '../../api/client';

/** Exécute une action (appel API), garde l'erreur et l'état « en cours », puis prévient l'écran. */
export function useAction(onDone: () => void) {
  const [error, setError] = useState<ApiClientError | string>();
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>, after?: () => void): Promise<boolean> {
    setError(undefined);
    setBusy(true);
    try {
      await action();
      after?.();
      onDone();
      return true;
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const message =
    error === undefined ? undefined : typeof error === 'string' ? error : error.message;
  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;
  return { run, busy, message, fieldError };
}
