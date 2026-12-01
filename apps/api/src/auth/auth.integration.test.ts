import { apiErrorSchema } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256 } from './crypto.js';
import {
  createEntity,
  createPerson,
  createStore,
  createStoreAccount,
  nextTotp,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { describeDb, MemoryMailbox, testApp, testConfig, testPrisma } from '../test/helpers.js';
import { totpCode, totpStep } from './totp.js';

const prisma = testPrisma();
const FAKE_REQUEST = { headers: {}, ip: '127.0.0.1', id: 'test' } as never;

describeDb('authentification (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let entityA: { id: string };
  let entityB: { id: string };

  beforeAll(async () => {
    app = await testApp({
      mailbox,
      config: testConfig({
        AUTH_ACCOUNT_FAILURE_THRESHOLD: '3',
        AUTH_STORE_ALERT_THRESHOLD: '5',
        AUTH_BLOCK_BASE_SECONDS: '60',
      }),
    });
    entityA = await createEntity(prisma, 'Entité A');
    entityB = await createEntity(prisma, 'Entité B');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('connexion', () => {
    it('connecte une personne sans double authentification obligatoire', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const client = new TestClient(app);
      const response = await client.login(email, TEST_PASSWORD);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ stage: 'ACTIVE' });
      const cookie = response.cookies.find((c) => c.name === 'portail_session');
      expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
      const session = await client.get('/auth/session');
      expect(session.json()).toMatchObject({
        authenticated: true,
        environment: 'local',
        // Version livrée (commit) : servie aux seules personnes connectées, « local » hors build.
        version: 'local',
        stage: 'ACTIVE',
        user: { login: email },
      });
      // L'environnement est aussi servi sans session (bandeau « DÉMO » sur la page de connexion).
      expect((await app.inject({ method: 'GET', url: '/auth/session' })).json()).toEqual({
        authenticated: false,
        environment: 'local',
      });
    });

    it('pose un cookie Secure et préfixé __Host- en HTTPS', async () => {
      const secureApp = await testApp({
        config: testConfig({ APP_BASE_URL: 'https://portail.example.test' }),
      });
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const response = await new TestClient(secureApp).login(email, TEST_PASSWORD);
      expect(response.cookies[0]).toMatchObject({
        name: '__Host-portail_session',
        secure: true,
        httpOnly: true,
      });
      await secureApp.close();
    });

    it('répond exactement pareil pour un mauvais mot de passe et un compte inconnu', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const wrong = await new TestClient(app).login(email, 'mauvais mot de passe fictif');
      const unknown = await new TestClient(app).login(
        'inconnu@example.test',
        'mauvais mot de passe fictif',
      );
      expect(wrong.statusCode).toBe(401);
      expect(unknown.statusCode).toBe(401);
      const strip = (body: string) => ({
        ...apiErrorSchema.parse(JSON.parse(body)).error,
        correlationId: '',
      });
      expect(strip(wrong.body)).toEqual(strip(unknown.body));
      expect(strip(wrong.body).message).toBe('Identifiant ou mot de passe incorrect.');
    });

    it('refuse un compte désactivé ou non activé avec la même réponse', async () => {
      const inactive = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
        isActive: false,
      });
      const pending = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
        password: null,
      });
      expect((await new TestClient(app).login(inactive.email, TEST_PASSWORD)).statusCode).toBe(401);
      expect((await new TestClient(app).login(pending.email, TEST_PASSWORD)).statusCode).toBe(401);
    });

    it('bloque temporairement un compte après des échecs répétés, même avec le bon mot de passe', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
      });
      for (let i = 0; i < 3; i += 1) {
        expect(
          (await new TestClient(app).login(email, 'mauvais mot de passe fictif')).statusCode,
        ).toBe(401);
      }
      const blocked = await new TestClient(app).login(email, TEST_PASSWORD);
      expect(blocked.statusCode).toBe(429);
      expect(apiErrorSchema.parse(blocked.json()).error.code).toBe('RATE_LIMITED');
      const row = await prisma.loginThrottle.findUnique({
        where: { key: `account:${sha256(email)}` },
      });
      expect(row?.blockedUntil?.getTime()).toBeGreaterThan(Date.now());
      expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).failedAttempts).toBe(
        3,
      );
    });

    it('bloque aussi un compte inconnu (pas d’énumération par le blocage)', async () => {
      for (let i = 0; i < 3; i += 1)
        await new TestClient(app).login('fantome@example.test', 'mauvais mot de passe fictif');
      expect((await new TestClient(app).login('fantome@example.test', 'x')).statusCode).toBe(429);
    });

    it('limite par adresse IP, tous comptes confondus', async () => {
      const ipApp = await testApp({ config: testConfig({ AUTH_IP_FAILURE_THRESHOLD: '2' }) });
      const client = new TestClient(ipApp);
      await client.login('a@example.test', 'mauvais mot de passe fictif');
      await client.login('b@example.test', 'mauvais mot de passe fictif');
      expect((await client.login('c@example.test', 'mauvais mot de passe fictif')).statusCode).toBe(
        429,
      );
      await ipApp.close();
    });

    it('fait tourner la session à la connexion : l’ancien cookie ne fonctionne plus', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const client = new TestClient(app);
      await client.login(email, TEST_PASSWORD);
      const first = client.cookie;
      await client.login(email, TEST_PASSWORD);
      expect(client.cookie).not.toBe(first);
      const old = await app.inject({
        method: 'GET',
        url: '/stores',
        headers: { cookie: first ?? '' },
      });
      expect(old.statusCode).toBe(401);
    });
  });

  describe('sessions', () => {
    it('expire après inactivité', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
      });
      const client = new TestClient(app);
      await client.login(email, TEST_PASSWORD);
      await prisma.session.updateMany({
        where: { userId: user.id },
        data: { lastSeenAt: new Date(Date.now() - 61 * 60_000) },
      });
      expect((await client.get('/stores')).statusCode).toBe(401);
    });

    it('expire à la durée maximale même en cas d’activité', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
      });
      const client = new TestClient(app);
      await client.login(email, TEST_PASSWORD);
      await prisma.session.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await client.get('/stores')).statusCode).toBe(401);
    });

    it('donne aux comptes magasin des sessions courtes (30 min d’inactivité, 12 h maximum)', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      await new TestClient(app).login(account.gescode, account.password);
      const session = await prisma.session.findFirstOrThrow({ where: { userId: account.user.id } });
      expect(session.idleTimeoutMinutes).toBe(30);
      expect(session.expiresAt.getTime() - session.createdAt.getTime()).toBeLessThanOrEqual(
        12 * 3_600_000,
      );
      expect(session.ip).toMatch(/^10\./);
    });

    it('déconnecte la session courante', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const client = new TestClient(app);
      await client.login(email, TEST_PASSWORD);
      const cookie = client.cookie;
      expect((await client.post('/auth/logout')).statusCode).toBe(204);
      const after = await app.inject({
        method: 'GET',
        url: '/stores',
        headers: { cookie: cookie ?? '' },
      });
      expect(after.statusCode).toBe(401);
    });

    it('déconnecte toutes les sessions', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const phone = new TestClient(app);
      const tablet = new TestClient(app);
      await phone.login(email, TEST_PASSWORD);
      await tablet.login(email, TEST_PASSWORD);
      expect((await phone.post('/auth/logout-all')).statusCode).toBe(204);
      expect((await tablet.get('/stores')).statusCode).toBe(401);
    });

    it('refuse une écriture sans jeton CSRF, ou depuis une autre origine', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const client = new TestClient(app);
      await client.login(email, TEST_PASSWORD);
      const noToken = await app.inject({
        method: 'POST',
        url: '/auth/logout-all',
        headers: { cookie: client.cookie ?? '' },
      });
      expect(noToken.statusCode).toBe(403);
      expect(apiErrorSchema.parse(noToken.json()).error.code).toBe('CSRF_INVALID');
      const foreign = await client.request({
        method: 'POST',
        url: '/auth/logout-all',
        headers: { origin: 'https://site-malveillant.example' },
      });
      expect(foreign.statusCode).toBe(403);
    });
  });

  describe('double authentification', () => {
    // Décision de la DSI : imposée à personne par défaut, réimposable par réglage.
    let strict: FastifyInstance;
    beforeAll(async () => {
      strict = await testApp({
        mailbox,
        config: testConfig({ MFA_REQUIRED_ROLES: 'HQ_TECH', MFA_REQUIRED_MULTI_ENTITY: 'true' }),
      });
    });
    afterAll(async () => {
      await strict.close();
    });

    it('par défaut, aucune double authentification imposée, même au siège ou multi-entités', async () => {
      for (const options of [
        { role: 'ADMIN' as const, legalEntityIds: [entityA.id, entityB.id] },
        { role: 'HQ_TECH' as const, legalEntityIds: [entityA.id] },
        { role: 'MRDR' as const, legalEntityIds: [entityA.id, entityB.id] },
      ]) {
        const { email } = await createPerson(prisma, options);
        const client = new TestClient(app);
        expect((await client.login(email, TEST_PASSWORD)).json()).toEqual({ stage: 'ACTIVE' });
        await client.refreshCsrf();
        const session = await client.get('/auth/session');
        expect(session.json<{ user: { mfaRequired: boolean } }>().user.mfaRequired).toBe(false);
      }
    });

    it('elle reste proposée : un compte peut l’activer de lui-même', async () => {
      const { email } = await createPerson(prisma, {
        role: 'HQ_TECH',
        legalEntityIds: [entityA.id],
      });
      const client = new TestClient(app);
      await client.login(email, TEST_PASSWORD);
      await client.refreshCsrf();
      const enrollment = await client.post('/auth/mfa/enrollment');
      expect(enrollment.statusCode).toBe(200);
      const { manualKey } = enrollment.json<{ manualKey: string }>();
      const confirmed = await client.post('/auth/mfa/enrollment/confirm', {
        code: nextTotp(manualKey, 0),
      });
      expect(confirmed.statusCode).toBe(200);
      // Une fois activée, elle est demandée à chaque connexion.
      expect((await new TestClient(app).login(email, TEST_PASSWORD)).json()).toEqual({
        stage: 'MFA_REQUIRED',
      });
    });

    it('réimposée par réglage : enrôlement exigé avant tout accès', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'HQ_TECH',
        legalEntityIds: [entityA.id],
      });
      const client = new TestClient(strict);
      const login = await client.login(email, TEST_PASSWORD);
      expect(login.json()).toEqual({ stage: 'MFA_ENROLLMENT_REQUIRED' });
      const blocked = await client.get('/stores');
      expect(blocked.statusCode).toBe(403);
      expect(apiErrorSchema.parse(blocked.json()).error.code).toBe('MFA_REQUIRED');

      const enrollment = await client.post('/auth/mfa/enrollment');
      expect(enrollment.statusCode).toBe(200);
      const { manualKey, qrCodeDataUrl } = enrollment.json<{
        manualKey: string;
        qrCodeDataUrl: string;
      }>();
      expect(qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
      const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(stored.mfaPendingSecretEnc).not.toContain(manualKey);

      expect(
        (await client.post('/auth/mfa/enrollment/confirm', { code: '000000' })).statusCode,
      ).toBe(400);
      const confirmed = await client.post('/auth/mfa/enrollment/confirm', {
        code: nextTotp(manualKey, 0),
      });
      expect(confirmed.statusCode).toBe(200);
      const { backupCodes } = confirmed.json<{ backupCodes: string[] }>();
      expect(backupCodes).toHaveLength(10);
      await client.refreshCsrf();
      expect((await client.get('/stores')).statusCode).toBe(200);
      const codes = await prisma.mfaBackupCode.findMany({ where: { userId: user.id } });
      expect(codes.every((code) => !backupCodes.includes(code.codeHash))).toBe(true);
    });

    it('réimposée aux profils multi-entités par réglage, même hors liste de rôles', async () => {
      const { email } = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id, entityB.id],
      });
      expect((await new TestClient(strict).login(email, TEST_PASSWORD)).json()).toEqual({
        stage: 'MFA_ENROLLMENT_REQUIRED',
      });
    });

    it('demande le code TOTP, refuse un code faux et le rejeu d’un code', async () => {
      const { email, mfaSecret } = await createPerson(prisma, {
        role: 'ADMIN',
        legalEntityIds: [entityA.id],
        mfa: true,
      });
      const client = new TestClient(app);
      expect((await client.login(email, TEST_PASSWORD)).json()).toEqual({ stage: 'MFA_REQUIRED' });
      expect((await client.get('/stores')).statusCode).toBe(403);
      expect((await client.post('/auth/mfa/verify', { code: '000000' })).statusCode).toBe(401);
      const code = nextTotp(mfaSecret ?? '');
      expect((await client.post('/auth/mfa/verify', { code })).statusCode).toBe(200);

      const replay = new TestClient(app);
      await replay.login(email, TEST_PASSWORD);
      expect((await replay.post('/auth/mfa/verify', { code })).statusCode).toBe(401);
      const older = totpCode(mfaSecret ?? '', totpStep(new Date()));
      expect((await replay.post('/auth/mfa/verify', { code: older })).statusCode).toBe(401);
    });

    it('accepte un code de secours une seule fois', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'HQ_IT',
        legalEntityIds: [entityA.id],
      });
      const client = new TestClient(app);
      await client.login(email, TEST_PASSWORD);
      const { manualKey } = (await client.post('/auth/mfa/enrollment')).json<{
        manualKey: string;
      }>();
      const { backupCodes } = (
        await client.post('/auth/mfa/enrollment/confirm', { code: nextTotp(manualKey, 0) })
      ).json<{
        backupCodes: string[];
      }>();
      const backup = backupCodes[0] ?? '';

      const second = new TestClient(app);
      await second.login(email, TEST_PASSWORD);
      expect(
        (await second.post('/auth/mfa/verify', { code: backup.toLowerCase() })).statusCode,
      ).toBe(200);
      const third = new TestClient(app);
      await third.login(email, TEST_PASSWORD);
      expect((await third.post('/auth/mfa/verify', { code: backup })).statusCode).toBe(401);
      expect(
        await prisma.mfaBackupCode.count({ where: { userId: user.id, usedAt: { not: null } } }),
      ).toBe(1);
    });

    it('n’impose jamais la double authentification à un compte magasin', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      const client = new TestClient(app);
      expect((await client.login(account.gescode, account.password)).json()).toEqual({
        stage: 'ACTIVE',
      });
      expect((await client.post('/auth/mfa/enrollment')).statusCode).toBe(403);
    });
  });

  describe('activation et réinitialisation', () => {
    it('active un compte par lien à usage unique, puis refuse sa réutilisation', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
        password: null,
      });
      await app.services.auth.sendActivation(user.id, FAKE_REQUEST, {
        userId: user.id,
        login: email,
      });
      const token = mailbox.linkTokenTo(email) ?? '';
      expect(token.length).toBeGreaterThan(20);
      expect(mailbox.lastTo(email)?.text).not.toContain('mot de passe :');

      const weak = await app.inject({
        method: 'POST',
        url: '/auth/activate',
        payload: { token, password: 'azerty123456' },
      });
      expect(weak.statusCode).toBe(400);
      expect(weak.json<{ error: { message: string } }>().error.message).toMatch(/trop courant/);

      const ok = await app.inject({
        method: 'POST',
        url: '/auth/activate',
        payload: { token, password: 'une phrase de passe neuve' },
      });
      expect(ok.statusCode).toBe(204);
      const reused = await app.inject({
        method: 'POST',
        url: '/auth/activate',
        payload: { token, password: 'une autre phrase de passe' },
      });
      expect(reused.statusCode).toBe(400);
      expect((await new TestClient(app).login(email, 'une phrase de passe neuve')).statusCode).toBe(
        200,
      );
    });

    it('refuse un lien expiré', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
        password: null,
      });
      await app.services.auth.sendActivation(user.id, FAKE_REQUEST, {
        userId: user.id,
        login: email,
      });
      const token = mailbox.linkTokenTo(email) ?? '';
      await prisma.authToken.updateMany({
        where: { userId: user.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      const response = await app.inject({
        method: 'POST',
        url: '/auth/activate',
        payload: { token, password: 'une phrase de passe neuve' },
      });
      expect(response.statusCode).toBe(400);
    });

    it('réinitialise le mot de passe et ferme les sessions ouvertes', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const open = new TestClient(app);
      await open.login(email, TEST_PASSWORD);

      const request = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/request',
        payload: { identifier: email },
      });
      const unknown = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/request',
        payload: { identifier: 'personne@example.test' },
      });
      expect(request.statusCode).toBe(202);
      expect(unknown.body).toBe(request.body);

      const token = mailbox.linkTokenTo(email) ?? '';
      const confirm = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/confirm',
        payload: { token, password: 'nouvelle phrase de passe fictive' },
      });
      expect(confirm.statusCode).toBe(204);
      expect((await open.get('/stores')).statusCode).toBe(401);
      expect((await new TestClient(app).login(email, TEST_PASSWORD)).statusCode).toBe(401);
      expect(
        (await new TestClient(app).login(email, 'nouvelle phrase de passe fictive')).statusCode,
      ).toBe(200);
      const again = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/confirm',
        payload: { token, password: 'encore une autre phrase' },
      });
      expect(again.statusCode).toBe(400);
    });

    it('mot de passe oublié d’un compte magasin : Gescode saisi, lien à l’adresse du magasin', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      const shop = new TestClient(app);
      await shop.loginFully(account.gescode, account.password);
      const request = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/request',
        payload: { identifier: ` ${account.gescode} ` },
      });
      const unknown = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/request',
        payload: { identifier: '000000001' },
      });
      expect(request.statusCode).toBe(202);
      expect(unknown.body).toBe(request.body);
      const mail = mailbox.lastTo(store.email ?? '');
      expect(mail?.text).toContain(account.gescode);
      const token = mailbox.linkTokenTo(store.email ?? '') ?? '';
      // Mêmes règles que pour une personne : mot de passe courant ou contenant le Gescode refusé.
      const weak = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/confirm',
        payload: { token, password: `magasin ${account.gescode} fictif` },
      });
      expect(weak.statusCode).toBe(400);
      const confirm = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/confirm',
        payload: { token, password: 'phrase choisie par le magasin' },
      });
      expect(confirm.statusCode).toBe(204);
      expect((await shop.get('/stores')).statusCode).toBe(401);
      expect(
        (await new TestClient(app).login(account.gescode, 'phrase choisie par le magasin'))
          .statusCode,
      ).toBe(200);
    });

    it('magasin sans e-mail : même réponse, aucun envoi, demande tracée', async () => {
      const store = await createStore(prisma, entityA.id);
      await prisma.store.update({ where: { id: store.id }, data: { email: null } });
      const account = await createStoreAccount(prisma, store);
      const before = mailbox.sent.length;
      const response = await app.inject({
        method: 'POST',
        url: '/auth/password-reset/request',
        payload: { identifier: account.gescode },
      });
      expect(response.statusCode).toBe(202);
      expect(mailbox.sent.length).toBe(before);
      expect(
        await prisma.auditLog.count({
          where: {
            action: 'auth.password_reset.requested',
            outcome: 'FAILURE',
            actorUserId: account.user.id,
          },
        }),
      ).toBe(1);
    });

    it('un compte magasin change son mot de passe en donnant l’actuel', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      const shop = new TestClient(app);
      await shop.loginFully(account.gescode, account.password);
      expect(
        (
          await shop.post('/auth/password', {
            currentPassword: account.password,
            newPassword: 'nouvelle phrase du magasin',
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (await new TestClient(app).login(account.gescode, 'nouvelle phrase du magasin')).statusCode,
      ).toBe(200);
    });

    it('un lien de réinitialisation ne sert pas à activer (et inversement)', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      await app.inject({
        method: 'POST',
        url: '/auth/password-reset/request',
        payload: { identifier: email },
      });
      const token = mailbox.linkTokenTo(email) ?? '';
      const response = await app.inject({
        method: 'POST',
        url: '/auth/activate',
        payload: { token, password: 'une phrase de passe neuve' },
      });
      expect(response.statusCode).toBe(400);
    });

    it('change le mot de passe en vérifiant l’actuel et ferme les autres sessions', async () => {
      const { email } = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entityA.id] });
      const current = new TestClient(app);
      const other = new TestClient(app);
      await current.login(email, TEST_PASSWORD);
      await other.login(email, TEST_PASSWORD);
      expect(
        (
          await current.post('/auth/password', {
            currentPassword: 'faux',
            newPassword: 'une phrase de passe neuve',
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await current.post('/auth/password', {
            currentPassword: TEST_PASSWORD,
            newPassword: 'une phrase de passe neuve',
          })
        ).statusCode,
      ).toBe(204);
      expect((await current.get('/stores')).statusCode).toBe(200);
      expect((await other.get('/stores')).statusCode).toBe(401);
    });
  });

  describe('comptes magasin', () => {
    it('ne se bloque jamais définitivement et alerte le siège au-delà du seuil', async () => {
      await createPerson(prisma, { role: 'ADMIN', legalEntityIds: [entityA.id], mfa: true });
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      for (let i = 0; i < 5; i += 1) {
        // Chaque essai vient d'une autre adresse : seul le compteur du compte s'accumule.
        await prisma.loginThrottle.deleteMany({
          where: { key: `account:${sha256(account.gescode)}` },
        });
        await new TestClient(app).login(account.gescode, 'mauvais mot de passe fictif');
      }
      const alert = mailbox.sent.find((mail) =>
        mail.text.includes(`compte magasin ${account.gescode}`),
      );
      expect(alert).toBeDefined();
      expect(alert?.text).not.toContain(account.password);

      // Le blocage est temporaire : une fois le délai passé, le bon mot de passe fonctionne.
      await prisma.loginThrottle.updateMany({
        where: { key: `account:${sha256(account.gescode)}` },
        data: { blockedUntil: new Date(Date.now() - 1000) },
      });
      expect((await new TestClient(app).login(account.gescode, account.password)).statusCode).toBe(
        200,
      );
      const user = await prisma.user.findUniqueOrThrow({ where: { id: account.user.id } });
      expect(user.isActive).toBe(true);
      expect(user.failedAttempts).toBe(0);
    });

    it('mot de passe du magasin vérifié à l’identique (casse comprise), Gescode sans espaces', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      expect(
        (await new TestClient(app).login(account.gescode, account.password.toUpperCase()))
          .statusCode,
      ).toBe(401);
      expect(
        (await new TestClient(app).login(` ${account.gescode} `, account.password)).statusCode,
      ).toBe(200);
    });
  });

  describe('aucun secret dans les réponses ni dans le journal', () => {
    it('ne renvoie ni empreinte, ni secret chiffré, ni jeton', async () => {
      const { email, user } = await createPerson(prisma, {
        role: 'ADMIN',
        legalEntityIds: [entityA.id],
        mfa: true,
      });
      const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      const client = new TestClient(app);
      await client.loginFully(
        email,
        TEST_PASSWORD,
        (await createPersonSecret(user.id)) ?? undefined,
      );
      const bodies = [
        (await client.get('/auth/session')).body,
        (await client.get('/admin/users?status=all&pageSize=100')).body,
        (await client.get(`/admin/users/${user.id}`)).body,
        (await client.get('/admin/audit?pageSize=100')).body,
      ].join('\n');
      expect(bodies).not.toContain('$argon2');
      expect(bodies).not.toContain(stored.mfaSecretEnc ?? 'absent');
      expect(bodies).not.toContain(TEST_PASSWORD);
      const sessions = await prisma.session.findMany({ where: { userId: user.id } });
      for (const session of sessions) expect(bodies).not.toContain(session.tokenHash);
    });

    it('masque les champs sensibles dans le journal d’audit', async () => {
      const entries = await prisma.auditLog.findMany({ orderBy: { id: 'desc' }, take: 500 });
      const serialized = JSON.stringify(entries, (_key, value: unknown) =>
        typeof value === 'bigint' ? value.toString() : value,
      );
      expect(serialized).not.toContain('$argon2');
      expect(serialized).not.toContain(TEST_PASSWORD);
      expect(serialized).not.toContain('mauvais mot de passe fictif');
    });
  });

  /** Relit le secret TOTP d'un compte de test (fixture créée avec mfa: true). */
  async function createPersonSecret(userId: string): Promise<string | null> {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { testSecrets } = await import('../test/fixtures.js');
    return user.mfaSecretEnc ? testSecrets.decrypt(user.mfaSecretEnc) : null;
  }
});

describe('identifiant de connexion', () => {
  it('distingue une adresse e-mail d’un Gescode', async () => {
    const { parseIdentifier } = await import('./auth-service.js');
    expect(parseIdentifier(' Personne@Example.TEST ')).toEqual({
      kind: 'PERSON',
      login: 'personne@example.test',
    });
    expect(parseIdentifier(' 12345 ')).toEqual({ kind: 'STORE_ACCOUNT', login: '12345' });
  });
});
