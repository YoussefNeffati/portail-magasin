import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const API_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Recrée une base de test : création si absente, schéma supprimé puis migrations appliquées.
 * Par sécurité, le nom de la base doit se terminer par « _test » : une URL mal réglée ne peut
 * pas effacer une base de développement ou de production.
 */
export async function resetTestDatabase(url: string): Promise<void> {
  const database = new URL(url).pathname.replace(/^\//, '');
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
  // DROP SCHEMA ne déclenche pas les déclencheurs du journal d'audit (réservé aux bases de test).
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.end();

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: API_ROOT,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
