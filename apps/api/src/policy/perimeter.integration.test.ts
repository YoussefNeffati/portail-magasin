import { randomUUID } from 'node:crypto';
import { apiErrorSchema, DEFAULT_ERROR_MESSAGES, ROLES, type Role } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createEntity,
  createPerson,
  createStore,
  createStoreAccount,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { describeDb, testApp, testPrisma } from '../test/helpers.js';
import { requiredPermissions, type RegisteredRoute } from './access.js';
import { defaultPermissionGrants } from './defaults.js';

const prisma = testPrisma();

/** Routes qui ferment la session : testées à part pour ne pas casser la suite. */
const SESSION_ENDING = new Set(['/auth/logout', '/auth/logout-all']);

function concreteUrl(route: RegisteredRoute): string {
  return route.url.replace(/:[A-Za-z]+/g, randomUUID());
}

function isAccessDenial(body: string): boolean {
  try {
    const { error } = apiErrorSchema.parse(JSON.parse(body));
    return (
      error.code === 'UNAUTHENTICATED' ||
      error.code === 'MFA_REQUIRED' ||
      (error.code === 'FORBIDDEN' && error.message === DEFAULT_ERROR_MESSAGES.FORBIDDEN)
    );
  } catch {
    return false;
  }
}

describeDb('périmètre et droits (intégration)', () => {
  let app: FastifyInstance;
  let entityA: { id: string };
  let entityB: { id: string };
  let storeA1: Awaited<ReturnType<typeof createStore>>;
  let storeA2: Awaited<ReturnType<typeof createStore>>;
  let storeB1: Awaited<ReturnType<typeof createStore>>;
  const clients = new Map<Role, TestClient>();

  /** Un utilisateur par rôle, tous limités à l'entité A (MR/DR : un seul magasin). */
  beforeAll(async () => {
    app = await testApp();
    entityA = await createEntity(prisma, 'Entité A');
    entityB = await createEntity(prisma, 'Entité B');
    storeA1 = await createStore(prisma, entityA.id);
    storeA2 = await createStore(prisma, entityA.id);
    storeB1 = await createStore(prisma, entityB.id);

    for (const role of ROLES) {
      const client = new TestClient(app);
      if (role === 'STORE') {
        const account = await createStoreAccount(prisma, storeA1);
        await client.loginFully(account.gescode, account.accessCode);
      } else {
        const person = await createPerson(prisma, {
          role,
          legalEntityIds: [entityA.id],
          ...(role === 'MRDR' ? { managedStoreIds: [storeA1.id] } : {}),
          mfa: true,
        });
        await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
      }
      clients.set(role, client);
    }
  });

  afterAll(async () => {
    await app.close();
  });

  const client = (role: Role): TestClient => {
    const found = clients.get(role);
    if (!found) throw new Error(`Client ${role} absent`);
    return found;
  };

  it('couvre toutes les routes déclarées', () => {
    const protectedRoutes = app.routeRegistry.filter((route) => !('public' in route.access));
    expect(protectedRoutes.length).toBeGreaterThan(10);
  });

  it('refuse toute route non publique sans session', async () => {
    for (const route of app.routeRegistry) {
      if ('public' in route.access || route.method === 'HEAD') continue;
      const response = await app.inject({ method: route.method as 'GET', url: concreteUrl(route) });
      expect(response.statusCode, `${route.method} ${route.url}`).toBe(401);
    }
  });

  describe.each(ROLES)('profil %s', (role) => {
    it('accède exactement aux routes que ses droits par défaut autorisent', async () => {
      const granted = new Set(
        defaultPermissionGrants()
          .filter((grant) => grant.role === role)
          .map((grant) => grant.permission),
      );
      for (const route of app.routeRegistry) {
        if ('public' in route.access || route.method === 'HEAD' || SESSION_ENDING.has(route.url))
          continue;
        const needed = requiredPermissions(route.access);
        const stages =
          'authenticated' in route.access ? (route.access.stages ?? ['ACTIVE']) : ['ACTIVE'];
        const allowed =
          stages.includes('ACTIVE') && (needed.length === 0 || needed.some((p) => granted.has(p)));
        const response = await client(role).request({
          method: route.method,
          url: concreteUrl(route),
          ...(route.method === 'GET' ? {} : { payload: {} }),
        });
        const label = `${role} ${route.method} ${route.url} → ${response.statusCode}`;
        if (allowed) {
          expect(isAccessDenial(response.body), label).toBe(false);
        } else {
          expect([403], label).toContain(response.statusCode);
          expect(isAccessDenial(response.body), label).toBe(true);
        }
      }
    });
  });

  describe('règles de périmètre (docs/03)', () => {
    const storeIdsOf = async (role: Role) =>
      (await client(role).get('/stores'))
        .json<{ items: { id: string }[] }>()
        .items.map((store) => store.id);

    it('un compte magasin ne voit que son magasin', async () => {
      expect(await storeIdsOf('STORE')).toEqual([storeA1.id]);
    });

    it('un MR / DR ne voit que les magasins de son périmètre', async () => {
      const ids = await storeIdsOf('MRDR');
      expect(ids).toEqual([storeA1.id]);
      expect(ids).not.toContain(storeA2.id);
    });

    it('un profil limité à l’entité A ne voit aucune donnée de l’entité B', async () => {
      for (const role of ROLES) {
        const ids = await storeIdsOf(role);
        expect(ids, role).not.toContain(storeB1.id);
        const entities = (await client(role).get('/legal-entities')).json<{
          items: { id: string }[];
        }>().items;
        expect(
          entities.map((entity) => entity.id),
          role,
        ).toEqual([entityA.id]);
      }
      // Profil siège transverse limité à A : tous les magasins de A, aucun de B.
      const hq = await storeIdsOf('HQ_TECH');
      expect(hq).toEqual(expect.arrayContaining([storeA1.id, storeA2.id]));
    });

    it('l’administration des comptes ne montre ni ne laisse toucher un compte de l’entité B', async () => {
      const outsider = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityB.id],
        managedStoreIds: [storeB1.id],
      });
      const admin = client('ADMIN');
      const list = (await admin.get('/admin/users?status=all&pageSize=100&q=example.test')).json<{
        items: { id: string; legalEntityIds: string[] }[];
      }>();
      expect(list.items.some((user) => user.id === outsider.user.id)).toBe(false);
      expect(list.items.every((user) => user.legalEntityIds.every((id) => id === entityA.id))).toBe(
        true,
      );
      expect((await admin.get(`/admin/users/${outsider.user.id}`)).statusCode).toBe(404);
      expect((await admin.post(`/admin/users/${outsider.user.id}/deactivate`)).statusCode).toBe(
        404,
      );
      const csv = (await admin.get('/admin/users/export.csv')).body;
      expect(csv).not.toContain(outsider.email);
      const create = await admin.post('/admin/users', {
        kind: 'PERSON',
        email: `hors-perimetre.${randomUUID().slice(0, 6)}@example.test`,
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'HQ_TECH',
        legalEntityIds: [entityB.id],
      });
      expect(create.statusCode).toBe(403);
      const storeAccount = await admin.post('/admin/users', {
        kind: 'STORE_ACCOUNT',
        storeId: storeB1.id,
      });
      expect(storeAccount.statusCode).toBe(404);
    });

    it('un HQ_TECH n’a que l’espace Technique, jamais l’espace RH', async () => {
      const session = (await client('HQ_TECH').get('/auth/session')).json<{ spaces: string[] }>();
      expect(session.spaces).toEqual(['TECHNICAL']);
      const hr = (await client('HQ_HR').get('/auth/session')).json<{ spaces: string[] }>();
      expect(hr.spaces).toEqual(['HR']);
    });

    it('un compte magasin n’accède à aucune route d’administration, même en forçant l’URL', async () => {
      for (const url of [
        '/admin/users',
        '/admin/audit',
        '/admin/permissions',
        `/admin/users/${randomUUID()}`,
      ]) {
        expect((await client('STORE').get(url)).statusCode, url).toBe(403);
      }
    });
  });
});

describe('expression du test de périmètre', () => {
  it('détecte un refus de la couche d’accès et ignore un refus métier', () => {
    const denial = JSON.stringify({
      error: { code: 'FORBIDDEN', message: DEFAULT_ERROR_MESSAGES.FORBIDDEN, correlationId: 'x' },
    });
    const business = JSON.stringify({
      error: { code: 'FORBIDDEN', message: 'Refus métier.', correlationId: 'x' },
    });
    expect(isAccessDenial(denial)).toBe(true);
    expect(isAccessDenial(business)).toBe(false);
  });
});
