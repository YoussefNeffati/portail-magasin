import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PrismaClient } from './generated/prisma/client.js';

/**
 * Options du pool `pg`. Avec un mot de passe fourni par une fonction (jeton Entra ID), l'adresse est
 * décomposée en champs : `pg` réécrit sinon le mot de passe avec celui de l'adresse (absent), et
 * chaque connexion partirait sans jeton. `sslmode` autre que `disable` : TLS avec vérification du
 * certificat (comportement de `pg` pour `require`).
 */
export function poolConfig(databaseUrl: string, password?: () => Promise<string>): PoolConfig {
  if (!password) return { connectionString: databaseUrl };
  const url = new URL(databaseUrl);
  const sslmode = url.searchParams.get('sslmode');
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 5432,
    user: decodeURIComponent(url.username),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    password,
    ...(sslmode && sslmode !== 'disable' ? { ssl: true } : {}),
  };
}

/**
 * Client Prisma. Sur Azure, `password` fournit le jeton Entra ID de l'identité managée à chaque
 * nouvelle connexion (DATABASE_AUTH=managed-identity) : aucun mot de passe dans la configuration.
 */
export function createPrismaClient(
  databaseUrl: string,
  password?: () => Promise<string>,
): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg(poolConfig(databaseUrl, password)) });
}

/** Ce dont `/ready` a besoin : savoir si la base répond, sans dépendre de Prisma dans les tests. */
export interface DatabaseHealth {
  isReachable(): Promise<boolean>;
}

export function prismaDatabaseHealth(prisma: PrismaClient, timeoutMs = 2000): DatabaseHealth {
  return {
    async isReachable() {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<false>((resolve) => {
        timer = setTimeout(() => {
          resolve(false);
        }, timeoutMs);
      });
      const ping = prisma.$queryRaw`SELECT 1`.then(
        () => true,
        () => false,
      );
      try {
        return await Promise.race([ping, timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
