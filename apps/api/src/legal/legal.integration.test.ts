import {
  LEGAL_KINDS,
  LEGAL_STATUSES,
  LEGAL_TRANSITIONS,
  legalStatusesOf,
  type LegalDetail,
  type LegalKind,
  type LegalStatus,
} from '@portail/shared';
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
const TODAY = todayInParis();
const YEAR = Number(TODAY.slice(0, 4));
const DECLARANT = { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Directeur' };
const DECLARANT_QUERY = new URLSearchParams({
  declarantFirstName: DECLARANT.firstName,
  declarantLastName: DECLARANT.lastName,
  declarantJobTitle: DECLARANT.jobTitle,
}).toString();
const PDF = Buffer.from('%PDF-1.4\n% pièce fictive\n');

const BODIES: Record<LegalKind, Record<string, unknown>> = {
  HYGIENE: {
    kind: 'HYGIENE',
    eventDate: TODAY,
    authority: 'DDPP',
    inspectorName: 'Inspecteur fictif',
    controlTypes: ['HYGIENE', 'CONSUMER_DATES'],
    productsWithdrawn: 'Yaourts fictifs',
    documentsReceived: ['REPORT'],
    announcedLevel: 'GOOD',
  },
  TIAC: {
    kind: 'TIAC',
    eventDate: TODAY,
    affectedCount: 3,
    suspectedProducts: 'Salade composée fictive',
    productsSetAside: true,
    description: 'Clients fictifs indisposés après achat.',
  },
  CLAIM: {
    kind: 'CLAIM',
    eventDate: TODAY,
    claimType: 'WATER_DAMAGE',
    circumstances: 'Fuite fictive en réserve.',
    estimatedAmountCents: 150_000,
  },
};

describeDb('juridique (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let entity: { id: string };
  let otherEntity: { id: string };
  let storeA: Awaited<ReturnType<typeof createStore>>;
  let storeB: Awaited<ReturnType<typeof createStore>>;
  let shopA: TestClient;
  let shopB: TestClient;
  let legal: TestClient;
  let legalOther: TestClient;
  let tech: TestClient;
  let direction: TestClient;
  let consult: TestClient;
  let mrA: TestClient;
  let mrB: TestClient;
  let admin: TestClient;
  let legalUserId: string;

  const declare = (client: TestClient, kind: LegalKind, overrides: Record<string, unknown> = {}) =>
    client.post('/legal/cases', { ...BODIES[kind], declarant: DECLARANT, ...overrides });
  const setStatus = (
    id: string,
    status: LegalStatus,
    extra: Record<string, unknown> = {},
    client: TestClient = legal,
  ) => client.post(`/legal/cases/${id}/status`, { status, ...extra });

  beforeAll(async () => {
    app = await testApp({ mailbox });
    entity = await createEntity(prisma);
    otherEntity = await createEntity(prisma, 'Autre');
    storeA = await createStore(prisma, entity.id);
    storeB = await createStore(prisma, entity.id);
    await prisma.store.update({
      where: { id: storeA.id },
      data: { email: 'magasin.a@example.test' },
    });
    const manager = await createOrgPerson(prisma, {
      legalEntityId: entity.id,
      storeIds: [storeA.id],
    });
    const accountA = await createStoreAccount(prisma, storeA);
    const accountB = await createStoreAccount(prisma, storeB);
    shopA = new TestClient(app);
    await shopA.loginFully(accountA.gescode, accountA.accessCode);
    shopB = new TestClient(app);
    await shopB.loginFully(accountB.gescode, accountB.accessCode);
    const login = async (
      role: 'HQ_LEGAL' | 'HQ_TECH' | 'ADMIN' | 'DIRECTION' | 'HQ_CONSULT',
      entities: string[],
    ) => {
      const person = await createPerson(prisma, { role, legalEntityIds: entities, mfa: true });
      const client = new TestClient(app);
      await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
      return { client, id: person.user.id };
    };
    const legalLogin = await login('HQ_LEGAL', [entity.id]);
    legal = legalLogin.client;
    legalUserId = legalLogin.id;
    legalOther = (await login('HQ_LEGAL', [otherEntity.id])).client;
    tech = (await login('HQ_TECH', [entity.id])).client;
    direction = (await login('DIRECTION', [entity.id])).client;
    consult = (await login('HQ_CONSULT', [entity.id])).client;
    admin = (await login('ADMIN', [entity.id, otherEntity.id])).client;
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
      url: '/admin/settings/legal',
      payload: { recipients: [{ legalEntityId: entity.id, emails: ['juridique@example.test'] }] },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  describe('déclarations', () => {
    it('trois types numérotés par type et par année ; mail au juridique sans détail ; contrôles serveur', async () => {
      const prefixes: Record<LegalKind, string> = { HYGIENE: 'DDPP', TIAC: 'TIAC', CLAIM: 'SIN' };
      for (const kind of LEGAL_KINDS) {
        const sent = mailbox.sent.length;
        const response = await declare(shopA, kind);
        expect(response.statusCode, kind).toBe(201);
        const { number } = response.json<{ number: string }>();
        expect(number).toMatch(new RegExp(`^${prefixes[kind]}-${String(YEAR % 100)}-\\d{4}$`));
        const mail = mailbox.sent.slice(sent).find((item) => item.subject.includes(number));
        expect(mail?.to).toEqual(['juridique@example.test']);
        expect(mail?.text).not.toContain('Fuite fictive');
        expect(mail?.text).not.toContain('Salade');
      }
      expect((await declare(shopA, 'CLAIM', { declarant: undefined })).statusCode).toBe(400);
      const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      expect((await declare(shopA, 'TIAC', { eventDate: tomorrow })).statusCode).toBe(400);
      expect((await declare(shopA, 'HYGIENE', { controlTypes: [] })).statusCode).toBe(400);
      // Sinistre corporel : formulaire dédié, victime décrite sans identité.
      expect((await declare(shopA, 'CLAIM', { claimType: 'BODILY_INJURY' })).statusCode).toBe(400);
      const injury = await declare(shopA, 'CLAIM', {
        claimType: 'BODILY_INJURY',
        victimCategory: 'CUSTOMER',
        injuryNature: 'Chute fictive, entorse.',
        emergencyServicesCalled: false,
        witnessesPresent: true,
      });
      expect(injury.statusCode).toBe(201);
    });

    it('les numéros ne se répètent pas sous charge', async () => {
      const responses = await Promise.all(
        Array.from({ length: 12 }, () => declare(shopA, 'CLAIM')),
      );
      const numbers = responses.map((response) => response.json<{ number: string }>().number);
      expect(
        responses.map((response) => (response.statusCode === 201 ? 201 : response.body)),
      ).toEqual(responses.map(() => 201));
      expect(new Set(numbers).size).toBe(numbers.length);
    });
  });

  describe('accès et périmètre', () => {
    it('un magasin ne voit que ses déclarations, jamais les événements internes ni les franchises', async () => {
      const { id } = (await declare(shopA, 'CLAIM')).json<{ id: string }>();
      await legal.request({
        method: 'PATCH',
        url: `/legal/cases/${id}`,
        payload: { deductibleCents: 50_000, compensationCents: 120_000 },
      });
      await legal.post(`/legal/cases/${id}/notes`, { text: 'NOTE-INTERNE-JURIDIQUE' });
      await setStatus(id, 'COLLECTING_DOCUMENTS', { storeMessage: 'Merci d’envoyer les photos.' });
      const own = await shopA.get(`/legal/my-cases/${id}`);
      expect(own.statusCode).toBe(200);
      expect(own.body).toContain('Merci d’envoyer les photos.');
      expect(own.body).not.toContain('NOTE-INTERNE-JURIDIQUE');
      expect(own.body).not.toContain('deductible');
      expect(own.body).not.toContain('50000');
      expect((await shopA.get('/legal/my-cases')).body).not.toContain('deductible');
      expect((await shopA.get(`/legal/cases/${id}`)).statusCode).toBe(403);
      expect((await shopA.get('/legal/cases')).statusCode).toBe(403);
      expect((await shopA.get(`/legal/cases/${id}/internal-events`)).statusCode).toBe(403);
      expect((await shopA.get('/legal/analytics')).statusCode).toBe(403);
      expect((await shopB.get(`/legal/my-cases/${id}`)).statusCode).toBe(404);
      expect(
        (await shopB.get('/legal/my-cases'))
          .json<{ items: { id: string }[] }>()
          .items.map((item) => item.id),
      ).not.toContain(id);
      // Franchise : siège juridique et direction oui, MR non.
      expect((await legal.get(`/legal/cases/${id}`)).json<LegalDetail>().deductibleCents).toBe(
        50_000,
      );
      expect((await direction.get(`/legal/cases/${id}`)).json<LegalDetail>().deductibleCents).toBe(
        50_000,
      );
      const mrView = (await mrA.get(`/legal/cases/${id}`)).json<LegalDetail>();
      expect(mrView.deductibleCents).toBeUndefined();
      expect(mrView.canEdit).toBe(false);
      expect((await mrA.get(`/legal/cases/${id}/internal-events`)).statusCode).toBe(403);
      expect(
        (await mrA.post(`/legal/cases/${id}/status`, { status: 'SENT_TO_INSURER' })).statusCode,
      ).toBe(403);
      expect((await mrB.get(`/legal/cases/${id}`)).statusCode).toBe(404);
      expect((await legalOther.get(`/legal/cases/${id}`)).statusCode).toBe(404);
    });

    it('un profil HQ_TECH ou consultation n’a pas accès au module', async () => {
      const { id } = (await declare(shopA, 'TIAC')).json<{ id: string }>();
      expect((await tech.get('/legal/cases')).statusCode).toBe(403);
      expect((await tech.get(`/legal/cases/${id}`)).statusCode).toBe(403);
      expect((await tech.get('/legal/analytics')).statusCode).toBe(403);
      expect((await consult.get('/legal/cases')).statusCode).toBe(403);
      expect((await consult.get('/legal/analytics')).statusCode).toBe(403);
    });

    it('lecture et modification journalisées avec l’identité', async () => {
      const { id } = (await declare(shopA, 'HYGIENE')).json<{ id: string }>();
      await legal.get(`/legal/cases/${id}`);
      await setStatus(id, 'FILE_OPENED');
      const actions = (
        await prisma.auditLog.findMany({ where: { actorUserId: legalUserId, resourceId: id } })
      ).map((row) => row.action);
      expect(actions).toEqual(expect.arrayContaining(['legal.read.detail', 'legal.status']));
    });
  });

  describe('statuts', () => {
    const create = async (kind: LegalKind, path: LegalStatus[]) => {
      const { id } = (await declare(shopA, kind)).json<{ id: string }>();
      for (const status of path) {
        if (status === 'COMPENSATED')
          await legal.request({
            method: 'PATCH',
            url: `/legal/cases/${id}`,
            payload: { compensationCents: 1000 },
          });
        const response = await setStatus(
          id,
          status,
          status === 'DEDUCTIBLE_NO_ACTION' ? { reason: 'Motif fictif' } : {},
        );
        expect(response.statusCode, `${kind} → ${status}`).toBe(204);
      }
      return id;
    };
    /** Chemin depuis « Déclaré » jusqu'à un statut (parcours en largeur sur la matrice). */
    const pathTo = (kind: LegalKind, target: LegalStatus): LegalStatus[] => {
      const queue: LegalStatus[][] = [[]];
      const seen = new Set<LegalStatus>(['DECLARED']);
      while (queue.length) {
        const path = queue.shift() ?? [];
        const last = path.at(-1) ?? 'DECLARED';
        if (last === target) return path;
        for (const next of LEGAL_TRANSITIONS[kind][last] ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          queue.push([...path, next]);
        }
      }
      throw new Error(`${target} inatteignable pour ${kind}`);
    };

    for (const kind of LEGAL_KINDS) {
      it(`matrice ${kind} : toute transition non autorisée est refusée`, async () => {
        for (const from of legalStatusesOf(kind)) {
          const allowed = LEGAL_TRANSITIONS[kind][from] ?? [];
          const id = await create(kind, pathTo(kind, from));
          for (const to of LEGAL_STATUSES) {
            if (allowed.includes(to)) continue;
            const response = await setStatus(id, to, { reason: 'Motif fictif' });
            expect(response.statusCode, `${kind} ${from} → ${to}`).toBe(409);
          }
          for (const to of allowed) {
            const probe = await create(kind, pathTo(kind, from));
            if (to === 'COMPENSATED')
              await legal.request({
                method: 'PATCH',
                url: `/legal/cases/${probe}`,
                payload: { compensationCents: 1000 },
              });
            expect(
              (await setStatus(probe, to, { reason: 'Motif fictif' })).statusCode,
              `${kind} ${from} → ${to}`,
            ).toBe(204);
          }
        }
      });
    }

    it('« Sous franchise / sans suite » exige un motif ; le magasin est prévenu sans détail', async () => {
      const { id, number } = (await declare(shopA, 'CLAIM')).json<{ id: string; number: string }>();
      expect((await setStatus(id, 'DEDUCTIBLE_NO_ACTION')).statusCode).toBe(400);
      const sent = mailbox.sent.length;
      expect(
        (
          await setStatus(id, 'DEDUCTIBLE_NO_ACTION', {
            reason: 'Montant fictif sous la franchise',
          })
        ).statusCode,
      ).toBe(204);
      const mail = mailbox.sent
        .slice(sent)
        .find((item) => item.to.includes('magasin.a@example.test'));
      expect(mail?.subject).toContain(number);
      expect(mail?.text).not.toContain('Montant fictif');
      expect((await shopA.get(`/legal/my-cases/${id}`)).body).not.toContain(
        'Montant fictif sous la franchise',
      );
    });
  });

  describe('analyses, exports, commission de sécurité', () => {
    it('analyses et exports au périmètre, franchises masquées aux profils non autorisés', async () => {
      const stats = await legal.get('/legal/analytics');
      expect(stats.statusCode).toBe(200);
      expect(
        stats.json<{ count: number; deductibleCents?: number }>().deductibleCents,
      ).toBeGreaterThan(0);
      expect((await legalOther.get('/legal/analytics')).json<{ count: number }>().count).toBe(0);
      expect((await mrA.get('/legal/analytics')).statusCode).toBe(403);
      const sheetText = async (client: TestClient) => {
        const response = await client.get('/exports/legal-cases.xlsx');
        expect(response.statusCode).toBe(200);
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(response.rawPayload as unknown as ArrayBuffer);
        return JSON.stringify(workbook.getWorksheet('Déclarations')?.getSheetValues());
      };
      expect(await sheetText(legal)).toContain('Franchise');
      expect(await sheetText(mrA)).not.toContain('Franchise');
      expect(await sheetText(mrB)).not.toContain(storeA.gescode);
      const charts = await legal.get('/exports/legal-analytics.xlsx');
      expect(charts.rawPayload.includes(Buffer.from('xl/charts/chart1.xml'))).toBe(true);
      expect((await legal.get('/exports/legal-analytics.pdf')).statusCode).toBe(200);
    });

    it('commission de sécurité : créée par le juridique, suivie par le magasin (déclarant), retard calculé', async () => {
      expect(
        (
          await shopA.post('/legal/safety-actions', {
            storeId: storeA.id,
            commissionDate: TODAY,
            action: 'Action fictive',
            dueDate: TODAY,
          })
        ).statusCode,
      ).toBe(403);
      const created = await legal.post('/legal/safety-actions', {
        storeId: storeA.id,
        commissionDate: '2020-01-01',
        action: 'Remplacer les extincteurs (fictif)',
        dueDate: '2020-02-01',
      });
      expect(created.statusCode).toBe(201);
      const { id, overdue } = created.json<{ id: string; overdue: boolean }>();
      expect(overdue).toBe(true);
      expect(
        (await shopA.get('/legal/safety-actions'))
          .json<{ items: { id: string }[] }>()
          .items.map((item) => item.id),
      ).toContain(id);
      expect(
        (await shopB.get('/legal/safety-actions'))
          .json<{ items: { id: string }[] }>()
          .items.map((item) => item.id),
      ).not.toContain(id);
      expect(
        (
          await shopA.request({
            method: 'PATCH',
            url: `/legal/safety-actions/${id}`,
            payload: { status: 'DONE' },
          })
        ).statusCode,
      ).toBe(400);
      const done = await shopA.request({
        method: 'PATCH',
        url: `/legal/safety-actions/${id}`,
        payload: { status: 'DONE', declarant: DECLARANT },
      });
      expect(done.json<{ status: string; overdue: boolean; updatedBy: string }>()).toMatchObject({
        status: 'DONE',
        overdue: false,
        updatedBy: 'Prénom Fictif (Directeur)',
      });
      expect(
        (
          await shopB.request({
            method: 'PATCH',
            url: `/legal/safety-actions/${id}`,
            payload: { status: 'TODO', declarant: DECLARANT },
          })
        ).statusCode,
      ).toBe(404);
    });
  });

  it('aucune route « :id » du juridique n’est accessible depuis un autre magasin, une autre entité ou un autre MR', async () => {
    const { id } = (await declare(shopA, 'CLAIM')).json<{ id: string }>();
    const routes = app.routeRegistry.filter(
      (route) =>
        /^\/legal\/(cases|my-cases|safety-actions)\/:id/.test(route.url) && route.method !== 'HEAD',
    );
    expect(routes.length).toBeGreaterThan(7);
    const action = (
      await legal.post('/legal/safety-actions', {
        storeId: storeA.id,
        commissionDate: TODAY,
        action: 'Action fictive',
        dueDate: TODAY,
      })
    ).json<{ id: string }>();
    for (const route of routes) {
      const url = route.url
        .replace(':id', route.url.startsWith('/legal/safety-actions') ? action.id : id)
        .replace(':attachmentId', '00000000-0000-4000-8000-000000000000');
      for (const client of [shopB, legalOther, mrB]) {
        const response = await client.request({
          method: route.method,
          url: url.endsWith('/attachments') ? `${url}?${DECLARANT_QUERY}` : url,
          ...(route.method === 'GET'
            ? {}
            : url.endsWith('/attachments')
              ? { headers: { 'content-type': 'application/pdf' }, payload: PDF }
              : {
                  payload: url.startsWith('/legal/safety-actions')
                    ? { status: 'DONE', declarant: DECLARANT }
                    : url.endsWith('/status')
                      ? { status: 'CLOSED' }
                      : { text: 'intrusion', compensationCents: 1 },
                }),
        });
        expect([403, 404], `${route.method} ${url} → ${String(response.statusCode)}`).toContain(
          response.statusCode,
        );
      }
    }
  });
});
