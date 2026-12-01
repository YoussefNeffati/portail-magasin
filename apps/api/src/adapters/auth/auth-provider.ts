/**
 * Authentification derrière une interface unique (docs/01, question A5) : mot de passe local
 * (e-mail pour une personne, Gescode pour un compte magasin) d'abord, OIDC / Entra ID plus tard
 * sans toucher aux droits.
 * L'autorisation (rôles, périmètre) n'est pas ici : elle relève de `src/policy`.
 */
export type Credentials =
  | { kind: 'password'; email: string; password: string }
  | { kind: 'store-password'; gescode: string; password: string };

export type AuthenticationFailure = 'invalid-credentials' | 'unavailable';

export type AuthenticationResult =
  { ok: true; userId: string } | { ok: false; reason: AuthenticationFailure };

export interface AuthProvider {
  readonly name: string;
  authenticate(credentials: Credentials): Promise<AuthenticationResult>;
}
