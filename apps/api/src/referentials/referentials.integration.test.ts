import { randomInt } from 'node:crypto';
import { XLSX_CONTENT_TYPE, type ImportPreview } from '@portail/shared';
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
import { describeDb, testApp, testPrisma } from '../test/helpers.js';
import { buildWorkbook, readWorkbook } from './excel.js';
import { STORE_COLUMNS, storeImportSpec } from './import-specs.js';

const prisma = testPrisma();

async function xlsx(
  headers: readonly string[],
  rows: readonly (readonly (string | null)[])[],
): Promise<Buffer> {
  return buildWorkbook(
    'Feuille',
    headers.map((header) => ({ header })),
    rows,
  );
}

describeDb('référentiels (intégration)', () => {
  let app: FastifyInstance;
  let entityA: Awaited<ReturnType<typeof createEntity>>;
  let entityB: Awaited<ReturnType<typeof createEntity>>;
  let admin: TestClient;
  let adminA: TestClient;
  let tech: TestClient;

  beforeAll(async () => {
    app = await testApp();
    entityA = await createEntity(prisma, 'Entité A');
    entityB = await createEntity(prisma, 'Entité B');
    // Accès à toutes les entités existantes (la base de test garde celles des autres fichiers) :
    // nécessaire pour gérer un prestataire partagé.
    const allEntities = (await prisma.legalEntity.findMany({ select: { id: true } })).map(
      (entity) => entity.id,
    );
    const a = await createPerson(prisma, { role: 'ADMIN', legalEntityIds: allEntities, mfa: true });
    admin = new TestClient(app);
    await admin.loginFully(a.email, TEST_PASSWORD, a.mfaSecret);
    const aa = await createPerson(prisma, {
      role: 'ADMIN',
      legalEntityIds: [entityA.id],
      mfa: true,
    });
    adminA = new TestClient(app);
    await adminA.loginFully(aa.email, TEST_PASSWORD, aa.mfaSecret);
    const t = await createPerson(prisma, {
      role: 'HQ_TECH',
      legalEntityIds: [entityA.id],
      mfa: true,
    });
    tech = new TestClient(app);
    await tech.loginFully(t.email, TEST_PASSWORD, t.mfaSecret);
  });

  afterAll(async () => {
    await app.close();
  });

  const storeIds = async (client: TestClient, query = '') =>
    (await client.get(`/stores${query}`))
      .json<{ items: { id: string }[] }>()
      .items.map((store) => store.id);

  describe('périmètre MR / DR calculé depuis l’organigramme', () => {
    it('un MR voit ses magasins, un DR ceux de ses MR, rien d’autre', async () => {
      const [s1, s2, s3] = [
        await createStore(prisma, entityA.id),
        await createStore(prisma, entityA.id),
        await createStore(prisma, entityA.id),
      ];
      const dr = await createOrgPerson(prisma, {
        role: 'REGIONAL_DIRECTOR',
        legalEntityId: entityA.id,
      });
      const mr1 = await createOrgPerson(prisma, {
        legalEntityId: entityA.id,
        managerId: dr.id,
        storeIds: [s1.id],
      });
      await createOrgPerson(prisma, {
        legalEntityId: entityA.id,
        managerId: dr.id,
        storeIds: [s2.id],
      });
      const mrUser = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
        personId: mr1.id,
      });
      const drUser = await createPerson(prisma, {
        role: 'MRDR',
        legalEntityIds: [entityA.id],
        personId: dr.id,
      });
      const mr = new TestClient(app);
      await mr.loginFully(mrUser.email, TEST_PASSWORD);
      const director = new TestClient(app);
      await director.loginFully(drUser.email, TEST_PASSWORD);

      expect(await storeIds(mr)).toEqual([s1.id]);
      expect((await storeIds(director)).sort()).toEqual([s1.id, s2.id].sort());
      expect(await storeIds(director)).not.toContain(s3.id);
      expect((await mr.get(`/stores/${s2.id}`)).statusCode).toBe(404);

      // Le rattachement change : le périmètre suit immédiatement.
      const moved = await admin.request({
        method: 'PUT',
        url: `/people/${mr1.id}/stores`,
        payload: { storeIds: [s1.id, s3.id] },
      });
      expect(moved.statusCode).toBe(200);
      expect((await storeIds(mr)).sort()).toEqual([s1.id, s3.id].sort());
      expect((await storeIds(director)).sort()).toEqual([s1.id, s2.id, s3.id].sort());

      // Une fiche retirée de l'organigramme ne donne plus accès à aucun magasin.
      expect((await admin.post(`/people/${mr1.id}/deactivate`)).statusCode).toBe(200);
      expect(await storeIds(mr)).toEqual([]);
    });

    it('un compte magasin ne voit que son magasin, y compris dans la recherche du sélecteur', async () => {
      const mine = await createStore(prisma, entityA.id);
      const other = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, mine);
      const shop = new TestClient(app);
      await shop.loginFully(account.gescode, account.accessCode);
      expect(await storeIds(shop)).toEqual([mine.id]);
      expect(await storeIds(shop, `?q=${other.gescode}`)).toEqual([]);
      expect((await shop.get(`/stores/${other.id}`)).statusCode).toBe(404);
    });

    it('refuse de rattacher à un MR un magasin d’une autre entité, avec un message explicite', async () => {
      const mr = await createOrgPerson(prisma, { legalEntityId: entityA.id });
      const storeB = await createStore(prisma, entityB.id);
      const viaPerson = await admin.request({
        method: 'PUT',
        url: `/people/${mr.id}/stores`,
        payload: { storeIds: [storeB.id] },
      });
      expect(viaPerson.statusCode).toBe(400);
      expect(viaPerson.body).toContain('suit des magasins d’une seule entité');
      const viaStore = await admin.request({
        method: 'PATCH',
        url: `/stores/${storeB.id}`,
        payload: { regionalManagerId: mr.id },
      });
      expect(viaStore.statusCode).toBe(400);
      expect(viaStore.body).toContain('suit des magasins d’une seule entité');
    });

    it('refuse de rattacher un MR à un DR d’une autre entité', async () => {
      const drB = await createOrgPerson(prisma, {
        role: 'REGIONAL_DIRECTOR',
        legalEntityId: entityB.id,
      });
      const response = await admin.post('/people', {
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'REGIONAL_MANAGER',
        legalEntityId: entityA.id,
        managerId: drB.id,
      });
      expect(response.statusCode).toBe(400);
      expect(response.body).toContain('autre entité');
    });
  });

  describe('magasins', () => {
    it('crée, modifie et trace chaque changement (avant / après)', async () => {
      const gescode = String(randomInt(100_000_000, 999_999_999));
      const created = await admin.post('/stores', {
        gescode,
        name: 'Magasin fictif',
        banner: 'MONOP',
        legalEntityId: entityA.id,
        email: 'Magasin.Fictif@Example.TEST',
      });
      expect(created.statusCode).toBe(201);
      const store = created.json<{ id: string; email: string }>();
      expect(store.email).toBe('magasin.fictif@example.test');
      const updated = await admin.request({
        method: 'PATCH',
        url: `/stores/${store.id}`,
        payload: { city: 'Ville fictive' },
      });
      expect(updated.json()).toMatchObject({ city: 'Ville fictive' });
      const entry = await prisma.auditLog.findFirst({
        where: { action: 'store.update', resourceId: store.id },
      });
      expect(entry?.before).toMatchObject({ city: null });
      expect(entry?.after).toMatchObject({ city: 'Ville fictive' });
      expect(
        (
          await admin.post('/stores', {
            gescode,
            name: 'Doublon',
            banner: 'MONOP',
            legalEntityId: entityA.id,
          })
        ).statusCode,
      ).toBe(409);
    });

    it('désactiver un magasin coupe le compte magasin et conserve ses données', async () => {
      const store = await createStore(prisma, entityA.id);
      const account = await createStoreAccount(prisma, store);
      await prisma.equipment.create({ data: { storeId: store.id, type: 'Meuble froid' } });
      const shop = new TestClient(app);
      await shop.loginFully(account.gescode, account.accessCode);
      expect((await shop.get('/stores')).statusCode).toBe(200);

      const response = await admin.post(`/stores/${store.id}/deactivate`, {
        reason: 'Cession (fictive)',
      });
      expect(response.json()).toMatchObject({
        isActive: false,
        deactivationReason: 'Cession (fictive)',
      });
      expect((await shop.get('/stores')).statusCode).toBe(401);
      expect(
        (await new TestClient(app).login(account.gescode, account.accessCode)).statusCode,
      ).toBe(401);
      expect(await prisma.equipment.count({ where: { storeId: store.id } })).toBe(1);
      expect(await storeIds(admin, '?status=inactive')).toContain(store.id);
      expect(await storeIds(admin, '?status=active')).not.toContain(store.id);
      expect(
        await prisma.auditLog.count({
          where: { action: 'store.deactivate', resourceId: store.id },
        }),
      ).toBe(1);

      // Réactiver le magasin ne réactive pas son compte (hypothèse prudente).
      await admin.post(`/stores/${store.id}/reactivate`);
      expect(
        (await new TestClient(app).login(account.gescode, account.accessCode)).statusCode,
      ).toBe(401);
    });

    it('un administrateur limité à une entité ne gère pas les magasins de l’autre', async () => {
      const storeB = await createStore(prisma, entityB.id);
      expect(
        (
          await adminA.request({
            method: 'PATCH',
            url: `/stores/${storeB.id}`,
            payload: { city: 'x' },
          })
        ).statusCode,
      ).toBe(404);
      const created = await adminA.post('/stores', {
        gescode: String(randomInt(100_000_000, 999_999_999)),
        name: 'Magasin fictif',
        banner: 'FRANPRIX',
        legalEntityId: entityB.id,
      });
      expect(created.statusCode).toBe(403);
    });
  });

  describe('cloisonnement par entité', () => {
    it('un utilisateur limité à l’entité A ne voit ni magasin, ni personne, ni prestataire, ni contact de B', async () => {
      const storeB = await createStore(prisma, entityB.id);
      const personB = await createOrgPerson(prisma, { legalEntityId: entityB.id });
      const shared = await admin.post('/providers', {
        name: `Prestataire partagé ${String(randomInt(1e6))}`,
        service: 'TECHNICAL',
        contacts: [
          { name: 'Contact A fictif', legalEntityId: entityA.id },
          { name: 'Contact B fictif', email: 'contact.b@example.test', legalEntityId: entityB.id },
        ],
        dispatchEmails: [
          { email: 'bons.a@example.test', legalEntityId: entityA.id },
          { email: 'bons.b@example.test', legalEntityId: entityB.id },
        ],
      });
      expect(shared.statusCode).toBe(201);
      const providerB = await admin.post('/providers', {
        name: `Prestataire B ${String(randomInt(1e6))}`,
        service: 'IT',
        legalEntityId: entityB.id,
      });
      const sharedId = shared.json<{ id: string }>().id;
      const providerBId = providerB.json<{ id: string }>().id;

      expect(await storeIds(tech)).not.toContain(storeB.id);
      const people = (await tech.get('/people?status=all')).json<{ items: { id: string }[] }>()
        .items;
      expect(people.map((person) => person.id)).not.toContain(personB.id);
      expect((await tech.get(`/people/${personB.id}`)).statusCode).toBe(404);

      const providers = (await tech.get('/providers?status=all'))
        .json<{ items: { id: string }[] }>()
        .items.map((item) => item.id);
      expect(providers).toContain(sharedId);
      expect(providers).not.toContain(providerBId);
      expect((await tech.get(`/providers/${providerBId}`)).statusCode).toBe(404);
      const detail = (await tech.get(`/providers/${sharedId}`)).body;
      expect(detail).toContain('Contact A fictif');
      expect(detail).toContain('bons.a@example.test');
      expect(detail).not.toContain('Contact B fictif');
      expect(detail).not.toContain('bons.b@example.test');

      const exported = await readWorkbook(
        Buffer.from(
          (await tech.request({ method: 'GET', url: '/exports/providers.xlsx' })).rawPayload,
        ),
      );
      const names = exported.rows.map((row) => row.cells.Nom);
      expect(names).not.toContain(providerB.json<{ name: string }>().name);
      const storesExport = await readWorkbook(
        Buffer.from(
          (await tech.request({ method: 'GET', url: '/exports/stores.xlsx' })).rawPayload,
        ),
      );
      expect(storesExport.rows.map((row) => row.cells.Gescode)).not.toContain(storeB.gescode);
    });

    it('un utilisateur limité à une entité lit un prestataire partagé sans pouvoir le modifier', async () => {
      const created = await admin.post('/providers', {
        name: `Prestataire mixte ${String(randomInt(1e6))}`,
        service: 'TECHNICAL',
        contacts: [{ name: 'Contact B conservé', legalEntityId: entityB.id }],
      });
      const id = created.json<{ id: string }>().id;
      expect((await tech.get(`/providers/${id}`)).statusCode).toBe(200);
      const update = await tech.request({
        method: 'PUT',
        url: `/providers/${id}`,
        payload: { name: 'Renommé', service: 'TECHNICAL', legalEntityId: entityA.id },
      });
      expect(update.statusCode).toBe(403);
      expect((await tech.post(`/providers/${id}/deactivate`)).statusCode).toBe(403);
      expect(
        await prisma.providerContact.count({
          where: { providerId: id, name: 'Contact B conservé' },
        }),
      ).toBe(1);
    });

    it('un utilisateur limité à une entité ne crée pas de prestataire partagé', async () => {
      const response = await tech.post('/providers', { name: 'Partagé interdit', service: 'IT' });
      expect(response.statusCode).toBe(403);
    });
  });

  describe('inventaire', () => {
    it('limite l’inventaire au périmètre et trace les modifications', async () => {
      const storeA = await createStore(prisma, entityA.id);
      const storeB = await createStore(prisma, entityB.id);
      const created = await tech.post('/equipment', {
        storeId: storeA.id,
        type: 'Caisse',
        serialNumber: 'SN-FICTIF',
        installedAt: '2024-01-15',
      });
      expect(created.statusCode).toBe(201);
      const item = created.json<{ id: string; installedAt: string }>();
      expect(item.installedAt).toBe('2024-01-15');
      expect(
        (await tech.post('/equipment', { storeId: storeB.id, type: 'Caisse' })).statusCode,
      ).toBe(404);
      const updated = await tech.request({
        method: 'PATCH',
        url: `/equipment/${item.id}`,
        payload: { condition: 'FAULTY' },
      });
      expect(updated.json()).toMatchObject({ condition: 'FAULTY' });
      expect(
        await prisma.auditLog.count({ where: { resourceType: 'equipment', resourceId: item.id } }),
      ).toBe(2);
    });
  });

  describe('import Excel', () => {
    const headers = storeImportSpec.columns.map((column) => column.header);
    const upload = (client: TestClient, kind: string, file: Buffer) =>
      client.request({
        method: 'POST',
        url: `/imports/${kind}/preview`,
        headers: {
          'content-type': XLSX_CONTENT_TYPE,
          'x-file-name': encodeURIComponent('magasins fictifs.xlsx'),
        },
        payload: file,
      });

    function storeRow(gescode: string, overrides: Partial<Record<string, string>> = {}): string[] {
      const values: Record<string, string> = {
        [STORE_COLUMNS.gescode]: gescode,
        [STORE_COLUMNS.name]: `Magasin fictif ${gescode}`,
        [STORE_COLUMNS.banner]: 'Franprix',
        [STORE_COLUMNS.entity]: entityA.code,
        ...overrides,
      };
      return headers.map((header) => values[header] ?? '');
    }

    it('prévisualise 70 lignes dont 5 erreurs, n’importe rien avant confirmation, puis importe le fichier corrigé', async () => {
      const base = randomInt(100_000_000, 899_999_999);
      const codes = Array.from({ length: 70 }, (_, index) => String(base + index));
      const mrB = await createOrgPerson(prisma, { legalEntityId: entityB.id });
      const rows = codes.map((code) => storeRow(code));
      rows[3] = storeRow(codes[3] ?? '', { [STORE_COLUMNS.name]: '' });
      rows[10] = storeRow(codes[10] ?? '', { [STORE_COLUMNS.banner]: 'Supérette' });
      rows[20] = storeRow(codes[20] ?? '', { [STORE_COLUMNS.entity]: 'INCONNUE' });
      rows[30] = storeRow(codes[30] ?? '', { [STORE_COLUMNS.email]: 'pas-une-adresse' });
      rows[40] = storeRow(codes[40] ?? '', { [STORE_COLUMNS.manager]: mrB.email ?? '' });

      const response = await upload(admin, 'stores', await xlsx(headers, rows));
      expect(response.statusCode).toBe(201);
      const preview = response.json<ImportPreview>();
      expect(preview).toMatchObject({
        total: 70,
        errorCount: 5,
        status: 'PREVIEWED',
        fileName: 'magasins fictifs.xlsx',
      });
      const failing = preview.rows.filter((row) => row.errors.length > 0);
      expect(failing.map((row) => row.line)).toEqual([5, 12, 22, 32, 42]);
      expect(failing.map((row) => row.errors[0]?.column)).toEqual([
        STORE_COLUMNS.name,
        STORE_COLUMNS.banner,
        STORE_COLUMNS.entity,
        STORE_COLUMNS.email,
        STORE_COLUMNS.manager,
      ]);
      expect(failing[4]?.errors[0]?.message).toContain('suit des magasins d’une seule entité');
      expect(preview.rows.filter((row) => row.action === 'create')).toHaveLength(70);

      // Rien n'est écrit avant confirmation, et la confirmation est refusée tant qu'il reste une erreur.
      expect(await prisma.store.count({ where: { gescode: { in: codes } } })).toBe(0);
      const refused = await admin.post(`/imports/${preview.id}/confirm`);
      expect(refused.statusCode).toBe(400);
      expect(await prisma.store.count({ where: { gescode: { in: codes } } })).toBe(0);

      const fixed = await upload(
        admin,
        'stores',
        await xlsx(
          headers,
          codes.map((code) => storeRow(code)),
        ),
      );
      const fixedPreview = fixed.json<ImportPreview>();
      expect(fixedPreview.errorCount).toBe(0);
      const confirmed = await admin.post(`/imports/${fixedPreview.id}/confirm`);
      expect(confirmed.json()).toEqual({ created: 70, updated: 0 });
      expect(await prisma.store.count({ where: { gescode: { in: codes } } })).toBe(70);
      expect(
        await prisma.auditLog.count({
          where: {
            action: 'store.create',
            metadata: { path: ['importId'], equals: fixedPreview.id },
          },
        }),
      ).toBe(70);
      expect((await admin.post(`/imports/${fixedPreview.id}/confirm`)).statusCode).toBe(409);

      // Un second import du même fichier met à jour au lieu de créer.
      const again = (
        await upload(
          admin,
          'stores',
          await xlsx(
            headers,
            codes
              .slice(0, 2)
              .map((code) => storeRow(code, { [STORE_COLUMNS.city]: 'Ville fictive' })),
          ),
        )
      ).json<ImportPreview>();
      expect(again.rows.map((row) => row.action)).toEqual(['update', 'update']);
      expect((await admin.post(`/imports/${again.id}/confirm`)).json()).toEqual({
        created: 0,
        updated: 2,
      });
    });

    it('refuse un import qui rattache à un même MR des magasins de deux entités', async () => {
      const mrA = await createOrgPerson(prisma, { legalEntityId: entityA.id });
      const base = randomInt(100_000_000, 899_999_999);
      const rows = [
        storeRow(String(base), { [STORE_COLUMNS.manager]: mrA.email ?? '' }),
        storeRow(String(base + 1), {
          [STORE_COLUMNS.entity]: entityB.code,
          [STORE_COLUMNS.manager]: mrA.email ?? '',
        }),
      ];
      const preview = (
        await upload(admin, 'stores', await xlsx(headers, rows))
      ).json<ImportPreview>();
      expect(preview.errorCount).toBe(1);
      expect(preview.rows[1]?.errors[0]?.message).toMatch(
        /suit des magasins d’une seule entité : ce magasin appartient à une autre entité/,
      );
    });

    it('signale les colonnes manquantes, ignorées, et refuse un fichier qui n’est pas un classeur', async () => {
      const missing = (
        await upload(admin, 'stores', await xlsx(['Gescode', 'Colonne inconnue'], [['1', 'x']]))
      ).json<ImportPreview>();
      expect(missing.fileErrors[0]).toMatch(
        /Colonne\(s\) obligatoire\(s\) absente\(s\) : Nom, Enseigne, Entité \(code\)/,
      );
      expect(missing.fileErrors[1]).toBe('Colonne(s) ignorée(s) : Colonne inconnue.');
      expect(missing.errorCount).toBeGreaterThan(0);
      const notXlsx = await upload(admin, 'stores', Buffer.from('Gescode;Nom\n1;x'));
      expect(notXlsx.statusCode).toBe(400);
      expect(notXlsx.body).toContain('n’est pas un classeur Excel');
    });

    it('réserve l’import à la permission du référentiel et à son auteur', async () => {
      const preview = (
        await upload(admin, 'stores', await xlsx(headers, [storeRow(String(randomInt(1e8, 9e8)))]))
      ).json<ImportPreview>();
      // HQ_TECH a presta.edit et inv.edit, pas le droit admin des magasins.
      expect((await upload(tech, 'stores', await xlsx(headers, [storeRow('1')]))).statusCode).toBe(
        403,
      );
      expect((await tech.get(`/imports/${preview.id}`)).statusCode).toBe(404);
      expect((await tech.post(`/imports/${preview.id}/confirm`)).statusCode).toBe(404);
    });

    it('importe l’organigramme avec un DR et ses MR dans le même fichier', async () => {
      const suffix = String(randomInt(1e6));
      const peopleHeaders = ['Prénom', 'Nom', 'Rôle', 'E-mail', 'Entité (code)', 'DR (e-mail)'];
      const rows = [
        [
          'Prénom',
          'Fictif',
          'MR',
          `mr.${suffix}@example.test`,
          entityA.code,
          `dr.${suffix}@example.test`,
        ],
        [
          'Prénom',
          'Fictif',
          'Directeur d’exploitation',
          `dr.${suffix}@example.test`,
          entityA.code,
          '',
        ],
        ['Prénom', 'Fictif', 'Chargée RH', `rh.${suffix}@example.test`, entityA.code, ''],
        [
          'Prénom',
          'Fictif',
          'MR',
          `mr2.${suffix}@example.test`,
          entityB.code,
          `dr.${suffix}@example.test`,
        ],
      ];
      const preview = (
        await upload(admin, 'people', await xlsx(peopleHeaders, rows))
      ).json<ImportPreview>();
      expect(preview.errorCount).toBe(1);
      expect(preview.rows[3]?.errors[0]?.message).toBe(
        'Le DR appartient à une autre entité que ce MR.',
      );
      const valid = (
        await upload(admin, 'people', await xlsx(peopleHeaders, rows.slice(0, 3)))
      ).json<ImportPreview>();
      expect((await admin.post(`/imports/${valid.id}/confirm`)).json()).toEqual({
        created: 3,
        updated: 0,
      });
      const mr = await prisma.person.findUniqueOrThrow({
        where: { email: `mr.${suffix}@example.test` },
        include: { manager: true },
      });
      expect(mr.manager?.email).toBe(`dr.${suffix}@example.test`);
    });

    it('fournit des modèles de fichier téléchargeables', async () => {
      const response = await admin.request({ method: 'GET', url: '/imports/templates/stores' });
      expect(response.headers['content-type']).toBe(XLSX_CONTENT_TYPE);
      const sheet = await readWorkbook(Buffer.from(response.rawPayload));
      expect(sheet.headers).toEqual(headers);
      expect(sheet.rows).toHaveLength(1);
    });
  });
});
