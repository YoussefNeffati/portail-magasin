import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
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
