import type { AuthenticationResult, AuthProvider } from './auth-provider.js';

/**
 * Implémentation provisoire (phase 0) : refuse toute connexion. Remplacée en phase 1 par
 * l'authentification locale (Argon2id, sessions serveur). Refuser par défaut est le choix prudent.
 */
export class UnavailableAuthProvider implements AuthProvider {
  readonly name = 'unavailable';

  authenticate(): Promise<AuthenticationResult> {
    return Promise.resolve({ ok: false, reason: 'unavailable' });
  }
}
