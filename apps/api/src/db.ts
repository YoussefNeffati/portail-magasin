import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

/**
 * Client Prisma. Sur Azure, `password` fournit le jeton Entra ID de l'identité managée à chaque
 * nouvelle connexion (DATABASE_AUTH=managed-identity) : aucun mot de passe dans la configuration.
 */
export function createPrismaClient(
  databaseUrl: string,
  password?: () => Promise<string>,
): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: databaseUrl, ...(password ? { password } : {}) }),
  });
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
