import type { Role } from '@portail/shared';
import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuditModel, seedCases } from '../test/cases.js';
import {
  createEntity,
  createPerson,
  createStore,
  createStoreAccount,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { describeDb, testApp, testPrisma } from '../test/helpers.js';
import { CONFIDENTIALITY_NOTICE, readExportTable } from './export-kit.js';

const prisma = testPrisma();
const ROLES: readonly Role[] = [
  'ADMIN',
  'DIRECTION',
  'MRDR',
  'HQ_FINANCE',
  'HQ_LEGAL',
  'HQ_TECH',
  'STORE',
];

/** Chaque export de liste et l'écran qui lui correspond (mêmes paramètres). */
const EXPORTS = [
  { screen: '/interventions', file: '/exports/interventions.xlsx', sheet: 'Demandes' },
  { screen: '/cash-discrepancies', file: '/exports/cash-discrepancies.xlsx', sheet: 'Écarts' },
  { screen: '/finance-audits', file: '/exports/finance-audits.xlsx', sheet: 'Audits' },
  { screen: '/legal/cases', file: '/exports/legal-cases.xlsx', sheet: 'Déclarations' },
] as const;

/**
 * Test comparatif écran / fichier (prompt 07, critère « tous les exports passent par le même
 * module et appliquent le périmètre ») : pour chaque profil, chaque export de liste contient
 * exactement les dossiers de l'écran, avec les mêmes filtres, et porte la mise en forme du kit.
 */
describeDb('exports : même périmètre que l’écran (intégration)', () => {
  let app: FastifyInstance;
  const clients = new Map<Role, TestClient>();
  let storeIn: Awaited<ReturnType<typeof createStore>>;
  let storeOut: Awaited<ReturnType<typeof createStore>>;

  beforeAll(async () => {
    app = await testApp();
    const entityA = await createEntity(prisma);
    const entityB = await createEntity(prisma);
    storeIn = await createStore(prisma, entityA.id);
    const storeOther = await createStore(prisma, entityA.id);
    storeOut = await createStore(prisma, entityB.id);
    const model = await createAuditModel(prisma);
    const author = await createPerson(prisma, { role: 'ADMIN', legalEntityIds: [entityA.id] });
    for (const store of [storeIn, storeOther, storeOut])
      await seedCases(prisma, store, author.user.id, model.id);
    for (const role of ROLES) {
      const client = new TestClient(app);
      if (role === 'STORE') {
        const account = await createStoreAccount(prisma, storeIn);
        await client.loginFully(account.gescode, account.accessCode);
      } else {
        const person = await createPerson(prisma, {
          role,
          legalEntityIds: [entityA.id],
          ...(role === 'MRDR' ? { managedStoreIds: [storeIn.id] } : {}),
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

  describe.each(ROLES)('profil %s', (role) => {
    it.each(EXPORTS)('$file : mêmes dossiers que $screen', async ({ screen, file, sheet }) => {
      const client = clients.get(role);
      if (!client) throw new Error('client absent');
      for (const filter of ['', `storeIds=${storeIn.id}`]) {
        const list = await client.get(`${screen}?pageSize=200&${filter}`);
        const exported = await client.get(`${file}?${filter}`);
        // L'administrateur a tous les écrans : la comparaison n'est jamais sautée pour lui.
        if (role === 'ADMIN') expect([list.statusCode, exported.statusCode]).toEqual([200, 200]);
        if (list.statusCode !== 200 || exported.statusCode !== 200) {
          // Pas d'écran, pas de fichier (et réciproquement) : seule la vue « suivi » diffère.
          expect(exported.statusCode === 200 && list.statusCode === 200).toBe(false);
          continue;
        }
        const numbers = list
          .json<{ items: { number: string }[] }>()
          .items.map((item) => item.number)
          .sort();
        const body = Buffer.from(exported.rawPayload);
        const table = await readExportTable(body, sheet);
        const column = table.headers.indexOf('Numéro');
        expect(column, `${role} ${file}`).toBeGreaterThanOrEqual(0);
        expect(table.rows.map((row) => String(row[column])).sort(), `${role} ${file}`).toEqual(
          numbers,
        );
        // Aucun magasin hors périmètre, nom daté, feuille d'informations du kit.
        expect(JSON.stringify(table)).not.toContain(storeOut.gescode);
        expect(exported.headers['content-disposition']).toMatch(
          /^attachment; filename="[a-z0-9-]+-\d{4}-\d{2}-\d{2}\.xlsx"$/,
        );
        expect(exported.headers['cache-control']).toContain('no-store');
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(body as unknown as ArrayBuffer);
        expect(JSON.stringify(workbook.getWorksheet('Informations')?.getSheetValues())).toContain(
          CONFIDENTIALITY_NOTICE,
        );
      }
    });
  });
});
