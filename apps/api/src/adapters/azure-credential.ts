import {
  ClientSecretCredential,
  ManagedIdentityCredential,
  type TokenCredential,
} from '@azure/identity';
import type { AppConfig } from '../config/env.js';

/**
 * Identité Azure de l'application : **identité managée** sur App Service (aucun secret) ; un secret
 * client n'est accepté qu'en dehors d'Azure (GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET,
 * lus depuis Key Vault). Seul endroit du code qui choisit l'identité.
 */
export function createAzureCredential(config: AppConfig): TokenCredential {
  if (config.GRAPH_TENANT_ID && config.GRAPH_CLIENT_ID && config.GRAPH_CLIENT_SECRET)
    return new ClientSecretCredential(
      config.GRAPH_TENANT_ID,
      config.GRAPH_CLIENT_ID,
      config.GRAPH_CLIENT_SECRET,
    );
  return config.AZURE_CLIENT_ID
    ? new ManagedIdentityCredential({ clientId: config.AZURE_CLIENT_ID })
    : new ManagedIdentityCredential();
}

/** Portée des jetons Entra ID d'Azure Database for PostgreSQL. */
export const POSTGRES_TOKEN_SCOPE = 'https://ossrdbms-aad.database.windows.net/.default';

/**
 * Mot de passe PostgreSQL = jeton Entra ID de l'identité managée (valide environ une heure),
 * renouvelé cinq minutes avant son expiration. Utilisé par le pool à chaque nouvelle connexion.
 */
export function postgresTokenProvider(credential: TokenCredential): () => Promise<string> {
  let cached: { token: string; expiresOn: number } | null = null;
  return async () => {
    if (cached && cached.expiresOn - Date.now() > 5 * 60_000) return cached.token;
    const token = await credential.getToken(POSTGRES_TOKEN_SCOPE);
    if (!token) throw new Error('Jeton Entra ID PostgreSQL indisponible.');
    cached = { token: token.token, expiresOn: token.expiresOnTimestamp };
    return token.token;
  };
}
