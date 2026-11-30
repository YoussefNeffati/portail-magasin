import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEntity, createPerson, TEST_PASSWORD, TestClient } from '../test/fixtures.js';
import { describeDb, testApp, testPrisma } from '../test/helpers.js';
import { sanitizeForAudit } from './audit-service.js';

const prisma = testPrisma();

describe('sanitizeForAudit', () => {
  it('masque les champs sensibles à tous les niveaux', () => {
    expect(
      sanitizeForAudit({
        login: 'a@example.test',
        passwordHash: '$argon2id$...',
        nested: {
          mfaSecretEnc: 'v1.x',
          accessCode: 'ABCD',
          csrfToken: 't',
          items: [{ token: 'x' }],
        },
        when: new Date('2026-01-01T00:00:00Z'),
      }),
    ).toEqual({
      login: 'a@example.test',
      passwordHash: '[masqué]',
      nested: {
        mfaSecretEnc: '[masqué]',
        accessCode: '[masqué]',
        csrfToken: '[masqué]',
        items: [{ token: '[masqué]' }],
      },
      when: '2026-01-01T00:00:00.000Z',
    });
  });
});

describeDb('journal d’audit (intégration)', () => {
  let app: FastifyInstance;
  let admin: TestClient;
  let adminLogin: string;

  beforeAll(async () => {
    app = await testApp();
    const entity = await createEntity(prisma);
    const person = await createPerson(prisma, {
      role: 'ADMIN',
      legalEntityIds: [entity.id],
      mfa: true,
    });
    adminLogin = person.email;
    admin = new TestClient(app);
    await admin.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
  });

  afterAll(async () => {
    await app.close();
  });

  it('trace la connexion avec l’adresse IP et le navigateur', async () => {
    const entry = await prisma.auditLog.findFirst({
      where: { action: 'auth.login', actorLabel: adminLogin, outcome: 'SUCCESS' },
    });
    expect(entry?.ip).toBe(admin.ip);
    expect(entry?.correlationId).toBeTruthy();
  });

  it('filtre les entrées et trace la consultation du journal', async () => {
    const response = await admin.get(
      `/admin/audit?actor=${encodeURIComponent(adminLogin)}&action=auth.&pageSize=10`,
    );
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      items: { action: string; actorLabel: string }[];
      total: number;
    }>();
    expect(body.total).toBeGreaterThan(0);
    expect(
      body.items.every((item) => item.action.startsWith('auth.') && item.actorLabel === adminLogin),
    ).toBe(true);
    const read = await prisma.auditLog.findFirst({
      where: { action: 'read', resourceType: 'audit-log', actorLabel: adminLogin },
    });
    expect(read).not.toBeNull();
  });

  it('trace les refus d’accès', async () => {
    const entity = await createEntity(prisma);
    const person = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entity.id] });
    const client = new TestClient(app);
    await client.loginFully(person.email, TEST_PASSWORD);
    expect((await client.get('/admin/audit')).statusCode).toBe(403);
    const denied = await prisma.auditLog.findFirst({
      where: { action: 'access.denied', actorLabel: person.email },
    });
    expect(denied?.outcome).toBe('DENIED');
  });

  it('est impossible à modifier ou à supprimer, même directement en base', async () => {
    const entry = await prisma.auditLog.findFirstOrThrow({ where: { actorLabel: adminLogin } });
    await expect(
      prisma.auditLog.update({ where: { id: entry.id }, data: { action: 'falsifié' } }),
    ).rejects.toThrow();
    await expect(prisma.auditLog.deleteMany({ where: { id: entry.id } })).rejects.toThrow();
    expect((await prisma.auditLog.findUniqueOrThrow({ where: { id: entry.id } })).action).toBe(
      entry.action,
    );
  });

  it('n’expose aucune route d’écriture sur le journal', () => {
    const writes = app.routeRegistry.filter(
      (route) =>
        route.url.startsWith('/admin/audit') && route.method !== 'GET' && route.method !== 'HEAD',
    );
    expect(writes).toEqual([]);
  });
});
