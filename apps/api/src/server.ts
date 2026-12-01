import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdapters, createAzureCredential, postgresTokenProvider } from './adapters/index.js';
import { buildApp } from './app.js';
import { ConfigError, loadConfig, type AppConfig } from './config/env.js';
import { createPrismaClient, prismaDatabaseHealth } from './db.js';
import { startJobs } from './jobs/runner.js';
import { createLogger } from './logger.js';

function readConfigOrExit(): AppConfig {
  try {
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }
}

/** En production, le front compilé (apps/web/dist) est servi par l'API sauf indication contraire. */
function resolveWebDistPath(config: AppConfig): string | undefined {
  if (config.WEB_DIST_PATH) return resolve(config.WEB_DIST_PATH);
  if (config.NODE_ENV !== 'production') return undefined;
  const candidate = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  return existsSync(candidate) ? candidate : undefined;
}

const config = readConfigOrExit();
const logger = createLogger(config);
// Sur Azure, le mot de passe est un jeton de l'identité managée (aucun secret dans la configuration).
const prisma = createPrismaClient(
  config.DATABASE_URL,
  config.DATABASE_AUTH === 'managed-identity'
    ? postgresTokenProvider(createAzureCredential(config))
    : undefined,
);
const app = await buildApp({
  config,
  logger,
  database: prismaDatabaseHealth(prisma),
  prisma,
  adapters: createAdapters(config, logger, prisma),
  webDistPath: resolveWebDistPath(config),
});

await app.listen({ host: config.HOST, port: config.PORT });
const stopJobs = startJobs(app);

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Arrêt du serveur');
  stopJobs();
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));
