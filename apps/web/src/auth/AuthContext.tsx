import {
  sessionResponseSchema,
  type AppEnvironment,
  type SessionResponse,
  type SessionStage,
} from '@portail/shared';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setCsrfToken } from '../api/client';
import { AuthContext, type ActiveSession, type AuthState } from './auth-context';

const fetchSession = () => api('/auth/session', { schema: sessionResponseSchema });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [environment, setEnvironment] = useState<AppEnvironment | null>(null);

  const apply = useCallback((response: SessionResponse) => {
    // Gardé d'une réponse à l'autre (une déconnexion locale ne le renvoie pas).
    if (response.environment) setEnvironment(response.environment);
    if (response.authenticated) {
      setCsrfToken(response.csrfToken);
      setSession(response);
      setStatus('authenticated');
    } else {
      setCsrfToken(undefined);
      setSession(null);
      setStatus('anonymous');
    }
    return response;
  }, []);

  const refresh = useCallback(async () => apply(await fetchSession()), [apply]);

  useEffect(() => {
    fetchSession()
      .then(apply)
      .catch(() => apply({ authenticated: false }));
  }, [apply]);

  const login = useCallback(
    async (identifier: string, secret: string) => {
      const { stage } = await api<{ stage: SessionStage }>('/auth/login', {
        method: 'POST',
        body: { identifier, secret },
      });
      await refresh();
      return stage;
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      apply({ authenticated: false });
    }
  }, [apply]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      session,
      environment,
      refresh,
      login,
      logout,
      hasPermission: (...permissions) =>
        session?.stage === 'ACTIVE' &&
        permissions.some((permission) => session.permissions.includes(permission)),
    }),
    [status, session, environment, refresh, login, logout],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
