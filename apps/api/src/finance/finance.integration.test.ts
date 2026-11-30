import {
  sanctionPrefillSchema,
  type DiscrepancyStats,
  type FinanceAuditDetail,
  type SafeFundDetail,
  type SafeFundSummary,
} from '@portail/shared';
import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { todayInParis } from './numbers.js';

const prisma = testPrisma();
const DECLARANT = { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Adjoint' };
const PDF = Buffer.from('%PDF-1.4\n% justificatif fictif\n');
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('image fictive'),
]);
const b64 = (content: Buffer) => content.toString('base64');
const TODAY = todayInParis();
const YEAR = Number(TODAY.slice(0, 4));

const ITEM_DEFAULTS = {
  critical: false,
  options: [],
  expected: null,
  expectedCents: null,
  toleranceCents: 0,
  help: null,
};

describeDb('flux financier (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let entity: { id: string };
  let otherEntity: { id: string };
  let storeA: Awaited<ReturnType<typeof createStore>>;
  let storeB: Awaited<ReturnType<typeof createStore>>;
  let storeOther: Awaited<ReturnType<typeof createStore>>;
  let shopA: TestClient;
  let shopB: TestClient;
  let finance: TestClient;
  let financeOther: TestClient;
  let mrA: TestClient;
  let mrB: TestClient;
  let admin: TestClient;
  let tech: TestClient;
  let managerEmail: string;
  let directorEmail: string;

  const declare = (client: TestClient, overrides: Record<string, unknown> = {}) =>
    client.post('/cash-discrepancies', {
      date: TODAY,
      amountCents: -1250,
      reason: 'CASH_TO_JUSTIFY',
      comment: 'Écart fictif',
      declarant: DECLARANT,
      ...overrides,
    });

  beforeAll(async () => {
    app = await testApp({ mailbox });
    entity = await createEntity(prisma);
    otherEntity = await createEntity(prisma, 'Autre');
    storeA = await createStore(prisma, entity.id);
    storeB = await createStore(prisma, entity.id);
    storeOther = await createStore(prisma, otherEntity.id);
    const director = await createOrgPerson(prisma, {
      role: 'REGIONAL_DIRECTOR',
      legalEntityId: entity.id,
    });
    directorEmail = director.email ?? '';
    const manager = await createOrgPerson(prisma, {
      legalEntityId: entity.id,
      managerId: director.id,
      storeIds: [storeA.id],
    });
    managerEmail = manager.email ?? '';

    const accountA = await createStoreAccount(prisma, storeA);
    const accountB = await createStoreAccount(prisma, storeB);
    shopA = new TestClient(app);
    await shopA.loginFully(accountA.gescode, accountA.accessCode);
    shopB = new TestClient(app);
    await shopB.loginFully(accountB.gescode, accountB.accessCode);
    const login = async (role: 'HQ_FINANCE' | 'ADMIN' | 'HQ_TECH', entities: string[]) => {
      const person = await createPerson(prisma, { role, legalEntityIds: entities, mfa: true });
      const client = new TestClient(app);
      await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
      return client;
    };
    finance = await login('HQ_FINANCE', [entity.id]);
    financeOther = await login('HQ_FINANCE', [otherEntity.id]);
    admin = await login('ADMIN', [entity.id, otherEntity.id]);
    tech = await login('HQ_TECH', [entity.id]);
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
  });

  afterAll(async () => {
    await app.close();
  });

  const configureRecipients = async (recipients: string[]) => {
    const current = (await admin.get('/admin/settings/finance')).json<{
      discrepancy: {
        entities: { legalEntityId: string; recipients: string[]; sender: string | null }[];
      };
      audit: unknown;
    }>();
    const response = await admin.request({
      method: 'PUT',
      url: '/admin/settings/finance',
      payload: {
        discrepancy: {
          entities: current.discrepancy.entities.map((item) =>
            item.legalEntityId === entity.id
              ? { ...item, recipients, sender: 'flux.finance@example.test' }
              : item,
          ),
          copyRegionalManagers: true,
        },
        audit: current.audit,
      },
    });
    expect(response.statusCode).toBe(204);
  };

  describe('écarts de caisse', () => {
    it('sans destinataire paramétré, rien n’est enregistré', async () => {
      const before = await prisma.cashDiscrepancy.count();
      const response = await declare(shopA);
      expect(response.statusCode).toBe(400);
      expect(response.body).toContain('destinataire');
      expect(await prisma.cashDiscrepancy.count()).toBe(before);
    });

    it('déclaration en magasin : déclarant exigé, mail au service avec copie MR et DR et PDF récapitulatif', async () => {
      await configureRecipients(['flux@example.test']);
      expect((await declare(shopA, { declarant: undefined })).statusCode).toBe(400);
      const response = await declare(shopA, {
        attachments: [
          { fileName: 'ticket.pdf', contentBase64: b64(PDF) },
          { fileName: 'photo.png', contentBase64: b64(PNG) },
        ],
      });
      expect(response.statusCode).toBe(201);
      const receipt = response.json<{ id: string; number: string; copies: string[] }>();
      expect(receipt.number).toMatch(new RegExp(`^EC-${String(YEAR % 100)}-\\d{5}$`));
      expect(receipt.copies.sort()).toEqual([directorEmail, managerEmail].sort());
      const mail = mailbox.sent.find((item) => item.subject.includes(receipt.number));
      expect(mail?.to).toEqual(['flux@example.test']);
      expect([...(mail?.cc ?? [])].sort()).toEqual([directorEmail, managerEmail].sort());
      expect(mail?.from).toBe('flux.finance@example.test');
      expect(mail?.attachments?.map((item) => item.fileName)).toEqual([
        `ecart-${receipt.number}.pdf`,
        'ticket.pdf',
        'photo.png',
      ]);
      expect(mail?.attachments?.[0]?.content.subarray(0, 5).toString()).toBe('%PDF-');
      const row = await prisma.cashDiscrepancy.findUniqueOrThrow({ where: { id: receipt.id } });
      expect(row).toMatchObject({ declarantName: 'Prénom Fictif', viaSharedAccount: true });
    });

    it('refuse une date future, un montant nul, plus de 2 pièces, une pièce > 3 Mo ou d’un type interdit', async () => {
      const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      expect((await declare(shopA, { date: tomorrow })).statusCode).toBe(400);
      expect((await declare(shopA, { amountCents: 0 })).statusCode).toBe(400);
      expect((await declare(shopA, { amountCents: 12.5 })).statusCode).toBe(400);
      const three = Array.from({ length: 3 }, () => ({
        fileName: 'a.pdf',
        contentBase64: b64(PDF),
      }));
      expect((await declare(shopA, { attachments: three })).statusCode).toBe(400);
      const big = Buffer.concat([PDF, Buffer.alloc(3 * 1024 * 1024 + 1 - PDF.length, 0x20)]);
      expect(
        (await declare(shopA, { attachments: [{ fileName: 'gros.pdf', contentBase64: b64(big) }] }))
          .statusCode,
      ).toBe(413);
      const exe = Buffer.from('MZ fichier exécutable fictif');
      const refused = await declare(shopA, {
        attachments: [{ fileName: 'facture.pdf', contentBase64: b64(exe) }],
      });
      expect(refused.statusCode).toBe(400);
      expect(refused.body).toContain('Type de fichier refusé');
    });

    it('pas de suivi côté magasin ; MR et finance dans leur périmètre ; entité cloisonnée', async () => {
      const { id } = (await declare(shopA, { amountCents: 500, reason: 'CASH_JUSTIFIED' })).json<{
        id: string;
      }>();
      expect((await shopA.get('/cash-discrepancies')).statusCode).toBe(403);
      expect((await shopA.get(`/cash-discrepancies/${id}`)).statusCode).toBe(403);
      const ids = async (client: TestClient) =>
        (await client.get('/cash-discrepancies?pageSize=200'))
          .json<{ items: { id: string }[] }>()
          .items.map((item) => item.id);
      expect(await ids(mrA)).toContain(id);
      expect(await ids(finance)).toContain(id);
      expect(await ids(mrB)).not.toContain(id);
      expect(await ids(financeOther)).not.toContain(id);
      expect((await mrB.get(`/cash-discrepancies/${id}`)).statusCode).toBe(404);
      expect((await financeOther.get(`/cash-discrepancies/${id}`)).statusCode).toBe(404);
      // Un profil du siège hors de l'espace « Flux financier » n'a pas accès.
      expect((await tech.get('/cash-discrepancies')).statusCode).toBe(403);
      // Statistiques et exports au périmètre.
      const statsB = (await mrB.get('/cash-discrepancies-stats')).json<DiscrepancyStats>();
      expect(statsB.byStore.map((row) => row.key)).not.toContain(storeA.id);
      const exportB = await mrB.get('/exports/cash-discrepancies.xlsx');
      expect(exportB.statusCode).toBe(200);
      expect(exportB.rawPayload.toString('latin1')).not.toContain(storeA.gescode);
      const exportA = await mrA.get('/exports/cash-discrepancies.xlsx');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(exportA.rawPayload as unknown as ArrayBuffer);
      expect(workbook.getWorksheet('Écarts')?.rowCount).toBeGreaterThan(1);
      // Graphiques natifs présents dans le classeur.
      expect(exportA.rawPayload.includes(Buffer.from('xl/charts/chart1.xml'))).toBe(true);
      expect((await mrA.get('/exports/cash-discrepancies-stats.pdf')).statusCode).toBe(200);
    });

    it('cumuls exacts en centimes (pas de flottants)', async () => {
      const store = await createStore(prisma, entity.id);
      for (const amountCents of [10, 20, -30, 1, 2])
        expect(
          (await declare(finance, { storeId: store.id, amountCents, declarant: undefined }))
            .statusCode,
        ).toBe(201);
      const stats = (
        await finance.get(`/cash-discrepancies-stats?storeIds=${store.id}`)
      ).json<DiscrepancyStats>();
      expect(stats).toMatchObject({
        count: 5,
        totalCents: 3,
        positiveCents: 33,
        negativeCents: -30,
      });
      const list = (await finance.get(`/cash-discrepancies?storeIds=${store.id}`)).json<{
        totalCents: number;
      }>();
      expect(list.totalCents).toBe(3);
    });

    it('fichiers et pré-remplissage d’une demande de sanction (contrat pour la phase 5)', async () => {
      const { id, number } = (
        await declare(shopA, { attachments: [{ fileName: 'ticket.pdf', contentBase64: b64(PDF) }] })
      ).json<{ id: string; number: string }>();
      const detail = (await finance.get(`/cash-discrepancies/${id}`)).json<{
        attachments: { id: string }[];
      }>();
      const file = await finance.get(
        `/cash-discrepancies/${id}/files/${detail.attachments[0]?.id ?? ''}`,
      );
      expect(file.statusCode).toBe(200);
      expect(file.headers['content-type']).toBe('application/pdf');
      expect((await finance.get(`/cash-discrepancies/${id}/files/summary`)).statusCode).toBe(200);
      expect((await mrB.get(`/cash-discrepancies/${id}/files/summary`)).statusCode).toBe(404);
      const prefill = sanctionPrefillSchema.parse(
        (await finance.get(`/cash-discrepancies/${id}/sanction-prefill`)).json(),
      );
      expect(prefill).toMatchObject({
        source: { type: 'CASH_DISCREPANCY', id, number },
        storeId: storeA.id,
        factsDate: TODAY,
        amountCents: -1250,
      });
      expect((await mrB.get(`/cash-discrepancies/${id}/sanction-prefill`)).statusCode).toBe(404);
    });
  });

  describe('fonds de coffre', () => {
    it('référence, mouvements, montant courant et écart calculés ; magasin en lecture de sa référence', async () => {
      const set = await finance.request({
        method: 'PUT',
        url: '/safe-funds',
        payload: { storeId: storeA.id, year: YEAR, referenceCents: 150_000 },
      });
      expect(set.statusCode).toBe(200);
      const { id } = set.json<{ id: string }>();
      for (const [type, amountCents] of [
        ['CHANGE_ORDER', 20_000],
        ['SCO_EMPTYING', 5_000],
        ['THEFT', 1_001],
      ] as const) {
        expect(
          (await finance.post(`/safe-funds/${id}/movements`, { date: TODAY, type, amountCents }))
            .statusCode,
        ).toBe(201);
      }
      const detail = (await finance.get(`/safe-funds/${id}`)).json<SafeFundDetail>();
      expect(detail).toMatchObject({ currentCents: 163_999, gapCents: 13_999, movementCount: 3 });
      // Le magasin voit sa référence, pas le montant courant ni les mouvements.
      const storeView = (await shopA.get(`/safe-funds/${id}`)).json<SafeFundDetail>();
      expect(storeView.referenceCents).toBe(150_000);
      expect(storeView.currentCents).toBeUndefined();
      expect(storeView.movements).toBeUndefined();
      expect((await shopB.get(`/safe-funds/${id}`)).statusCode).toBe(404);
      expect(
        (await shopA.get('/safe-funds'))
          .json<{ items: SafeFundSummary[] }>()
          .items.every((item) => item.store.id === storeA.id),
      ).toBe(true);
      // Écriture réservée au siège finance et à l'administrateur.
      expect(
        (
          await mrA.post(`/safe-funds/${id}/movements`, {
            date: TODAY,
            type: 'THEFT',
            amountCents: 1,
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await financeOther.post(`/safe-funds/${id}/movements`, {
            date: TODAY,
            type: 'THEFT',
            amountCents: 1,
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await finance.post(`/safe-funds/${id}/movements`, {
            date: `${String(YEAR - 1)}-12-31`,
            type: 'THEFT',
            amountCents: 1,
          })
        ).statusCode,
      ).toBe(400);
    });

    it('archive annuelle : plus aucun mouvement ni changement de référence', async () => {
      const { id } = (
        await finance.request({
          method: 'PUT',
          url: '/safe-funds',
          payload: { storeId: storeB.id, year: YEAR - 1, referenceCents: 100_000 },
        })
      ).json<{ id: string }>();
      expect((await finance.post('/safe-funds/archive', { year: YEAR })).statusCode).toBe(400);
      expect(
        (await finance.post('/safe-funds/archive', { year: YEAR - 1 })).json<{ archived: number }>()
          .archived,
      ).toBeGreaterThanOrEqual(1);
      expect(
        (
          await finance.post(`/safe-funds/${id}/movements`, {
            date: `${String(YEAR - 1)}-06-01`,
            type: 'THEFT',
            amountCents: 5,
          })
        ).statusCode,
      ).toBe(409);
      expect(
        (
          await finance.request({
            method: 'PUT',
            url: '/safe-funds',
            payload: { storeId: storeB.id, year: YEAR - 1, referenceCents: 1 },
          })
        ).statusCode,
      ).toBe(409);
    });

    it('import Excel des montants de référence avec prévisualisation', async () => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Fonds de coffre');
      sheet.addRow(['Gescode', 'Année', 'Montant de référence (€)']);
      sheet.addRow([storeB.gescode, String(YEAR), '1 234,56']);
      sheet.addRow([storeOther.gescode, String(YEAR), '10']);
      sheet.addRow([storeA.gescode, String(YEAR), '1,005']);
      const file = Buffer.from(await workbook.xlsx.writeBuffer());
      const preview = await finance.request({
        method: 'POST',
        url: '/imports/safe-funds/preview',
        headers: {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
        payload: file,
      });
      expect(preview.statusCode).toBe(201);
      const body = preview.json<{ id: string; rows: { errors: { message: string }[] }[] }>();
      expect(body.rows[0]?.errors).toEqual([]);
      expect(body.rows[1]?.errors[0]?.message).toContain('hors de votre périmètre');
      expect(body.rows[2]?.errors[0]?.message).toContain('Montant invalide');
      expect(
        (
          await mrA.request({
            method: 'POST',
            url: '/imports/safe-funds/preview',
            headers: {
              'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            },
            payload: file,
          })
        ).statusCode,
      ).toBe(403);
    });
  });

  describe('audits de magasin', () => {
    const publish = (client: TestClient, label: string, critical = true) =>
      client.post('/finance-audit-models', {
        name: `Grille fictive ${label}`,
        sections: [
          {
            key: 'caisse',
            title: 'Caisse',
            items: [
              {
                ...ITEM_DEFAULTS,
                key: 'fond',
                label: 'Fond de caisse conforme',
                type: 'COMPLIANCE',
                critical,
              },
              {
                ...ITEM_DEFAULTS,
                key: 'registre',
                label: 'Registre tenu',
                type: 'YES_NO',
                expected: 'YES',
              },
              {
                ...ITEM_DEFAULTS,
                key: 'ecart',
                label: 'Écart du coffre',
                type: 'AMOUNT',
                expectedCents: 0,
                toleranceCents: 100,
              },
              { ...ITEM_DEFAULTS, key: 'remarques', label: 'Remarques', type: 'TEXT' },
            ],
          },
        ],
      });

    const answer = (value: string | null, amountCents: number | null = null) => ({
      value,
      amountCents,
      comment: null,
    });

    const fullAudit = async (client: TestClient, storeId: string, fond: string) => {
      const { id } = (await client.post('/finance-audits', { storeId, auditDate: TODAY })).json<{
        id: string;
      }>();
      const saved = await client.request({
        method: 'PUT',
        url: `/finance-audits/${id}/draft`,
        payload: {
          answers: {
            fond: answer(fond),
            registre: answer('YES'),
            ecart: answer(null, 50),
            remarques: answer('RAS'),
          },
        },
      });
      expect(saved.statusCode).toBe(200);
      return id;
    };

    it('modèle versionné : modifier le modèle ne change pas les audits déjà réalisés', async () => {
      expect(
        (await mrA.post('/finance-audit-models', { name: 'x', sections: [] })).statusCode,
      ).toBe(403);
      const v1 = (await publish(finance, 'A')).json<{ version: number }>();
      const auditId = await fullAudit(mrA, storeA.id, 'COMPLIANT');
      expect((await mrA.post(`/finance-audits/${auditId}/validate`, {})).statusCode).toBe(200);
      const before = (await mrA.get(`/finance-audits/${auditId}`)).json<FinanceAuditDetail>();
      const v2 = (await publish(admin, 'B', false)).json<{ version: number }>();
      expect(v2.version).toBe(v1.version + 1);
      const after = (await mrA.get(`/finance-audits/${auditId}`)).json<FinanceAuditDetail>();
      expect(after.modelVersion).toBe(v1.version);
      expect(after.sections).toEqual(before.sections);
      expect(after.scoreBp).toBe(before.scoreBp);
      await expect(
        prisma.financeAuditModel.updateMany({
          where: { version: v1.version },
          data: { name: 'modifié' },
        }),
      ).rejects.toThrow();
    });

    it('un item critique non conforme n’atteint jamais « Satisfaisant » ; score calculé par le serveur', async () => {
      await publish(finance, 'C', true);
      const auditId = await fullAudit(mrA, storeA.id, 'NON_COMPLIANT');
      const validated = (
        await mrA.post(`/finance-audits/${auditId}/validate`, {})
      ).json<FinanceAuditDetail>();
      // 2 conformes sur 3 notés → 66,67 % ; même avec des seuils bas, pas « Satisfaisant ».
      expect(validated.scoreBp).toBe(6_667);
      expect(validated.criticalItems).toEqual(['fond']);
      expect(validated.level).not.toBe('SATISFACTORY');
      const settings = (await admin.get('/admin/settings/finance')).json<{
        discrepancy: unknown;
        audit: { storeSeesActionPlans: boolean };
      }>();
      await admin.request({
        method: 'PUT',
        url: '/admin/settings/finance',
        payload: {
          ...settings,
          audit: {
            ...settings.audit,
            thresholds: { satisfactoryMinBp: 5_000, toImproveMinBp: 3_000 },
          },
        },
      });
      const second = await fullAudit(mrA, storeA.id, 'NON_COMPLIANT');
      const result = (
        await mrA.post(`/finance-audits/${second}/validate`, {})
      ).json<FinanceAuditDetail>();
      expect(result.scoreBp).toBe(6_667);
      expect(result.level).toBe('TO_IMPROVE');
      const ok = await fullAudit(mrA, storeA.id, 'COMPLIANT');
      expect(
        (await mrA.post(`/finance-audits/${ok}/validate`, {})).json<FinanceAuditDetail>().level,
      ).toBe('SATISFACTORY');
      await admin.request({ method: 'PUT', url: '/admin/settings/finance', payload: settings });
    });

    it('validation : réponses manquantes refusées ; brouillon modifiable par son auditeur seulement', async () => {
      const { id } = (
        await mrA.post('/finance-audits', { storeId: storeA.id, auditDate: TODAY })
      ).json<{ id: string }>();
      const missing = await mrA.post(`/finance-audits/${id}/validate`, {});
      expect(missing.statusCode).toBe(400);
      expect(missing.body).toContain('sans réponse');
      expect(
        (
          await finance.request({
            method: 'PUT',
            url: `/finance-audits/${id}/draft`,
            payload: { answers: {} },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await mrA.request({
            method: 'PUT',
            url: `/finance-audits/${id}/draft`,
            payload: { answers: { fond: answer('PEUT-ÊTRE') } },
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (await mrB.post('/finance-audits', { storeId: storeA.id, auditDate: TODAY })).statusCode,
      ).toBe(403);
      expect(
        (await shopA.post('/finance-audits', { storeId: storeA.id, auditDate: TODAY })).statusCode,
      ).toBe(403);
    });

    it('magasin : résultat de ses audits validés en lecture, sans plans d’action par défaut', async () => {
      const auditId = await fullAudit(finance, storeA.id, 'COMPLIANT');
      const plan = await finance.post(`/finance-audits/${auditId}/action-plans`, {
        action: 'Former l’équipe au comptage',
        priority: 'HIGH',
        dueDate: '2020-01-01',
        owner: 'Directeur du magasin',
      });
      expect(plan.statusCode).toBe(201);
      expect(plan.json<{ overdue: boolean }>().overdue).toBe(true);
      // Brouillon invisible côté magasin.
      expect((await shopA.get(`/finance-audits/${auditId}`)).statusCode).toBe(404);
      await finance.post(`/finance-audits/${auditId}/validate`, {});
      const storeView = (await shopA.get(`/finance-audits/${auditId}`)).json<FinanceAuditDetail>();
      expect(storeView.status).toBe('VALIDATED');
      expect(storeView.actionPlans).toBeUndefined();
      expect(storeView.canEdit).toBe(false);
      expect((await shopB.get(`/finance-audits/${auditId}`)).statusCode).toBe(404);
      expect((await mrB.get(`/finance-audits/${auditId}`)).statusCode).toBe(404);
      expect((await shopA.get('/finance-audits-stats')).statusCode).toBe(403);
      expect((await shopA.get(`/finance-audits/${auditId}/report.pdf`)).statusCode).toBe(200);
      // Notification d'échéance une seule fois.
      expect(await app.financeAudits.notifyDuePlans()).toBeGreaterThanOrEqual(1);
      expect(await app.financeAudits.notifyDuePlans()).toBe(0);
    });

    it('statistiques et exports au périmètre MR/DR', async () => {
      const auditB = await fullAudit(finance, storeB.id, 'NON_COMPLIANT');
      await finance.post(`/finance-audits/${auditB}/validate`, {});
      const statsA = (await mrA.get('/finance-audits-stats?groupBy=manager')).json<{
        count: number;
        topNonCompliant: { key: string }[];
        overdueActions: { auditId: string }[];
      }>();
      const statsB = (await mrB.get('/finance-audits-stats')).json<{
        count: number;
        overdueActions: unknown[];
      }>();
      const totalFinance = (await finance.get('/finance-audits-stats')).json<{ count: number }>()
        .count;
      expect(statsA.count + statsB.count).toBe(totalFinance);
      expect(statsB.count).toBeGreaterThanOrEqual(1);
      expect(statsA.overdueActions.length).toBeGreaterThanOrEqual(1);
      expect(statsB.overdueActions).toEqual([]);
      const exportB = await mrB.get('/exports/finance-audits.xlsx');
      expect(exportB.statusCode).toBe(200);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(exportB.rawPayload as unknown as ArrayBuffer);
      const rows = workbook.getWorksheet('Audits')?.getSheetValues() ?? [];
      expect(JSON.stringify(rows)).not.toContain(storeA.gescode);
      expect(JSON.stringify(rows)).toContain(storeB.gescode);
      expect((await mrB.get('/exports/finance-audits-stats.pdf')).statusCode).toBe(200);
      expect(
        (await financeOther.get('/finance-audits-stats')).json<{ count: number }>().count,
      ).toBe(0);
    });
  });

  it('un magasin ne lit aucune donnée d’un autre magasin, sur aucune route du flux financier', async () => {
    const discrepancy = (await declare(shopA)).json<{ id: string }>();
    const fund = (
      await finance.request({
        method: 'PUT',
        url: '/safe-funds',
        payload: { storeId: storeA.id, year: YEAR, referenceCents: 1 },
      })
    ).json<{ id: string }>();
    const auditId = (
      await finance.post('/finance-audits', { storeId: storeA.id, auditDate: TODAY })
    ).json<{ id: string }>().id;
    const ids: Record<string, string> = {
      '/cash-discrepancies/:id': discrepancy.id,
      '/safe-funds/:id': fund.id,
      '/finance-audits/:id': auditId,
    };
    const routes = app.routeRegistry.filter(
      (route) =>
        /^\/(cash-discrepancies|safe-funds|finance-audits)\/:id/.test(route.url) &&
        route.method !== 'HEAD',
    );
    expect(routes.length).toBeGreaterThan(8);
    for (const route of routes) {
      const prefix = Object.keys(ids).find((key) => route.url.startsWith(key)) ?? '';
      const url = route.url
        .replace(prefix, prefix.replace(':id', ids[prefix] ?? ''))
        .replace(/:fileId/, 'summary')
        .replace(/:planId/, '00000000-0000-4000-8000-000000000000');
      for (const client of [shopB, financeOther]) {
        const response = await client.request({
          method: route.method,
          url,
          ...(route.method === 'GET'
            ? {}
            : {
                payload: {
                  answers: {},
                  date: TODAY,
                  type: 'THEFT',
                  amountCents: 1,
                  action: 'x',
                  priority: 'LOW',
                  dueDate: TODAY,
                  owner: 'x',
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
