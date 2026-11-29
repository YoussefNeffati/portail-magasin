import type { FastifyInstance } from 'fastify';
import type { Adapters } from '../adapters/index.js';
import { buildApp } from '../app.js';
import { loadConfig, type AppConfig } from '../config/env.js';
import type { DatabaseHealth } from '../db.js';

export const TEST_ENV = {
  NODE_ENV: 'test',
  APP_BASE_URL: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/portail_test',
} as const;

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({ ...TEST_ENV, ...overrides });
}

export function fakeDatabase(reachable = true): DatabaseHealth {
  return { isReachable: () => Promise.resolve(reachable) };
}

export function fakeAdapters(): Adapters {
  return {
    mail: { name: 'fake', send: () => Promise.resolve() },
    storage: {
      name: 'fake',
      put: () => Promise.reject(new Error('non utilisé')),
      get: () => Promise.reject(new Error('non utilisé')),
      exists: () => Promise.resolve(false),
      delete: () => Promise.resolve(),
    },
    auth: {
      name: 'fake',
      authenticate: () => Promise.resolve({ ok: false, reason: 'unavailable' }),
    },
  };
}

export async function testApp(
  options: { database?: DatabaseHealth; webDistPath?: string; config?: AppConfig } = {},
): Promise<FastifyInstance> {
  return buildApp({
    config: options.config ?? testConfig(),
    database: options.database ?? fakeDatabase(),
    adapters: fakeAdapters(),
    webDistPath: options.webDistPath,
  });
}
