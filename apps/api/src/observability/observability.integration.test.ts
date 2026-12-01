import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { AppError } from '../errors.js';
import { createEntity, createPerson, TEST_PASSWORD, TestClient } from '../test/fixtures.js';
import { describeDb, MemoryMailbox, testApp, testConfig, testPrisma } from '../test/helpers.js';

const prisma = testPrisma();
const TOKEN = 'jeton-de-supervision-fictif-de-32-caracteres-au-moins';
const OPS = 'exploitation@example.test';

describeDb('supervision : métriques et alertes (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let admin: TestClient;
  let adminEmail: string;

  beforeAll(async () => {
    app = await testApp({
      mailbox,
      config: testConfig({
        METRICS_TOKEN: TOKEN,
        OPS_ALERT_EMAILS: OPS,
        ALERT_SERVER_ERRORS: '3',
        ALERT_LOGIN_FAILURES: '3',
        ALERT_QUEUE_DELAY_MINUTES: '15',
      }),
      extraRoutes: (instance) => {
        instance.get('/test/panne', { config: { access: { public: true } } }, () => {
          throw new AppError('INTERNAL_ERROR');
        });
      },
    });
    const entity = await createEntity(prisma);
    const person = await createPerson(prisma, {
      role: 'ADMIN',
      legalEntityIds: [entity.id],
      mfa: true,
    });
    adminEmail = person.email;
    admin = new TestClient(app);
    await admin.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    mailbox.sent.length = 0;
    // Chaque test part d'une mémoire d'alertes vide et d'une file propre.
    await prisma.setting.deleteMany({ where: { key: 'ops.alerts.lastSent' } });
    await prisma.mailOutbox.deleteMany({ where: { subject: { startsWith: '[test-alerte]' } } });
  });

  const alertsTo = () => mailbox.sent.filter((mail) => mail.to.includes(OPS));

  it('/metrics : jeton obligatoire, aucune donnée personnelle', async () => {
    expect((await app.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/metrics',
          headers: { authorization: 'Bearer mauvais-jeton' },
        })
      ).statusCode,
    ).toBe(401);
    await admin.get('/stores');
    const response = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('portail_requests_total{category="read",status="2xx"}');
    expect(response.body).toContain('portail_request_duration_ms_bucket');
    expect(response.body).toContain('portail_mail_queue_delay_minutes');
    expect(response.body).not.toContain(adminEmail);
    expect(response.body).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it('/metrics est introuvable sans jeton configuré', async () => {
    const plain = await testApp();
    expect((await plain.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(404);
    await plain.close();
  });

  it('erreurs 5xx : une alerte, puis pas de répétition pendant une heure', async () => {
    for (let index = 0; index < 3; index += 1)
      expect((await app.inject({ method: 'GET', url: '/test/panne' })).statusCode).toBe(500);
    const fired = await app.services.alerts.evaluate();
    expect(fired.map((alert) => alert.rule)).toContain('SERVER_ERRORS');
    const mail = alertsTo().at(-1);
    expect(mail?.subject).toBe('[Portail magasin] ALERTE – Erreurs serveur (5xx) en hausse');
    expect(mail?.text).toContain('runbook');
    const count = alertsTo().length;
    expect(await app.services.alerts.evaluate()).toEqual([]);
    expect(alertsTo()).toHaveLength(count);
  });

  it('mails en échec et file en retard', async () => {
    await prisma.mailOutbox.createMany({
      data: [
        {
          sender: 'noreply',
          to: ['x@example.test'],
          cc: [],
          subject: '[test-alerte] échec',
          text: 'x',
          status: 'FAILED',
        },
        {
          sender: 'noreply',
          to: ['x@example.test'],
          cc: [],
          subject: '[test-alerte] en retard',
          text: 'x',
          status: 'PENDING',
          nextAttemptAt: new Date(Date.now() - 30 * 60_000),
        },
      ],
    });
    const rules = (await app.services.alerts.evaluate()).map((alert) => alert.rule);
    expect(rules).toEqual(expect.arrayContaining(['MAIL_FAILURES', 'QUEUE_DELAY']));
    expect(alertsTo().map((mail) => mail.subject)).toEqual(
      expect.arrayContaining([
        '[Portail magasin] ALERTE – Échecs d’envoi de mail',
        '[Portail magasin] ALERTE – File des mails en retard',
      ]),
    );
    // Le corps ne contient aucune adresse ni objet des mails concernés.
    for (const mail of alertsTo()) expect(mail.text).not.toContain('x@example.test');
  });

  it('échecs de connexion anormaux', async () => {
    for (let index = 0; index < 3; index += 1)
      await new TestClient(app).login('inconnu@example.test', 'mauvais mot de passe fictif');
    const rules = (await app.services.alerts.evaluate()).map((alert) => alert.rule);
    expect(rules).toContain('LOGIN_FAILURES');
  });

  it('alerte de test déclenchée volontairement par l’administrateur, et reçue', async () => {
    const response = await admin.post('/admin/alerts/test');
    expect(response.statusCode).toBe(204);
    const mail = alertsTo().at(-1);
    expect(mail?.subject).toBe('[Portail magasin] ALERTE – Alerte de test');
    const trace = await prisma.auditLog.findFirst({
      where: { action: 'ops.alert.test' },
      orderBy: { occurredAt: 'desc' },
    });
    expect(trace).not.toBeNull();
  });
});
