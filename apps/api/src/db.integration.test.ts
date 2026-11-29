import { afterAll, describe, expect, it } from 'vitest';
import { createPrismaClient, prismaDatabaseHealth } from './db.js';

/**
 * Test contre une vraie base PostgreSQL : exécuté seulement si TEST_DATABASE_URL est défini
 * (c'est le cas en CI, avec le service PostgreSQL).
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('base de données (intégration)', () => {
  const prisma = createPrismaClient(url ?? '');
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('répond au ping de /ready', async () => {
    expect(await prismaDatabaseHealth(prisma).isReachable()).toBe(true);
  });
});

describe('prismaDatabaseHealth', () => {
  it('répond faux quand la base est injoignable', async () => {
    const prisma = createPrismaClient('postgresql://nobody:nothing@127.0.0.1:1/absent');
    try {
      expect(await prismaDatabaseHealth(prisma, 1500).isReachable()).toBe(false);
    } finally {
      await prisma.$disconnect();
    }
  });
});
