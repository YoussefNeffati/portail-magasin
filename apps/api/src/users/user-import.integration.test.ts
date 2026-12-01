import { randomInt } from 'node:crypto';
import { XLSX_CONTENT_TYPE, type ImportPreview } from '@portail/shared';
import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildWorkbook } from '../referentials/excel.js';
import {
  createEntity,
  createOrgPerson,
  createPerson,
  createStore,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { describeDb, MemoryMailbox, testApp, testPrisma } from '../test/helpers.js';
import { USER_COLUMNS } from './user-import-spec.js';

const prisma = testPrisma();
const HEADERS = Object.values(USER_COLUMNS);

function row(values: Partial<Record<keyof typeof USER_COLUMNS, string>>): string[] {
  return (Object.keys(USER_COLUMNS) as (keyof typeof USER_COLUMNS)[]).map(
    (key) => values[key] ?? '',
  );
}

describeDb('import des comptes utilisateurs (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let admin: TestClient;
  let tech: TestClient;
  let entityA: { id: string; code: string };
  let storeA: Awaited<ReturnType<typeof createStore>>;
  let storeB: Awaited<ReturnType<typeof createStore>>;
  let storeWithoutEmail: Awaited<ReturnType<typeof createStore>>;
  let mrSheetEmail: string;
  let existingEmail: string;
  const tag = String(randomInt(100_000, 999_999));
  const newEmail = `nouvelle.personne.${tag}@example.test`;
  const mrEmail = `nouveau.mr.${tag}@example.test`;

  beforeAll(async () => {
    app = await testApp({ mailbox });
    entityA = await createEntity(prisma, 'Entité A');
    const entityB = await createEntity(prisma, 'Entité B');
    storeA = await createStore(prisma, entityA.id);
    storeB = await createStore(prisma, entityB.id);
    storeWithoutEmail = await createStore(prisma, entityA.id);
    await prisma.store.update({ where: { id: storeWithoutEmail.id }, data: { email: null } });
    const sheet = await createOrgPerson(prisma, {
      legalEntityId: entityA.id,
      storeIds: [storeA.id],
    });
    mrSheetEmail = sheet.email ?? '';
    const adminPerson = await createPerson(prisma, {
      role: 'ADMIN',
      legalEntityIds: [entityA.id],
      mfa: true,
    });
    admin = new TestClient(app);
    await admin.loginFully(adminPerson.email, TEST_PASSWORD, adminPerson.mfaSecret);
    const techPerson = await createPerson(prisma, {
      role: 'HQ_TECH',
      legalEntityIds: [entityA.id],
      mfa: true,
    });
    existingEmail = techPerson.email;
    tech = new TestClient(app);
    await tech.loginFully(techPerson.email, TEST_PASSWORD, techPerson.mfaSecret);
  });

  afterAll(async () => {
    await app.close();
  });

  const upload = async (rows: string[][]) =>
    admin.request({
      method: 'POST',
      url: '/imports/users/preview',
      headers: {
        'content-type': XLSX_CONTENT_TYPE,
        'x-file-name': encodeURIComponent('comptes fictifs.xlsx'),
      },
      payload: await buildWorkbook(
        'Comptes',
        HEADERS.map((header) => ({ header })),
        rows,
      ),
    });

  const person = row({
    type: 'Personne',
    email: newEmail,
    firstName: 'Prénom',
    lastName: 'Fictif',
    role: 'Siège – Technique',
    entities: '',
  });

  it('modèle vierge réservé à l’administration complète des comptes, avec sa feuille d’aide', async () => {
    expect((await tech.get('/imports/templates/users')).statusCode).toBe(403);
    const response = await admin.get('/imports/templates/users');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toMatch(
      /modele-import-users-\d{4}-\d{2}-\d{2}\.xlsx/,
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(response.rawPayload as unknown as ArrayBuffer);
    const values = JSON.stringify(workbook.getWorksheet('Comptes')?.getRow(1).values);
    for (const header of HEADERS) expect(values).toContain(header);
    expect(workbook.getWorksheet('Aide')).toBeDefined();
  });

  it('prévisualise ligne par ligne, refuse tant qu’il reste une erreur, puis crée les comptes', async () => {
    const valid = [
      [...person.slice(0, 5), entityA.code, ...person.slice(6)],
      row({
        type: 'Personne',
        email: mrEmail,
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'MR / DR',
        entities: entityA.code,
        person: mrSheetEmail,
      }),
      row({ type: 'Magasin', gescode: storeA.gescode }),
      row({
        type: 'Personne',
        email: existingEmail,
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'Siège – Technique',
        entities: entityA.code,
      }),
    ];
    const invalid = [
      row({ type: 'Magasin', gescode: storeB.gescode }),
      row({ type: 'Magasin', gescode: storeWithoutEmail.gescode }),
      [...person.slice(0, 5), entityA.code, ...person.slice(6)],
      row({
        type: 'Personne',
        email: `inconnu.${tag}@example.test`,
        firstName: 'Prénom',
        lastName: 'Fictif',
        role: 'Profil inconnu',
        entities: entityA.code,
      }),
    ];

    const first = (await upload([...valid, ...invalid])).json<ImportPreview>();
    expect(first.errorCount).toBe(4);
    const messages = first.rows.flatMap((item) => item.errors.map((error) => error.message));
    expect(messages.join(' | ')).toMatch(/inconnu ou hors de votre périmètre/);
    expect(messages.join(' | ')).toMatch(/en double/);
    expect(messages.join(' | ')).toMatch(/Magasin sans adresse e-mail/);
    expect(messages.join(' | ')).toMatch(/Valeur « Profil inconnu » inconnue/);
    expect((await admin.post(`/imports/${first.id}/confirm`)).statusCode).toBe(400);
    expect(await prisma.user.count({ where: { login: newEmail } })).toBe(0);

    const second = (await upload(valid)).json<ImportPreview>();
    expect(second.errorCount).toBe(0);
    expect(second.rows.map((item) => item.action)).toEqual(['create', 'create', 'create', null]);
    expect(second.rows[3]?.label).toMatch(/compte existant, inchangé/);

    const confirmed = await admin.post(`/imports/${second.id}/confirm`);
    expect(confirmed.statusCode).toBe(200);
    const body = confirmed.json<{ created: number; updated: number; notices?: string[] }>();
    expect(body.created).toBe(3);
    expect(body.notices).toBeUndefined();

    // Personnes : lien d'activation, jamais de mot de passe ; MR relié à sa fiche.
    expect(mailbox.linkTokenTo(newEmail)).toBeTruthy();
    expect(mailbox.linkTokenTo(mrEmail)).toBeTruthy();
    const mr = await prisma.user.findUniqueOrThrow({ where: { login: mrEmail } });
    expect(mr.passwordHash).toBeNull();
    expect(mr.personId).not.toBeNull();
    const created = await prisma.user.findUniqueOrThrow({
      where: { login: newEmail },
      include: { spaceAccesses: true },
    });
    expect(created.spaceAccesses.map((item) => item.space)).toEqual(['TECHNICAL']);

    // Magasin : sans mot de passe tant qu'il ne l'a pas choisi avec le lien reçu à son adresse.
    const store = await prisma.user.findUniqueOrThrow({ where: { login: storeA.gescode } });
    expect(store.passwordHash).toBeNull();
    expect(mailbox.linkTokenTo(storeA.email ?? '')).toBeTruthy();
    expect(mailbox.lastTo(storeA.email ?? '')?.text).toContain(storeA.gescode);

    // Traçabilité : chaque compte créé est journalisé avec l'import.
    expect(
      await prisma.auditLog.count({
        where: { action: 'user.create', resourceId: { in: [mr.id, created.id, store.id] } },
      }),
    ).toBe(3);
  });

  it('la ligne d’exemple du modèle vierge est refusée', async () => {
    const preview = (
      await upload([
        row({
          type: 'Personne',
          email: 'prenom.nom@example.test',
          firstName: 'Prénom',
          lastName: 'Fictif',
          role: 'Siège – Technique',
          entities: entityA.code,
        }),
      ])
    ).json<ImportPreview>();
    expect(preview.errorCount).toBe(1);
    expect(preview.rows[0]?.errors[0]?.message).toMatch(/Ligne d’exemple du modèle/);
  });

  it('un profil sans administration complète des comptes ne peut pas importer de comptes', async () => {
    const response = await tech.request({
      method: 'POST',
      url: '/imports/users/preview',
      headers: { 'content-type': XLSX_CONTENT_TYPE },
      payload: await buildWorkbook(
        'Comptes',
        HEADERS.map((header) => ({ header })),
        [person],
      ),
    });
    expect(response.statusCode).toBe(403);
  });
});
