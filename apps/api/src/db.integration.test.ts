import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { createPrismaClient, poolConfig, prismaDatabaseHealth } from './db.js';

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

  it('se connecte avec un mot de passe fourni par une fonction (jeton d’identité managée)', async () => {
    const withoutPassword = new URL(url ?? '');
    const secret = decodeURIComponent(withoutPassword.password);
    withoutPassword.password = '';
    let calls = 0;
    const tokenPrisma = createPrismaClient(withoutPassword.toString(), () => {
      calls += 1;
      return Promise.resolve(secret);
    });
    try {
      expect(await prismaDatabaseHealth(tokenPrisma).isReachable()).toBe(true);
      expect(calls).toBeGreaterThan(0);
    } finally {
      await tokenPrisma.$disconnect();
    }
  });
});

describe('poolConfig', () => {
  const azureUrl = 'postgresql://portail-dev-id@serveur.example.test:5432/portail?sslmode=require';
  const token = () => Promise.resolve('jeton');

  it('garde le mot de passe fourni par une fonction (pg l’écrase sinon avec celui de l’adresse)', () => {
    const client = new pg.Client(poolConfig(azureUrl, token));
    expect(client.password).toBe(token);
    // Ce que fait pg avec l'adresse complète : la fonction est perdue (cause de l'incident).
    const lost = new pg.Client({ connectionString: azureUrl, password: token });
    expect(lost.password).not.toBe(token);
  });

  it('décompose l’adresse et active TLS avec vérification pour sslmode=require', () => {
    expect(poolConfig(azureUrl, token)).toEqual({
      host: 'serveur.example.test',
      port: 5432,
      user: 'portail-dev-id',
      database: 'portail',
      password: token,
      ssl: true,
    });
    expect(poolConfig('postgresql://u@h/base', token)).not.toHaveProperty('ssl');
    expect(poolConfig(azureUrl)).toEqual({ connectionString: azureUrl });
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
