import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// En local, TEST_DATABASE_URL vient de .env (la CI la fournit dans l'environnement).
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (!process.env.CI && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    globalSetup: ['src/test/global-setup.ts'],
    // Les tests d'intégration partagent une base : fichiers exécutés l'un après l'autre, pour que
    // l'état global (nombre d'entités, droits par profil) ne varie pas pendant un test.
    fileParallelism: false,
    // Argon2id coûte volontairement cher : marge pour les tests qui hachent plusieurs secrets.
    testTimeout: 20_000,
  },
});
