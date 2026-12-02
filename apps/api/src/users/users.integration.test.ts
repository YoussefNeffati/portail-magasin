import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultPermissionGrants } from '../policy/defaults.js';
import {
  createEntity,
  createOrgPerson,
  createPerson,
  createStore,
  createStoreAccount,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { describeDb, MemoryMailbox, testApp, testPrisma } from '../test/helpers.js';
import { toCsv } from './user-admin-service.js';

const prisma = testPrisma();
const email = (label: string) => `${label}.${randomUUID().slice(0, 8)}@example.test`;

describeDb('administration des comptes (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let entityA: { id: string };
  let entityB: { id: string };
  let admin: TestClient;
  let drh: TestClient;
  let drhUserId: string;

  beforeAll(async () => {
    app = await testApp({ mailbox });
    entityA = await createEntity(prisma, 'Entité A');
    entityB = await createEntity(prisma, 'Entité B');
    const adminPerson = await createPerson(prisma, {
      role: 'ADMIN',
      legalEntityIds: [entityA.id, entityB.id],
      mfa: true,
    });
    admin = new TestClient(app);
    await admin.loginFully(adminPerson.email, TEST_PASSWORD, adminPerson.mfaSecret);
    const drhPerson = await createPerson(prisma, {
      role: 'HQ_HR',
      legalEntityIds: [entityA.id, entityB.id],
      mfa: true,
      personalPermissions: ['users.manage.limited'],
    });
    drhUserId = drhPerson.user.id;
    drh = new TestClient(app);
    await drh.loginFully(drhPerson.email, TEST_PASSWORD, drhPerson.mfaSecret);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('comptes personnels', () => {
    it('crée un compte, envoie un lien d’activation et trace l’action', async () => {
      const address = email('nouveau');
      const response = await admin.post('/admin/users', {
        kind: 'PERSON',
        email: address.toUpperCase(),
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'HQ_TECH',
        legalEntityIds: [entityA.id, entityB.id],
      });
      expect(response.statusCode).toBe(201);
      const { user } = response.json<{
        user: { id: string; login: string; spaces: string[]; activated: boolean };
      }>();
      expect(user).toMatchObject({ login: address, spaces: ['TECHNICAL'], activated: false });
      expect(mailbox.linkTokenTo(address)).toBeDefined();
      const audit = await prisma.auditLog.findFirst({
        where: { action: 'user.create', resourceId: user.id },
      });
      expect(audit?.outcome).toBe('SUCCESS');
    });

    it('refuse un doublon d’adresse', async () => {
      const existing = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const response = await admin.post('/admin/users', {
        kind: 'PERSON',
        email: existing.email,
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'MRDR',
        legalEntityIds: [entityA.id],
      });
      expect(response.statusCode).toBe(409);
    });

    it('siège en consultation : une ou les deux entités (B7)', async () => {
      const base = { kind: 'PERSON', firstName: 'Prénom', lastName: 'Fictif', role: 'HQ_CONSULT' };
      for (const legalEntityIds of [[entityA.id], [entityA.id, entityB.id]]) {
        const response = await admin.post('/admin/users', {
          ...base,
          email: email('consultation'),
          legalEntityIds,
        });
        expect(response.statusCode).toBe(201);
        expect(
          response.json<{ user: { legalEntityIds: string[] } }>().user.legalEntityIds,
        ).toHaveLength(legalEntityIds.length);
      }
    });

    it('relie un MR / DR à une fiche de l’organigramme de sa seule entité', async () => {
      const ficheB = await createOrgPerson(prisma, { legalEntityId: entityB.id });
      const ficheA = await createOrgPerson(prisma, { legalEntityId: entityA.id });
      const base = { kind: 'PERSON', firstName: 'Prénom', lastName: 'Fictif', role: 'MRDR' };
      const twoEntities = await admin.post('/admin/users', {
        ...base,
        email: email('mr'),
        legalEntityIds: [entityA.id, entityB.id],
        personId: ficheA.id,
      });
      expect(twoEntities.statusCode).toBe(400);
      const withoutFiche = await admin.post('/admin/users', {
        ...base,
        email: email('mr'),
        legalEntityIds: [entityA.id],
      });
      expect(withoutFiche.statusCode).toBe(400);
      const crossEntity = await admin.post('/admin/users', {
        ...base,
        email: email('mr'),
        legalEntityIds: [entityA.id],
        personId: ficheB.id,
      });
      expect(crossEntity.statusCode).toBe(400);
      expect(crossEntity.body).toContain('autre entité');
      const ok = await admin.post('/admin/users', {
        ...base,
        email: email('mr'),
        legalEntityIds: [entityA.id],
        personId: ficheA.id,
      });
      expect(ok.statusCode).toBe(201);
      expect(ok.json<{ user: { personId: string } }>().user.personId).toBe(ficheA.id);
      const taken = await admin.post('/admin/users', {
        ...base,
        email: email('mr'),
        legalEntityIds: [entityA.id],
        personId: ficheA.id,
      });
      expect(taken.statusCode).toBe(409);
    });

    it('désactive immédiatement un compte : ses sessions sont fermées', async () => {
      const person = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const session = new TestClient(app);
      await session.loginFully(person.email, TEST_PASSWORD);
      expect((await session.get('/stores')).statusCode).toBe(200);
      const response = await admin.post(`/admin/users/${person.user.id}/deactivate`);
      expect(response.json()).toMatchObject({ isActive: false });
      expect((await session.get('/stores')).statusCode).toBe(401);
      expect((await new TestClient(app).login(person.email, TEST_PASSWORD)).statusCode).toBe(401);
    });

    it('modifie le profil et ferme les sessions quand le rôle change', async () => {
      const person = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const session = new TestClient(app);
      await session.loginFully(person.email, TEST_PASSWORD);
      const response = await admin.request({
        method: 'PATCH',
        url: `/admin/users/${person.user.id}`,
        payload: { role: 'HQ_CONSULT' },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        role: 'HQ_CONSULT',
        spaces: ['TECHNICAL', 'IT'],
        personId: null,
      });
      expect((await session.get('/stores')).statusCode).toBe(401);
    });

    it('signale les comptes sans connexion depuis 90 jours', async () => {
      const person = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      await prisma.user.update({
        where: { id: person.user.id },
        data: { lastLoginAt: new Date(Date.now() - 100 * 86_400_000) },
      });
      const detail = (await admin.get(`/admin/users/${person.user.id}`)).json<{
        inactiveAlert: boolean;
      }>();
      expect(detail.inactiveAlert).toBe(true);
      const list = (
        await admin.get(
          `/admin/users?inactiveOnly=true&pageSize=100&q=${encodeURIComponent(person.email)}`,
        )
      ).json<{
        items: { id: string }[];
      }>();
      expect(list.items.map((user) => user.id)).toEqual([person.user.id]);
    });

    it('exporte les comptes actifs en CSV, sans injection de formule', async () => {
      const person = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      await prisma.user.update({
        where: { id: person.user.id },
        data: { firstName: '=HYPERLINK("x")' },
      });
      const response = await admin.get('/admin/users/export.csv');
      expect(response.headers['content-type']).toContain('text/csv');
      expect(response.headers['content-disposition']).toMatch(
        /attachment; filename="comptes-actifs-/,
      );
      expect(response.body.startsWith('\uFEFFIdentifiant;')).toBe(true);
      expect(response.body).toContain(person.email);
      expect(response.body).toContain(`"'=HYPERLINK(""x"")"`);
      expect(response.body).not.toContain('$argon2');
      expect(await prisma.auditLog.count({ where: { action: 'user.export' } })).toBeGreaterThan(0);
    });
  });

  describe('comptes magasin', () => {
    it('crée un compte magasin : lien d’activation à l’adresse du magasin, aucun secret renvoyé', async () => {
      const store = await createStore(prisma, entityA.id);
      const response = await admin.post('/admin/users', {
        kind: 'STORE_ACCOUNT',
        storeId: store.id,
      });
      expect(response.statusCode).toBe(201);
      const body = response.json<{ user: { id: string; activated: boolean } }>();
      expect(Object.keys(body)).toEqual(['user']);
      expect(body.user.activated).toBe(false);
      // Le magasin choisit son mot de passe avec le lien reçu sur son adresse.
      const token = mailbox.linkTokenTo(store.email ?? '');
      expect(token).toBeDefined();
      expect(mailbox.lastTo(store.email ?? '')?.text).toContain(store.gescode);
      const anonymous = new TestClient(app);
      expect(
        (
          await anonymous.post('/auth/activate', {
            token,
            password: 'mot de passe du magasin fictif',
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (await new TestClient(app).login(store.gescode, 'mot de passe du magasin fictif'))
          .statusCode,
      ).toBe(200);
      expect(
        (await admin.post('/admin/users', { kind: 'STORE_ACCOUNT', storeId: store.id })).statusCode,
      ).toBe(409);
    });

    it('magasin sans e-mail : création refusée, réinitialisation refusée sans couper l’accès', async () => {
      const store = await createStore(prisma, entityA.id);
      await prisma.store.update({ where: { id: store.id }, data: { email: null } });
      const created = await admin.post('/admin/users', {
        kind: 'STORE_ACCOUNT',
        storeId: store.id,
      });
      expect(created.statusCode).toBe(400);
      expect(created.json<{ error: { message: string } }>().error.message).toMatch(
        /n’a pas d’adresse e-mail/,
      );
      const account = await createStoreAccount(prisma, store);
      const detail = await admin.get(`/admin/users/${account.user.id}`);
      expect(detail.json<{ storeEmailMissing: boolean }>().storeEmailMissing).toBe(true);
      expect(
        (await admin.post(`/admin/users/${account.user.id}/store-password-reset`)).statusCode,
      ).toBe(400);
      expect((await new TestClient(app).login(account.gescode, account.password)).statusCode).toBe(
        200,
      );
    });

    it('réinitialisation par la DRH : l’ancien mot de passe cesse aussitôt, sessions fermées, lien au magasin', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      const shop = new TestClient(app);
      await shop.loginFully(account.gescode, account.password);
      const reset = await drh.post(`/admin/users/${account.user.id}/store-password-reset`);
      expect(reset.statusCode).toBe(204);
      expect((await shop.get('/stores')).statusCode).toBe(401);
      expect((await new TestClient(app).login(account.gescode, account.password)).statusCode).toBe(
        401,
      );
      const token = mailbox.linkTokenTo(store.email ?? '');
      expect(
        (
          await new TestClient(app).post('/auth/activate', {
            token,
            password: 'nouveau mot de passe du magasin',
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (await new TestClient(app).login(account.gescode, 'nouveau mot de passe du magasin'))
          .statusCode,
      ).toBe(200);
      expect(
        await prisma.auditLog.count({
          where: { action: 'user.store_password.reset', resourceId: account.user.id },
        }),
      ).toBe(1);
    });

    it('le déblocage remet les compteurs à zéro', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      await prisma.user.update({
        where: { id: account.user.id },
        data: { failedAttempts: 12, failureAlertSentAt: new Date() },
      });
      expect((await drh.post(`/admin/users/${account.user.id}/unlock`)).statusCode).toBe(204);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } });
      expect(user).toMatchObject({ failedAttempts: 0, failureAlertSentAt: null });
    });
  });

  describe('compte DRH (users.manage.limited)', () => {
    it('crée un compte siège ou magasin', async () => {
      const response = await drh.post('/admin/users', {
        kind: 'PERSON',
        email: email('rh'),
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'HQ_HR',
        legalEntityIds: [entityA.id],
        spaces: ['HR', 'FINANCE'],
      });
      expect(response.statusCode).toBe(201);
      // Les espaces demandés sont ignorés : le compte DRH applique ceux du rôle.
      expect(response.json<{ user: { spaces: string[] } }>().user.spaces).toEqual(['HR']);
    });

    it('ne peut pas créer de compte administrateur ou direction', async () => {
      for (const role of ['ADMIN', 'DIRECTION']) {
        const response = await drh.post('/admin/users', {
          kind: 'PERSON',
          email: email('interdit'),
          firstName: 'Prénom',
          lastName: 'Fictif',
          role,
          legalEntityIds: [entityA.id],
        });
        expect(response.statusCode, role).toBe(403);
      }
    });

    it('ne peut pas modifier des droits ni désactiver un administrateur', async () => {
      const person = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const patch = await drh.request({
        method: 'PATCH',
        url: `/admin/users/${person.user.id}`,
        payload: { role: 'HQ_TECH' },
      });
      expect(patch.statusCode).toBe(403);
      const grant = await drh.request({
        method: 'PUT',
        url: '/admin/permissions',
        payload: { role: 'STORE', permission: 'stats', granted: true },
      });
      expect(grant.statusCode).toBe(403);
      const otherAdmin = await createPerson(prisma, {
        role: 'ADMIN',
        legalEntityIds: [entityA.id],
      });
      expect((await drh.post(`/admin/users/${otherAdmin.user.id}/deactivate`)).statusCode).toBe(
        403,
      );
      expect((await drh.post(`/admin/users/${otherAdmin.user.id}/mfa-reset`)).statusCode).toBe(403);
      expect((await drh.post(`/admin/users/${drhUserId}/deactivate`)).statusCode).toBe(403);
    });

    it('désactive un compte siège', async () => {
      const person = await createPerson(prisma, { role: 'HQ_TECH', legalEntityIds: [entityA.id] });
      expect((await drh.post(`/admin/users/${person.user.id}/deactivate`)).statusCode).toBe(200);
    });
  });

  describe('droits par profil', () => {
    it('la migration de données charge exactement les droits par défaut', async () => {
      const key = (grant: { role: string; permission: string }) =>
        `${grant.role}:${grant.permission}`;
      const inDb = (await prisma.permissionGrant.findMany()).map(key).sort();
      expect(inDb).toEqual(defaultPermissionGrants().map(key).sort());
    });

    it('protège le droit admin de l’administrateur', async () => {
      const response = await admin.request({
        method: 'PUT',
        url: '/admin/permissions',
        payload: { role: 'ADMIN', permission: 'admin', granted: false },
      });
      expect(response.statusCode).toBe(403);
    });

    it('un droit accordé à un profil s’applique tout de suite et est tracé', async () => {
      // Droit qu'aucune route n'utilise encore : pas d'interférence avec les tests de périmètre
      // qui tournent en parallèle sur la même base.
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      const shop = new TestClient(app);
      await shop.loginFully(account.gescode, account.password);
      const permissionsOf = async () =>
        (await shop.get('/auth/session')).json<{ permissions: string[] }>().permissions;
      expect(await permissionsOf()).not.toContain('stats');
      const grant = { role: 'STORE', permission: 'stats' };
      expect(
        (
          await admin.request({
            method: 'PUT',
            url: '/admin/permissions',
            payload: { ...grant, granted: true },
          })
        ).statusCode,
      ).toBe(204);
      try {
        expect(await permissionsOf()).toContain('stats');
      } finally {
        await admin.request({
          method: 'PUT',
          url: '/admin/permissions',
          payload: { ...grant, granted: false },
        });
      }
      expect(await permissionsOf()).not.toContain('stats');
      expect(
        await prisma.auditLog.count({
          where: { action: 'permission.grant', resourceId: 'STORE:stats' },
        }),
      ).toBeGreaterThan(0);
    });
  });
});

describe('toCsv', () => {
  it('échappe guillemets, séparateurs et formules', () => {
    expect(toCsv([['a;b', 'dit "x"', '+1', '-2', '@x', 'simple']])).toBe(
      '\uFEFF"a;b";"dit ""x""";\'+1;\'-2;\'@x;simple\r\n',
    );
  });
});
