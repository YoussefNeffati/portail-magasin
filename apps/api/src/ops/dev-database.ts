import { readdir } from 'node:fs/promises';
import pg from 'pg';

/**
 * Base de l'environnement **dev** (données fictives uniquement), préparée au démarrage par
 * scripts/demarrage.mjs, avant les migrations :
 *
 * - base vide : migrations puis données de démonstration ;
 * - base qui porte une migration absente de la version déployée (aperçu d'une PR non retenue,
 *   puis retour à main) : la base est **recréée** puis rechargée, pour que dev suive toujours le
 *   code déployé ;
 * - réinitialisation demandée (DEMO_RESET_ON_START=true) : idem ;
 * - sinon : rien (les migrations suivent leur cours, les données de test sont conservées).
 *
 * Refusé hors de l'environnement dev : aucune autre base ne peut être effacée par ce module.
 */
export interface DevDatabasePlan {
  reset: boolean;
  seed: boolean;
  reason: string;
}

export interface DevDatabaseState {
  /** Migrations appliquées ; null si la base n'a jamais été migrée. */
  applied: string[] | null;
  hasUsers: boolean;
}

export function planDevDatabase(
  state: DevDatabaseState,
  local: readonly string[],
  forceReset: boolean,
): DevDatabasePlan {
  if (forceReset)
    return { reset: true, seed: true, reason: 'réinitialisation demandée (DEMO_RESET_ON_START)' };
  if (state.applied === null)
    return { reset: false, seed: true, reason: 'base vide : données de démonstration chargées' };
  const known = new Set(local);
  const unknown = state.applied.filter((name) => !known.has(name));
  if (unknown.length > 0)
    return {
      reset: true,
      seed: true,
      reason: `migration(s) absente(s) de cette version (${unknown.join(', ')}) : base recréée`,
    };
  if (!state.hasUsers)
    return { reset: false, seed: true, reason: 'aucun compte : données de démonstration chargées' };
  return { reset: false, seed: false, reason: 'base à jour : données conservées' };
}

/** Noms des dossiers de migration livrés avec la version (prisma/migrations). */
export async function localMigrations(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && /^\d+_/.test(entry.name))
    .map((entry) => entry.name);
}

async function readState(client: pg.Client): Promise<DevDatabaseState> {
  const table = await client.query<{ name: string | null }>(
    "SELECT to_regclass('public._prisma_migrations')::text AS name",
  );
  if (!table.rows[0]?.name) return { applied: null, hasUsers: false };
  const applied = await client.query<{ migration_name: string }>(
    'SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
  );
  const users = await client.query<{ name: string | null }>(
    `SELECT to_regclass('public."User"')::text AS name`,
  );
  const hasUsers = users.rows[0]?.name
    ? ((await client.query('SELECT 1 FROM "User" LIMIT 1')).rowCount ?? 0) > 0
    : false;
  return { applied: applied.rows.map((row) => row.migration_name), hasUsers };
}

export async function prepareDevDatabase(options: {
  environment: string | undefined;
  databaseUrl: string;
  migrationsDirectory: string;
  forceReset: boolean;
}): Promise<DevDatabasePlan> {
  if (options.environment !== 'dev')
    throw new Error('Préparation de la base de démonstration refusée hors de l’environnement dev.');
  const local = await localMigrations(options.migrationsDirectory);
  const client = new pg.Client({ connectionString: options.databaseUrl });
  await client.connect();
  try {
    const plan = planDevDatabase(await readState(client), local, options.forceReset);
    if (plan.reset)
      await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    return plan;
  } finally {
    await client.end();
  }
}
