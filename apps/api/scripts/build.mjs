// Construit l'API en un seul fichier ESM. Les dépendances npm restent externes (installées en
// production) ; le paquet interne @portail/shared, livré en TypeScript, est intégré au bundle.
import { execFileSync } from 'node:child_process';
import { cp, readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter(
  (name) => !name.startsWith('@portail/'),
);

// Version livrée (commit abrégé), affichée en pied de page : APP_BUILD_VERSION ou Git.
function buildVersion() {
  if (process.env.APP_BUILD_VERSION) return process.env.APP_BUILD_VERSION;
  try {
    return execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
}

// Livrés dans le même artefact : le serveur, la commande d'initialisation (premier
// administrateur) et, pour l'environnement dev seulement, la préparation de la base de
// démonstration (voir scripts/demarrage.mjs).
await build({
  entryPoints: {
    server: 'src/server.ts',
    initialiser: 'src/cli/initialiser.ts',
    'base-dev': 'src/ops/dev-database.ts',
    'seed-demo': 'prisma/seed-demo.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external,
  define: { 'process.env.APP_BUILD_VERSION': JSON.stringify(buildVersion()) },
  logLevel: 'info',
});

// Données lues à l'exécution à côté du bundle (voir src/auth/passwords.ts).
await cp('src/auth/data', 'dist/data', { recursive: true });
