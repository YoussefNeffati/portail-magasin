// Construit l'API en un seul fichier ESM. Les dépendances npm restent externes (installées en
// production) ; le paquet interne @portail/shared, livré en TypeScript, est intégré au bundle.
import { cp, readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const external = Object.keys(pkg.dependencies ?? {}).filter(
  (name) => !name.startsWith('@portail/'),
);

await build({
  entryPoints: ['src/server.ts'],
  outfile: 'dist/server.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  external,
  logLevel: 'info',
});

// Données lues à l'exécution à côté du bundle (voir src/auth/passwords.ts).
await cp('src/auth/data', 'dist/data', { recursive: true });
