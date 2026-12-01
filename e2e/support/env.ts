import { fileURLToPath } from 'node:url';

/** Environnement des tests de bout en bout : base dédiée (recréée) et comptes fictifs du seed. */
export const E2E_PORT = 4173;
export const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ??
  'postgresql://portail:portail_dev@localhost:5432/portail_e2e_test';
/** Mot de passe fictif des comptes de démonstration créés pour l'e2e. */
export const E2E_PASSWORD = 'phrase de passe e2e fictive';
export const E2E_MAIL_DIR = fileURLToPath(new URL('../../test-results/e2e-mails', import.meta.url));
/** Stockage de fichiers propre à l'e2e, partagé par le seed et le serveur (chemin absolu). */
export const E2E_STORAGE_DIR = fileURLToPath(
  new URL('../../test-results/e2e-storage', import.meta.url),
);
/** Clé factice, propre aux tests de bout en bout. */
export const E2E_SECRET_KEY = Buffer.alloc(32, 5).toString('base64');
/** Codes des comptes magasin, lus dans la sortie du seed (affichés une seule fois, jamais versionnés). */
export const E2E_STORE_CODES_FILE = fileURLToPath(
  new URL('../../test-results/e2e-store-codes.json', import.meta.url),
);
