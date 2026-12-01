import { defineConfig, devices } from '@playwright/test';
import {
  E2E_BASE_URL,
  E2E_DATABASE_URL,
  E2E_MAIL_DIR,
  E2E_PORT,
  E2E_SECRET_KEY,
  E2E_STORAGE_DIR,
} from './e2e/support/env';

/**
 * Tests de bout en bout sur le build de production : l'API sert le front compilé sur une seule
 * origine, avec une base dédiée recréée à chaque exécution (global-setup). Prérequis : `pnpm build`
 * (fait par `pnpm test:e2e`) et un PostgreSQL local (docker compose up -d).
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: E2E_BASE_URL,
    locale: 'fr-FR',
    trace: 'on-first-retry',
  },
  projects: [
    // Les parcours qui modifient des comptes ne tournent qu'une fois (projet ordinateur).
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'] },
      testIgnore: /(auth|referentials|interventions|finance|hr|legal)\.spec\.ts/,
    },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'node apps/api/dist/server.js',
    url: `${E2E_BASE_URL}/health`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(E2E_PORT),
      LOG_LEVEL: 'warn',
      APP_BASE_URL: E2E_BASE_URL,
      DATABASE_URL: E2E_DATABASE_URL,
      WEB_DIST_PATH: 'apps/web/dist',
      AUTH_SECRET_KEY: E2E_SECRET_KEY,
      MAIL_PROVIDER: 'file',
      MAIL_FILE_PATH: E2E_MAIL_DIR,
      FILE_STORAGE_PATH: E2E_STORAGE_DIR,
    },
  },
});
