import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { E2E_DATABASE_URL, E2E_MAIL_DIR, E2E_PASSWORD, E2E_STORAGE_DIR } from './support/env';

/** Base e2e recréée, données de démonstration fictives, boîte aux lettres de test vidée. */
export default function globalSetup(): void {
  rmSync(E2E_MAIL_DIR, { recursive: true, force: true });
  rmSync(E2E_STORAGE_DIR, { recursive: true, force: true });
  const env = {
    ...process.env,
    DATABASE_URL: E2E_DATABASE_URL,
    SEED_DEMO_PASSWORD: E2E_PASSWORD,
    FILE_STORAGE_PATH: E2E_STORAGE_DIR,
    NODE_ENV: 'test',
  };
  execFileSync(
    'pnpm',
    ['--filter', '@portail/api', 'exec', 'tsx', 'scripts/reset-test-db.ts', E2E_DATABASE_URL],
    {
      env,
      stdio: 'inherit',
    },
  );
  execFileSync('pnpm', ['--filter', '@portail/api', 'exec', 'tsx', 'prisma/seed-demo.ts'], {
    env,
    stdio: 'pipe',
  });
}
