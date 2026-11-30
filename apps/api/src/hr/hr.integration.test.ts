import type { SanctionDetail } from '@portail/shared';
import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { todayInParis } from '../finance/numbers.js';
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

const prisma = testPrisma();
const DECLARANT = { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Directeur' };
const DECLARANT_QUERY = new URLSearchParams({
  declarantFirstName: DECLARANT.firstName,
  declarantLastName: DECLARANT.lastName,
  declarantJobTitle: DECLARANT.jobTitle,
}).toString();
const PDF = Buffer.from('%PDF-1.4\n% pièce fictive\n');
const TODAY = todayInParis();
// Identité et faits fictifs, repérables pour vérifier qu'ils ne sortent jamais par mail.
const EMPLOYEE = { firstName: 'Salariédémo', lastName: 'Nomfictif', jobTitle: 'Employé' };
const FACTS = 'FAITS-CONFIDENTIELS-DEMO : description fictive des faits.';

describeDb('RH : sanctions et inspection du travail (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let entity: { id: string };
  let otherEntity: { id: string };
  let storeA: Awaited<ReturnType<typeof createStore>>;
  let storeB: Awaited<ReturnType<typeof createStore>>;
  let shopA: TestClient;
  let shopB: TestClient;
  let hr: TestClient;
  let hrUserId: string;
  let hrOther: TestClient;
  let mrA: TestClient;
  let mrB: TestClient;
  let tech: TestClient;
  let admin: TestClient;
  let direction: TestClient;
  let officerEmail: string;
  let managerEmail: string;

  const file = (overrides: Record<string, unknown> = {}, client: TestClient = shopA) =>
    client.post('/hr/sanctions', {
      employee: EMPLOYEE,
      misconductCodes: ['ABSENCE'],
      factsDate: TODAY,
      findingDate: TODAY,
      description: FACTS,
      seriousMisconduct: false,
      declarant: DECLARANT,
      ...overrides,
    });
  const transition = (id: string, body: Record<string, unknown>, client: TestClient = hr) =>
    client.post(`/hr/sanctions/${id}/transition`, body);

  beforeAll(async () => {
    app = await testApp({ mailbox });
    entity = await createEntity(prisma);
    otherEntity = await createEntity(prisma, 'Autre');
    storeA = await createStore(prisma, entity.id);
    storeB = await createStore(prisma, entity.id);
    const officer = await createOrgPerson(prisma, { role: 'HR_OFFICER', legalEntityId: entity.id });
    officerEmail = officer.email ?? '';
    const director = await createOrgPerson(prisma, {
      role: 'REGIONAL_DIRECTOR',
      legalEntityId: entity.id,
    });
    const manager = await createOrgPerson(prisma, {
      legalEntityId: entity.id,
      managerId: director.id,
      storeIds: [storeA.id],
    });
    managerEmail = manager.email ?? '';
    await prisma.store.update({
      where: { id: storeA.id },
      data: { hrOfficerId: officer.id, email: 'magasin.a@example.test' },
    });

    const accountA = await createStoreAccount(prisma, storeA);
    const accountB = await createStoreAccount(prisma, storeB);
    shopA = new TestClient(app);
    await shopA.loginFully(accountA.gescode, accountA.accessCode);
    shopB = new TestClient(app);
    await shopB.loginFully(accountB.gescode, accountB.accessCode);
    const login = async (
      role: 'HQ_HR' | 'HQ_TECH' | 'ADMIN' | 'DIRECTION',
      entities: string[],
      personId?: string,
    ) => {
      const person = await createPerson(prisma, {
        role,
        legalEntityIds: entities,
        mfa: true,
        ...(personId ? { personId } : {}),
      });
      const client = new TestClient(app);
      await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
      return { client, id: person.user.id };
    };
    const hrLogin = await login('HQ_HR', [entity.id], officer.id);
    hr = hrLogin.client;
    hrUserId = hrLogin.id;
    hrOther = (await login('HQ_HR', [otherEntity.id])).client;
    tech = (await login('HQ_TECH', [entity.id])).client;
    admin = (await login('ADMIN', [entity.id, otherEntity.id])).client;
    direction = (await login('DIRECTION', [entity.id])).client;
    const mrPerson = await createPerson(prisma, {
      role: 'MRDR',
      legalEntityIds: [entity.id],
      personId: manager.id,
    });
    mrA = new TestClient(app);
    await mrA.loginFully(mrPerson.email, TEST_PASSWORD);
    const mrBPerson = await createPerson(prisma, {
      role: 'MRDR',
      legalEntityIds: [entity.id],
      managedStoreIds: [storeB.id],
    });
    mrB = new TestClient(app);
    await mrB.loginFully(mrBPerson.email, TEST_PASSWORD);
    await admin.request({
      method: 'PUT',
      url: '/admin/settings/hr',
      payload: {
        ...(await admin.get('/admin/settings/hr')).json<Record<string, unknown>>(),
        compliance: {
          ...(await admin.get('/admin/settings/hr')).json<{ compliance: Record<string, unknown> }>()
            .compliance,
          hrMailboxes: [{ legalEntityId: entity.id, recipients: ['rh.service@example.test'] }],
        },
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('dépôt et accès', () => {
    it('dépôt magasin : déclarant exigé, manquement connu, dates contrôlées ; mails sans nom ni faits', async () => {
      expect((await file({ declarant: undefined })).statusCode).toBe(400);
      expect((await file({ misconductCodes: ['INCONNU'] })).statusCode).toBe(400);
      expect((await file({ findingDate: '2020-01-01', factsDate: '2020-01-02' })).statusCode).toBe(
        400,
      );
      const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      expect((await file({ factsDate: tomorrow, findingDate: tomorrow })).statusCode).toBe(400);
      const sent = mailbox.sent.length;
      const response = await file();
      expect(response.statusCode).toBe(201);
      const { number } = response.json<{ number: string }>();
      expect(number).toMatch(/^DS-\d{2}-\d{5}$/);
      const mails = mailbox.sent.slice(sent);
      expect(mails.length).toBeGreaterThan(0);
      const recipients = mails.flatMap((mail) => mail.to);
      expect(recipients).toEqual(
        expect.arrayContaining([
          'rh.service@example.test',
          officerEmail,
          managerEmail,
          'magasin.a@example.test',
        ]),
      );
      for (const mail of mails) {
        const text = `${mail.subject}\n${mail.text}`;
        expect(text).not.toContain(EMPLOYEE.lastName);
        expect(text).not.toContain(EMPLOYEE.firstName);
        expect(text).not.toContain('FAITS-CONFIDENTIELS');
      }
    });

    it('compte magasin : dépôt et statut seulement, jamais le détail ni le suivi (403)', async () => {
      const { id } = (await file()).json<{ id: string }>();
      expect((await shopA.get('/hr/sanctions')).statusCode).toBe(403);
      expect((await shopA.get(`/hr/sanctions/${id}`)).statusCode).toBe(403);
      expect((await shopA.get(`/hr/sanctions/${id}/internal-events`)).statusCode).toBe(403);
      expect((await shopA.get('/hr/sanctions-stats')).statusCode).toBe(403);
      const statuses = await shopA.get('/hr/sanction-statuses');
      expect(statuses.statusCode).toBe(200);
      expect(statuses.body).not.toContain(EMPLOYEE.lastName);
      expect(statuses.body).not.toContain('FAITS-CONFIDENTIELS');
      const status = await shopA.get(`/hr/sanction-statuses/${id}`);
      expect(status.statusCode).toBe(200);
      expect(status.body).not.toContain(EMPLOYEE.lastName);
      // Un autre magasin ne voit rien.
      expect((await shopB.get(`/hr/sanction-statuses/${id}`)).statusCode).toBe(404);
      expect((await shopB.get(`/hr/sanctions/${id}/events`)).statusCode).toBe(404);
      expect(
        (await shopB.get('/hr/sanction-statuses'))
          .json<{ items: { id: string }[] }>()
          .items.map((item) => item.id),
      ).not.toContain(id);
    });

    it('détail : RH et MR du magasin ; ni l’autre MR, ni l’autre entité, ni le siège technique', async () => {
      const { id } = (await file()).json<{ id: string }>();
      const detail = await hr.get(`/hr/sanctions/${id}`);
      expect(detail.statusCode).toBe(200);
      expect(detail.json<SanctionDetail>().employee.lastName).toBe(EMPLOYEE.lastName);
      expect((await mrA.get(`/hr/sanctions/${id}`)).statusCode).toBe(200);
      expect((await mrB.get(`/hr/sanctions/${id}`)).statusCode).toBe(404);
      expect((await hrOther.get(`/hr/sanctions/${id}`)).statusCode).toBe(404);
      expect((await tech.get(`/hr/sanctions/${id}`)).statusCode).toBe(403);
      expect((await mrA.get(`/hr/sanctions/${id}/internal-events`)).statusCode).toBe(403);
    });

    it('chaque consultation est tracée dans le journal avec l’identité du lecteur', async () => {
      const { id } = (await file()).json<{ id: string }>();
      await hr.get(`/hr/sanctions/${id}`);
      await hr.get(`/hr/sanctions/${id}/internal-events`);
      await hr.get('/hr/sanctions');
      const reads = await prisma.auditLog.findMany({
        where: { actorUserId: hrUserId, action: { startsWith: 'hr.sanction.read' } },
        orderBy: { occurredAt: 'asc' },
      });
      const actions = reads.map((row) => row.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'hr.sanction.read.detail',
          'hr.sanction.read.events.internal',
          'hr.sanction.read.list',
        ]),
      );
      expect(reads.some((row) => row.resourceId === id)).toBe(true);
    });
  });

  describe('traitement RH', () => {
    it('analyse, compléments (le magasin répond), convocation, entretien, décision ; chronologies séparées', async () => {
      const { id } = (await file()).json<{ id: string }>();
      expect((await transition(id, { action: 'RECORD_INTERVIEW' })).statusCode).toBe(409);
      expect((await transition(id, { action: 'START_ANALYSIS' }, mrA)).statusCode).toBe(403);
      expect(
        (await transition(id, { action: 'START_ANALYSIS', message: 'Note interne RH-SECRETE' }))
          .statusCode,
      ).toBe(204);
      expect((await transition(id, { action: 'REQUEST_INFO' })).statusCode).toBe(400);
      expect(
        (await transition(id, { action: 'REQUEST_INFO', message: 'Joindre le planning fictif.' }))
          .statusCode,
      ).toBe(204);
      // Le magasin voit la question, pas la note interne.
      const storeView = await shopA.get(`/hr/sanction-statuses/${id}`);
      expect(storeView.body).toContain('Joindre le planning fictif.');
      expect(storeView.body).not.toContain('RH-SECRETE');
      expect(storeView.json<{ canReply: boolean; canUpload: boolean }>()).toMatchObject({
        canReply: true,
        canUpload: true,
      });
      expect(
        (
          await shopA.request({
            method: 'POST',
            url: `/hr/sanctions/${id}/attachments?${DECLARANT_QUERY}`,
            headers: { 'content-type': 'application/pdf' },
            payload: PDF,
          })
        ).statusCode,
      ).toBe(201);
      expect(
        (await shopA.post(`/hr/sanctions/${id}/reply`, { text: 'Planning joint.' })).statusCode,
      ).toBe(400);
      expect(
        (
          await shopA.post(`/hr/sanctions/${id}/reply`, {
            text: 'Planning joint.',
            declarant: DECLARANT,
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (await transition(id, { action: 'SEND_CONVOCATION', convocationDate: TODAY })).statusCode,
      ).toBe(204);
      expect(
        (
          await transition(id, {
            action: 'RECORD_INTERVIEW',
            interviewDate: TODAY,
            interviewSummary: 'Compte rendu fictif CR-SECRET',
            proposedSanction: 'Avertissement',
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (
          await transition(id, {
            action: 'NOTIFY_DECISION',
            decision: 'WARNING',
            notifiedAt: TODAY,
          })
        ).statusCode,
      ).toBe(204);
      const detail = (await hr.get(`/hr/sanctions/${id}`)).json<SanctionDetail>();
      expect(detail).toMatchObject({
        status: 'SANCTION_NOTIFIED',
        decision: 'WARNING',
        allowedActions: [],
      });
      // Événements visibles et internes : deux réponses distinctes, jamais mélangées.
      const visible = await mrA.get(`/hr/sanctions/${id}/events`);
      const internal = await hr.get(`/hr/sanctions/${id}/internal-events`);
      expect(visible.json<{ scope: string }>().scope).toBe('store');
      expect(visible.body).not.toContain('RH-SECRETE');
      expect(visible.body).not.toContain('Avertissement');
      expect(internal.body).toContain('RH-SECRETE');
      expect(internal.body).not.toContain('Planning joint.');
      expect((await shopA.get(`/hr/sanction-statuses/${id}`)).body).not.toContain('CR-SECRET');
      // Pièce : lisible par la RH, pas par le magasin.
      const attachmentId = detail.attachments[0]?.id ?? '';
      expect((await hr.get(`/hr/sanctions/${id}/attachments/${attachmentId}`)).statusCode).toBe(
        200,
      );
      expect((await shopA.get(`/hr/sanctions/${id}/attachments/${attachmentId}`)).statusCode).toBe(
        403,
      );
      // Plus de dépôt de pièce par le magasin une fois le dossier avancé.
      expect(
        (
          await shopA.request({
            method: 'POST',
            url: `/hr/sanctions/${id}/attachments?${DECLARANT_QUERY}`,
            headers: { 'content-type': 'application/pdf' },
            payload: PDF,
          })
        ).statusCode,
      ).toBe(403);
    });

    it('classement sans suite : motif obligatoire', async () => {
      const { id } = (await file()).json<{ id: string }>();
      expect((await transition(id, { action: 'CLOSE_NO_ACTION' })).statusCode).toBe(400);
      expect(
        (
          await transition(id, {
            action: 'CLOSE_NO_ACTION',
            message: 'Faits non établis (fictif).',
          })
        ).statusCode,
      ).toBe(204);
      expect(
        (await shopA.get(`/hr/sanction-statuses/${id}`)).json<{ status: string }>().status,
      ).toBe('CLOSED_NO_ACTION');
    });

    it('pré-remplissage depuis un écart de caisse : écart du magasin et du périmètre du déposant', async () => {
      await admin.request({
        method: 'PUT',
        url: '/admin/settings/finance',
        payload: {
          discrepancy: {
            entities: [
              { legalEntityId: entity.id, recipients: ['flux@example.test'], sender: null },
            ],
            copyRegionalManagers: false,
          },
          audit: {
            thresholds: { satisfactoryMinBp: 9000, toImproveMinBp: 7000 },
            storeSeesActionPlans: false,
          },
        },
      });
      const discrepancy = (
        await shopA.post('/cash-discrepancies', {
          date: TODAY,
          amountCents: -1000,
          reason: 'CASH_TO_JUSTIFY',
          declarant: DECLARANT,
        })
      ).json<{ id: string }>();
      expect(discrepancy.id).toBeDefined();
      const prefill = (
        await mrA.get(`/cash-discrepancies/${discrepancy.id}/sanction-prefill`)
      ).json<{ factsDate: string; amountCents: number }>();
      const created = await file(
        {
          storeId: storeA.id,
          misconductCodes: ['CASH_DISCREPANCY'],
          factsDate: prefill.factsDate,
          findingDate: TODAY,
          amountCents: Math.abs(prefill.amountCents),
          sourceDiscrepancyId: discrepancy.id,
          declarant: undefined,
        },
        mrA,
      );
      expect(created.statusCode).toBe(201);
      // Le magasin n'a pas le suivi des écarts : il ne peut pas s'en servir comme source.
      expect((await file({ sourceDiscrepancyId: discrepancy.id })).statusCode).toBe(400);
    });
  });

  describe('alertes de délai (règles en configuration)', () => {
    it('sans règle, aucune alerte ; une règle validée alerte une seule fois le chargé RH', async () => {
      const { id } = (await file({ factsDate: '2020-01-01', findingDate: '2020-01-02' })).json<{
        id: string;
      }>();
      expect(await app.hrCompliance.checkAlerts()).toBe(0);
      const settings = (await admin.get('/admin/settings/hr')).json<{
        misconducts: unknown;
        compliance: Record<string, unknown>;
      }>();
      const saved = await admin.request({
        method: 'PUT',
        url: '/admin/settings/hr',
        payload: {
          ...settings,
          compliance: {
            ...settings.compliance,
            alertRules: [
              {
                id: 'regle-fictive',
                label: 'Règle fictive de test',
                baseDate: 'FINDING',
                days: 10,
                whileStatuses: ['NEW', 'HR_ANALYSIS'],
                source: 'Test automatisé (fictif)',
                isActive: true,
              },
              {
                id: 'regle-convocation',
                label: 'Règle fictive (convocation)',
                baseDate: 'CONVOCATION',
                days: 1,
                whileStatuses: ['CONVOCATION_SENT'],
                source: 'Test automatisé (fictif)',
                isActive: true,
              },
            ],
          },
        },
      });
      expect(saved.statusCode).toBe(204);
      expect(await app.hrCompliance.checkAlerts()).toBeGreaterThanOrEqual(1);
      expect(await prisma.disciplinaryAlert.count({ where: { requestId: id } })).toBe(1);
      expect(
        await prisma.notification.count({ where: { userId: hrUserId, type: 'hr.sanction.alert' } }),
      ).toBeGreaterThanOrEqual(1);
      expect(await app.hrCompliance.checkAlerts()).toBe(0);
      const alertMail = mailbox.sent.filter((mail) => mail.subject.includes('Alerte de délai'));
      for (const mail of alertMail) expect(mail.text).not.toContain(EMPLOYEE.lastName);
    });

    it('la vérification quotidienne ne s’exécute qu’une fois par jour, après l’heure configurée', async () => {
      await prisma.setting.deleteMany({ where: { key: 'hr.dailyLastRun' } });
      const early = new Date(`${TODAY}T03:00:00Z`);
      expect(await app.hrCompliance.runDaily(early)).toBeNull();
      const later = new Date(`${TODAY}T12:00:00Z`);
      expect(await app.hrCompliance.runDaily(later)).not.toBeNull();
      expect(await app.hrCompliance.runDaily(later)).toBeNull();
    });
  });

  describe('conservation et droits des personnes', () => {
    it('purge planifiée : rien sans durée fixée ; puis dossier expiré anonymisé, pièces supprimées, trace conservée', async () => {
      const { id } = (await file({ employee: { ...EMPLOYEE, lastName: 'Expiré' } })).json<{
        id: string;
      }>();
      await shopA.request({
        method: 'POST',
        url: `/hr/sanctions/${id}/attachments?${DECLARANT_QUERY}`,
        headers: { 'content-type': 'application/pdf' },
        payload: PDF,
      });
      await transition(id, { action: 'CLOSE_NO_ACTION', message: 'Motif fictif.' });
      await prisma.disciplinaryRequest.update({
        where: { id },
        data: { closedAt: new Date('2020-01-01T00:00:00Z') },
      });
      expect(await app.hrCompliance.purgeExpired()).toBe(0);
      const settings = (await admin.get('/admin/settings/hr')).json<{
        misconducts: unknown;
        compliance: Record<string, unknown>;
      }>();
      await admin.request({
        method: 'PUT',
        url: '/admin/settings/hr',
        payload: {
          ...settings,
          compliance: { ...settings.compliance, sanctionRetentionMonths: 12 },
        },
      });
      const attachment = await prisma.disciplinaryAttachment.findFirstOrThrow({
        where: { requestId: id },
      });
      expect(await app.hrCompliance.purgeExpired()).toBeGreaterThanOrEqual(1);
      const row = await prisma.disciplinaryRequest.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ employeeLastName: 'ANONYMISÉ', description: null });
      expect(row.anonymizedAt).not.toBeNull();
      expect(await prisma.disciplinaryAttachment.count({ where: { requestId: id } })).toBe(0);
      expect(await app.adapters.storage.exists(attachment.storageKey)).toBe(false);
      expect(
        await prisma.auditLog.count({
          where: { action: 'hr.retention.anonymize', resourceId: id },
        }),
      ).toBe(1);
      await admin.request({
        method: 'PUT',
        url: '/admin/settings/hr',
        payload: {
          ...settings,
          compliance: { ...settings.compliance, sanctionRetentionMonths: null },
        },
      });
    });

    it('droits des personnes : recherche, export et anonymisation par l’administrateur, tracés', async () => {
      const person = { firstName: 'Droits', lastName: 'Demandeur', jobTitle: 'Employé' };
      await file({ employee: person });
      expect((await hr.get('/admin/hr/persons?q=Demandeur')).statusCode).toBe(403);
      const search = (await admin.get('/admin/hr/persons?q=Demandeur')).json<{
        items: { requests: string[] }[];
      }>();
      expect(search.items[0]?.requests.length).toBe(1);
      const exported = await admin.post('/admin/hr/persons/export', {
        firstName: 'droits',
        lastName: 'DEMANDEUR',
      });
      expect(exported.statusCode).toBe(200);
      expect(exported.body).toContain('Demandeur');
      const done = await admin.post('/admin/hr/persons/anonymize', {
        firstName: 'Droits',
        lastName: 'Demandeur',
      });
      expect(done.json<{ anonymized: number }>().anonymized).toBe(1);
      expect(
        (await admin.get('/admin/hr/persons?q=Demandeur')).json<{ items: unknown[] }>().items,
      ).toEqual([]);
      expect(
        await prisma.auditLog.count({
          where: { action: { in: ['hr.rights.export', 'hr.rights.anonymize'] } },
        }),
      ).toBeGreaterThanOrEqual(2);
    });
  });

  describe('statistiques', () => {
    it('agrégats sans donnée nominative, au périmètre ; interdits au MR et au magasin', async () => {
      const stats = await hr.get('/hr/sanctions-stats');
      expect(stats.statusCode).toBe(200);
      expect(stats.json<{ count: number }>().count).toBeGreaterThan(0);
      expect(stats.body).not.toContain(EMPLOYEE.lastName);
      expect((await hrOther.get('/hr/sanctions-stats')).json<{ count: number }>().count).toBe(0);
      expect((await direction.get('/hr/sanctions-stats')).statusCode).toBe(200);
      expect((await mrA.get('/hr/sanctions-stats')).statusCode).toBe(403);
      const xlsx = await hr.get('/exports/hr-sanctions-stats.xlsx');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(xlsx.rawPayload as unknown as ArrayBuffer);
      expect(JSON.stringify(workbook.getWorksheet('Synthèse')?.getSheetValues())).not.toContain(
        EMPLOYEE.lastName,
      );
      expect(xlsx.rawPayload.includes(Buffer.from('xl/charts/chart1.xml'))).toBe(true);
      expect((await hr.get('/exports/hr-sanctions-stats.pdf')).statusCode).toBe(200);
    });
  });

  describe('inspection du travail', () => {
    it('déclaration magasin (commentaire obligatoire), mail RH avec copie chargé RH et MR, suivi RH', async () => {
      const payload = {
        visitDate: TODAY,
        visitTime: '09:30',
        inspectorName: 'Inspecteur fictif',
        comment: 'Contrôle des affichages (fictif).',
        declarant: DECLARANT,
      };
      expect((await shopA.post('/hr/inspections', { ...payload, comment: '' })).statusCode).toBe(
        400,
      );
      expect(
        (await shopA.post('/hr/inspections', { ...payload, declarant: undefined })).statusCode,
      ).toBe(400);
      const sent = mailbox.sent.length;
      const created = await shopA.post('/hr/inspections', payload);
      expect(created.statusCode).toBe(201);
      const { id, number } = created.json<{ id: string; number: string }>();
      const mail = mailbox.sent.slice(sent).find((item) => item.subject.includes(number));
      expect(mail?.to).toEqual(['rh.service@example.test']);
      expect([...(mail?.cc ?? [])].sort()).toEqual([managerEmail, officerEmail].sort());
      expect((await shopA.get('/hr/inspections')).statusCode).toBe(403);
      expect((await shopA.get(`/hr/inspections/${id}`)).statusCode).toBe(403);
      expect((await mrB.get(`/hr/inspections/${id}`)).statusCode).toBe(404);
      expect(
        (await mrA.post(`/hr/inspections/${id}/follow-up`, { status: 'CLOSED', text: 'x' }))
          .statusCode,
      ).toBe(403);
      const followed = await hr.post(`/hr/inspections/${id}/follow-up`, {
        status: 'IN_FOLLOW_UP',
        text: 'Courrier fictif préparé.',
      });
      expect(followed.json<{ status: string; followUps: unknown[] }>()).toMatchObject({
        status: 'IN_FOLLOW_UP',
      });
      expect(
        (await mrA.get(`/hr/inspections/${id}`)).json<{ followUps: unknown[] }>().followUps,
      ).toHaveLength(1);
      expect(
        await prisma.auditLog.count({
          where: { action: 'hr.inspection.read.detail', resourceId: id },
        }),
      ).toBeGreaterThanOrEqual(1);
    });
  });

  it('aucune route RH « :id » n’est lisible depuis un autre magasin ou une autre entité', async () => {
    const { id } = (await file()).json<{ id: string }>();
    const visit = (
      await shopA.post('/hr/inspections', {
        visitDate: TODAY,
        visitTime: '10:00',
        inspectorName: 'Inspecteur fictif',
        comment: 'Visite fictive.',
        declarant: DECLARANT,
      })
    ).json<{ id: string }>();
    const routes = app.routeRegistry.filter(
      (route) =>
        /^\/hr\/(sanctions|sanction-statuses|inspections)\/:id/.test(route.url) &&
        route.method !== 'HEAD',
    );
    expect(routes.length).toBeGreaterThan(8);
    for (const route of routes) {
      const url = route.url
        .replace(':id', route.url.startsWith('/hr/inspections') ? visit.id : id)
        .replace(':attachmentId', '00000000-0000-4000-8000-000000000000');
      for (const client of [shopB, hrOther, mrB]) {
        const response = await client.request({
          method: route.method,
          url:
            route.method === 'POST' && url.endsWith('/attachments')
              ? `${url}?${DECLARANT_QUERY}`
              : url,
          ...(route.method === 'GET'
            ? {}
            : url.endsWith('/attachments')
              ? { headers: { 'content-type': 'application/pdf' }, payload: PDF }
              : {
                  payload: {
                    text: 'intrusion',
                    action: 'START_ANALYSIS',
                    status: 'CLOSED',
                    declarant: DECLARANT,
                  },
                }),
        });
        expect([403, 404], `${route.method} ${url} → ${String(response.statusCode)}`).toContain(
          response.statusCode,
        );
      }
    }
  });
});
