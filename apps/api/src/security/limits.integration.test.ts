import { apiErrorSchema } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEntity, createPerson, TEST_PASSWORD, TestClient } from '../test/fixtures.js';
import { describeDb, testApp, testConfig, testPrisma } from '../test/helpers.js';
import { RATE_PER_MINUTE, rateCategory } from './limits.js';

const prisma = testPrisma();

describe('catégories de limitation', () => {
  it('classe les routes sensibles', () => {
    expect(rateCategory('POST', '/auth/login')).toBe('auth');
    expect(rateCategory('POST', '/interventions/:id/attachments')).toBe('upload');
    expect(rateCategory('POST', '/documents')).toBe('upload');
    expect(rateCategory('GET', '/exports/interventions.xlsx')).toBe('export');
    expect(rateCategory('GET', '/documents/:id/download')).toBe('export');
    expect(rateCategory('GET', '/search')).toBe('search');
    expect(rateCategory('PATCH', '/stores/:id')).toBe('write');
    expect(rateCategory('GET', '/stores')).toBe('read');
    expect(rateCategory('GET', '/health')).toBeNull();
  });
});

describeDb('limitation de débit (intégration)', () => {
  let app: FastifyInstance;
  let first: TestClient;
  let second: TestClient;

  beforeAll(async () => {
    app = await testApp({ config: testConfig({ RATE_LIMITS: 'on' }) });
    const entity = await createEntity(prisma);
    const login = async () => {
      const person = await createPerson(prisma, {
        role: 'ADMIN',
        legalEntityIds: [entity.id],
        mfa: true,
      });
      const client = new TestClient(app);
      await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
      return client;
    };
    first = await login();
    second = await login();
  });

  afterAll(async () => {
    await app.close();
  });

  it('coupe la recherche au-delà du plafond, par utilisateur, avec un message en français', async () => {
    const statuses: number[] = [];
    for (let index = 0; index <= RATE_PER_MINUTE.search; index += 1)
      statuses.push((await first.get('/search?q=fictif')).statusCode);
    expect(statuses.slice(0, RATE_PER_MINUTE.search).every((status) => status === 200)).toBe(true);
    const blocked = await first.get('/search?q=fictif');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    const body = apiErrorSchema.parse(blocked.json());
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.message).toMatch(/Réessayez/);
    // Un autre utilisateur (même adresse IP, cas du siège) n'est pas pénalisé.
    expect((await second.get('/search?q=fictif')).statusCode).toBe(200);
    // Les sondes de santé ne sont jamais limitées.
    for (let index = 0; index < 50; index += 1)
      expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
  });

  it('limite les routes d’authentification par adresse IP', async () => {
    const send = () =>
      app.inject({
        method: 'POST',
        url: '/auth/password-reset/request',
        remoteAddress: '192.0.2.77',
        payload: { email: 'inconnu@example.test' },
      });
    for (let index = 0; index < RATE_PER_MINUTE.auth; index += 1)
      expect((await send()).statusCode).not.toBe(429);
    expect((await send()).statusCode).toBe(429);
  });
});
