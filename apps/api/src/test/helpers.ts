import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Adapters, MailMessage } from '../adapters/index.js';
import { LocalAuthProvider } from '../adapters/auth/local-auth-provider.js';
import { SimulatedMalwareScanner } from '../adapters/scanner/malware-scanner.js';
import { DiskFileStorage } from '../adapters/storage/disk-file-storage.js';
import { buildApp, type AppDependencies } from '../app.js';
import { loadConfig, type AppConfig } from '../config/env.js';
import { createPrismaClient, type DatabaseHealth } from '../db.js';
import type { PrismaClient } from '../generated/prisma/client.js';

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

/** Suite qui exige une vraie base PostgreSQL (toujours exécutée en CI). */
export const describeDb = describe.skipIf(!TEST_DATABASE_URL);

export const TEST_ENV = {
  NODE_ENV: 'test',
  APP_BASE_URL: 'http://localhost:5173',
  DATABASE_URL: TEST_DATABASE_URL ?? 'postgresql://test:test@localhost:5432/portail_test',
  // Clé factice, propre aux tests.
  AUTH_SECRET_KEY: Buffer.alloc(32, 7).toString('base64'),
  AUTH_MIN_RESPONSE_MS: '0',
  // Les tests enchaînent des milliers de requêtes ; les limites ont leur propre test.
  RATE_LIMITS: 'off',
} as const;

export function testConfig(overrides: Record<string, string> = {}): AppConfig {
  return loadConfig({ ...TEST_ENV, ...overrides });
}

export function fakeDatabase(reachable = true): DatabaseHealth {
  return { isReachable: () => Promise.resolve(reachable) };
}

/** Boîte d'envoi en mémoire : les tests lisent les liens envoyés. */
export class MemoryMailbox {
  readonly sent: MailMessage[] = [];
  readonly name = 'memory';
  /** Nombre d'envois à faire échouer (simulation d'une messagerie indisponible). */
  failures = 0;
  send(message: MailMessage): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1;
      return Promise.reject(new Error('Messagerie indisponible (simulation)'));
    }
    this.sent.push(message);
    return Promise.resolve();
  }
  lastTo(address: string): MailMessage | undefined {
    return this.sent.filter((mail) => mail.to.includes(address)).at(-1);
  }
  linkTokenTo(address: string): string | undefined {
    return this.lastTo(address)?.text.match(/#jeton=([\w-]+)/)?.[1];
  }
}

let sharedPrisma: PrismaClient | undefined;

export function testPrisma(): PrismaClient {
  sharedPrisma ??= createPrismaClient(TEST_ENV.DATABASE_URL);
  return sharedPrisma;
}

export function testAdapters(prisma: PrismaClient, mailbox = new MemoryMailbox()): Adapters {
  return {
    mail: mailbox,
    // Stockage réel sur disque, dans un dossier temporaire propre à chaque application de test.
    storage: new DiskFileStorage(join(tmpdir(), `portail-test-${randomUUID()}`)),
    auth: new LocalAuthProvider(prisma),
    scanner: new SimulatedMalwareScanner(),
  };
}

export interface TestAppOptions {
  database?: DatabaseHealth;
  webDistPath?: string;
  config?: AppConfig;
  mailbox?: MemoryMailbox;
  extraRoutes?: AppDependencies['extraRoutes'];
  logger?: AppDependencies['logger'];
}

export async function testApp(options: TestAppOptions = {}): Promise<FastifyInstance> {
  const prisma = testPrisma();
  const app = await buildApp({
    config: options.config ?? testConfig(),
    database: options.database ?? fakeDatabase(),
    prisma,
    adapters: testAdapters(prisma, options.mailbox),
    webDistPath: options.webDistPath,
    ...(options.extraRoutes ? { extraRoutes: options.extraRoutes } : {}),
    ...(options.logger ? { logger: options.logger } : {}),
  });
  await app.ready();
  return app;
}
