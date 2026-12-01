// Démarrage sur Azure App Service (phase 9) : migrations de la base, puis serveur.
//
// - Les migrations tournent **dans** le réseau de l'application : la base de production n'est pas
//   joignable depuis Internet ni depuis la chaîne de déploiement. `prisma migrate deploy` prend un
//   verrou consultatif : plusieurs instances qui démarrent ensemble ne migrent qu'une fois.
// - Avec DATABASE_AUTH=managed-identity, le mot de passe est un jeton Entra ID de l'identité
//   managée, passé au seul processus de migration (jamais écrit ni journalisé).
// - MIGRATE_ON_START=false désactive l'étape (instance supplémentaire, diagnostic).
//
// Règle de migration : compatible avec la version précédente (ajouter, puis retirer dans une
// version suivante), pour que le retour arrière par échange d'emplacements reste possible.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(import.meta.url);

async function databaseUrlForMigrations() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL est obligatoire.');
  if (process.env.DATABASE_AUTH !== 'managed-identity') return url;
  const { ManagedIdentityCredential } = await import('@azure/identity');
  const credential = process.env.AZURE_CLIENT_ID
    ? new ManagedIdentityCredential({ clientId: process.env.AZURE_CLIENT_ID })
    : new ManagedIdentityCredential();
  const token = await credential.getToken('https://ossrdbms-aad.database.windows.net/.default');
  if (!token) throw new Error('Jeton Entra ID PostgreSQL indisponible.');
  const parsed = new URL(url);
  parsed.password = token.token;
  return parsed.toString();
}

if (process.env.MIGRATE_ON_START !== 'false') {
  const prismaCli = require.resolve('prisma/build/index.js');
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: await databaseUrlForMigrations() },
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    // Sortie en erreur : l'emplacement ne démarre pas, la sonde de santé échoue, l'échange
    // d'emplacements n'a pas lieu (la production reste sur la version précédente).
    process.stderr.write('Échec des migrations : démarrage interrompu.\n');
    process.exit(result.status ?? 1);
  }
}

await import(pathToFileURL(join(root, 'dist', 'server.js')).href);
