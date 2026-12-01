import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb, TEST_DATABASE_URL } from '../test/helpers.js';
import { resetTestDatabase } from '../test/reset-database.js';
import { prepareDevDatabase } from './dev-database.js';

const MIGRATIONS = fileURLToPath(new URL('../../prisma/migrations', import.meta.url));

/** Base dédiée : elle est effacée par le test. */
const url = (() => {
  if (!TEST_DATABASE_URL) return '';
  const parsed = new URL(TEST_DATABASE_URL);
  parsed.pathname = '/portail_base_dev_test';
  return parsed.toString();
})();

const query = async (sql: string) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(sql);
  } finally {
    await client.end();
  }
};
const prepare = (forceReset = false) =>
  prepareDevDatabase({
    environment: 'dev',
    databaseUrl: url,
    migrationsDirectory: MIGRATIONS,
    forceReset,
  });

describeDb('base de l’environnement dev (intégration)', () => {
  beforeAll(async () => {
    await resetTestDatabase(url);
  }, 120_000);

  afterAll(async () => {
    await resetTestDatabase(url);
  }, 120_000);

  it('base migrée sans compte : chargement des données, rien n’est effacé', async () => {
    expect(await prepare()).toMatchObject({ reset: false, seed: true });
    expect(
      (await query("SELECT to_regclass('public._prisma_migrations')::text AS t")).rows[0],
    ).toEqual({ t: '_prisma_migrations' });
  });

  it('migration d’un aperçu non retenu : le schéma est recréé, vide', async () => {
    await query(
      `INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, finished_at, applied_steps_count)
       VALUES ('apercu', 'x', '29991231000000_apercu_abandonne', now(), now(), 1)`,
    );
    const plan = await prepare();
    expect(plan).toMatchObject({ reset: true, seed: true });
    expect(
      (await query("SELECT to_regclass('public._prisma_migrations')::text AS t")).rows[0],
    ).toEqual({ t: null });
    // Base vide ensuite : chargée sans nouvel effacement.
    expect(await prepare()).toMatchObject({ reset: false, seed: true });
  });
});
