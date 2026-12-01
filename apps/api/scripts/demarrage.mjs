// Démarrage sur Azure App Service (phase 9) : migrations de la base, puis serveur.
//
// - Les migrations tournent **dans** le réseau de l'application : la base de production n'est pas
//   joignable depuis Internet ni depuis la chaîne de déploiement. `prisma migrate deploy` prend un
//   verrou consultatif : plusieurs instances qui démarrent ensemble ne migrent qu'une fois.
// - Avec DATABASE_AUTH=managed-identity, le mot de passe est un jeton Entra ID de l'identité
//   managée, passé au seul processus de migration (jamais écrit ni journalisé).
// - MIGRATE_ON_START=false désactive l'étape (instance supplémentaire, diagnostic).
// - Environnement dev seulement (données fictives) : la base est préparée avant les migrations
//   (src/ops/dev-database.ts) : chargée si elle est vide, recréée si elle porte une migration
//   absente de la version déployée (aperçu d'une PR non retenue) ou si DEMO_RESET_ON_START=true.
//   DEMO_RESET_ON_START=true hors dev empêche le démarrage : aucune autre base n'est effacée.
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

const environment = process.env.APP_ENVIRONMENT;
const forceReset = process.env.DEMO_RESET_ON_START === 'true';
if (forceReset && environment !== 'dev') {
  process.stderr.write(
    'DEMO_RESET_ON_START est réservé à l’environnement dev : démarrage refusé.\n',
  );
  process.exit(1);
}

let seedDemo = false;
if (process.env.MIGRATE_ON_START !== 'false') {
  const databaseUrl = await databaseUrlForMigrations();
  if (environment === 'dev') {
    const { prepareDevDatabase } = await import(
      pathToFileURL(join(root, 'dist', 'base-dev.js')).href
    );
    const plan = await prepareDevDatabase({
      environment,
      databaseUrl,
      migrationsDirectory: join(root, 'prisma', 'migrations'),
      forceReset,
    });
    process.stdout.write(`Base dev : ${plan.reason}.\n`);
    seedDemo = plan.seed;
  }
  const prismaCli = require.resolve('prisma/build/index.js');
  const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    // Sortie en erreur : l'emplacement ne démarre pas, la sonde de santé échoue, l'échange
    // d'emplacements n'a pas lieu (la production reste sur la version précédente).
    process.stderr.write('Échec des migrations : démarrage interrompu.\n');
    process.exit(result.status ?? 1);
  }
  if (seedDemo) {
    const seed = spawnSync(process.execPath, [join(root, 'dist', 'seed-demo.js')], {
      cwd: root,
      env: { ...process.env, DATABASE_URL: databaseUrl, DATABASE_AUTH: 'password' },
      stdio: 'inherit',
    });
    if (seed.status !== 0) {
      process.stderr.write(
        'Échec du chargement des données de démonstration : démarrage interrompu.\n',
      );
      process.exit(seed.status ?? 1);
    }
  }
}

await import(pathToFileURL(join(root, 'dist', 'server.js')).href);
