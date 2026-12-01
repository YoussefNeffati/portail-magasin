import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  E2E_DATABASE_URL,
  E2E_MAIL_DIR,
  E2E_PASSWORD,
  E2E_STORAGE_DIR,
  E2E_STORE_CODES_FILE,
} from './support/env';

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
  const output: string = execFileSync(
    'pnpm',
    ['--filter', '@portail/api', 'exec', 'tsx', 'prisma/seed-demo.ts'],
    { env, stdio: 'pipe' },
  ).toString('utf8');
  // Les codes des comptes magasin ne sont affichés qu'une fois : on les garde pour les parcours.
  const codes = Object.fromEntries(
    [...output.matchAll(/compte magasin (\d+) : code (\S+)/g)].map((match): [string, string] => [
      match[1] ?? '',
      match[2] ?? '',
    ]),
  );
  mkdirSync(dirname(E2E_STORE_CODES_FILE), { recursive: true });
  writeFileSync(E2E_STORE_CODES_FILE, JSON.stringify(codes));
}
