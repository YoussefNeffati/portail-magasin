import type { AppEnvironment, Permission, SessionResponse, SessionStage } from '@portail/shared';
import { createContext, use } from 'react';

export type ActiveSession = Extract<SessionResponse, { authenticated: true }>;

export interface AuthState {
  status: 'loading' | 'anonymous' | 'authenticated';
  session: ActiveSession | null;
  /** Environnement servi par l'API (bandeau « DÉMO » hors production). */
  environment: AppEnvironment | null;
  refresh: () => Promise<SessionResponse>;
  login: (identifier: string, secret: string) => Promise<SessionStage>;
  logout: () => Promise<void>;
  /** Pour masquer un élément d'interface. Le serveur reste seul juge des droits. */
  hasPermission: (...permissions: Permission[]) => boolean;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth doit être utilisé dans <AuthProvider>.');
  return value;
}

/** Page vers laquelle envoyer l'utilisateur selon le stade de sa session. */
export function pathForStage(stage: SessionStage): string {
  if (stage === 'MFA_REQUIRED') return '/connexion/code';
  if (stage === 'MFA_ENROLLMENT_REQUIRED') return '/securite/double-authentification';
  return '/';
}
