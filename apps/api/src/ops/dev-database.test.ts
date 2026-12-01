import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { planDevDatabase, prepareDevDatabase } from './dev-database.js';

const API_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const LOCAL = ['20260101000000_init', '20260201000000_suite'];

describe('base de l’environnement dev', () => {
  it('base vide : données de démonstration, sans effacement', () => {
    expect(planDevDatabase({ applied: null, hasUsers: false }, LOCAL, false)).toMatchObject({
      reset: false,
      seed: true,
    });
  });

  it('migration inconnue de la version déployée : base recréée et rechargée', () => {
    const plan = planDevDatabase(
      { applied: [...LOCAL, '20260301000000_apercu_abandonne'], hasUsers: true },
      LOCAL,
      false,
    );
    expect(plan).toMatchObject({ reset: true, seed: true });
    expect(plan.reason).toMatch(/20260301000000_apercu_abandonne/);
  });

  it('base à jour (ou en retard d’une migration) : données conservées', () => {
    expect(planDevDatabase({ applied: LOCAL, hasUsers: true }, LOCAL, false)).toMatchObject({
      reset: false,
      seed: false,
    });
    expect(
      planDevDatabase({ applied: LOCAL.slice(0, 1), hasUsers: true }, LOCAL, false),
    ).toMatchObject({ reset: false, seed: false });
  });

  it('base migrée sans compte : données chargées ; réinitialisation demandée : base recréée', () => {
    expect(planDevDatabase({ applied: LOCAL, hasUsers: false }, LOCAL, false)).toMatchObject({
      reset: false,
      seed: true,
    });
    expect(planDevDatabase({ applied: LOCAL, hasUsers: true }, LOCAL, true)).toMatchObject({
      reset: true,
      seed: true,
    });
  });

  it.each(['prod', 'recette', 'local', undefined])(
    'refusée hors de l’environnement dev (%s), avant toute connexion',
    async (environment) => {
      await expect(
        prepareDevDatabase({
          environment,
          databaseUrl: 'postgresql://inexistant@127.0.0.1:1/portail',
          migrationsDirectory: API_ROOT,
          forceReset: true,
        }),
      ).rejects.toThrow(/refusée hors de l’environnement dev/);
    },
  );

  it('démarrage : DEMO_RESET_ON_START hors dev empêche de démarrer, sans toucher la base', () => {
    const result = spawnSync(process.execPath, ['scripts/demarrage.mjs'], {
      cwd: API_ROOT,
      env: {
        PATH: process.env.PATH,
        APP_ENVIRONMENT: 'prod',
        DEMO_RESET_ON_START: 'true',
        DATABASE_URL: 'postgresql://inexistant@127.0.0.1:1/portail',
      },
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/réservé à l’environnement dev/);
  });
});
