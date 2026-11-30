import { execFileSync } from 'node:child_process';
import pg from 'pg';

/**
 * Base de test : recréée à chaque exécution (schéma supprimé puis migrations appliquées).
 * Par sécurité, le nom de la base doit se terminer par « _test » : une URL mal réglée ne peut
 * pas effacer une base de développement ou de production.
 */
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    if (process.env.CI) throw new Error('TEST_DATABASE_URL est obligatoire en CI.');
    process.stdout.write('TEST_DATABASE_URL absent : tests d’intégration base ignorés.\n');
    return;
  }
  const target = new URL(url);
  const database = target.pathname.replace(/^\//, '');
  if (!database.endsWith('_test')) {
    throw new Error(
      `Refus : la base de test doit se terminer par « _test » (reçu « ${database} »).`,
    );
  }

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const adminClient = new pg.Client({ connectionString: admin.toString() });
  await adminClient.connect();
  const exists = await adminClient.query('SELECT 1 FROM pg_database WHERE datname = $1', [
    database,
  ]);
  if (exists.rowCount === 0) await adminClient.query(`CREATE DATABASE "${database}"`);
  await adminClient.end();

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  // DROP SCHEMA ne déclenche pas les déclencheurs du journal d'audit (réservé à la base de test).
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.end();

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
