import type { ContentDetail, DocumentDto } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  createEntity,
  createPerson,
  createStore,
  createStoreAccount,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { CONTENT_STRUCTURE } from './structure.js';
import { describeDb, MemoryMailbox, testApp, testPrisma } from '../test/helpers.js';

const prisma = testPrisma();
const PDF = Buffer.from('%PDF-1.4\n% document fictif\n');
const DECLARANT = { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Directeur' };

describeDb('contenus, documents, formations, contacts (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let entity: { id: string };
  let storeA: Awaited<ReturnType<typeof createStore>>;
  let storeB: Awaited<ReturnType<typeof createStore>>;
  let storeMonop: Awaited<ReturnType<typeof createStore>>;
  let shopA: TestClient;
  let shopMonop: TestClient;
  let admin: TestClient;
  let hr: TestClient;
  let tech: TestClient;
  let mr: TestClient;

  beforeAll(async () => {
    app = await testApp({ mailbox });
    entity = await createEntity(prisma);
    storeA = await createStore(prisma, entity.id);
    storeB = await createStore(prisma, entity.id);
    storeMonop = await createStore(prisma, entity.id);
    await prisma.store.update({ where: { id: storeMonop.id }, data: { banner: 'MONOP' } });
    shopA = new TestClient(app);
    const accountA = await createStoreAccount(prisma, storeA);
    await shopA.loginFully(accountA.gescode, accountA.password);
    shopMonop = new TestClient(app);
    const accountMonop = await createStoreAccount(prisma, storeMonop);
    await shopMonop.loginFully(accountMonop.gescode, accountMonop.password);
    const login = async (role: 'ADMIN' | 'HQ_HR' | 'HQ_TECH', mfa = true) => {
      const person = await createPerson(prisma, { role, legalEntityIds: [entity.id], mfa });
      const client = new TestClient(app);
      await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
      return client;
    };
    admin = await login('ADMIN');
    hr = await login('HQ_HR');
    tech = await login('HQ_TECH');
    const mrPerson = await createPerson(prisma, {
      role: 'MRDR',
      legalEntityIds: [entity.id],
      managedStoreIds: [storeB.id],
    });
    mr = new TestClient(app);
    await mr.loginFully(mrPerson.email, TEST_PASSWORD);
  });

  afterAll(async () => {
    await app.close();
  });

  const page = (overrides: Record<string, unknown> = {}) => ({
    space: 'HR',
    slug: `procedure-${String(Date.now())}`,
    title: 'Procédure fictive',
    kind: 'PROCEDURE',
    banner: null,
    order: 1,
    status: 'PENDING',
    body: '# Étape 1\n\nTexte fictif.',
    ...overrides,
  });

  it('contenus : édition par l’espace propriétaire, versions et retour arrière sans redéploiement', async () => {
    const body = page({ slug: 'embauche-fictive' });
    expect(
      (await tech.request({ method: 'PUT', url: '/contents', payload: body })).statusCode,
    ).toBe(403);
    expect(
      (await shopA.request({ method: 'PUT', url: '/contents', payload: body })).statusCode,
    ).toBe(403);
    expect(
      (
        await hr.request({
          method: 'PUT',
          url: '/contents',
          payload: { ...body, space: 'GENERAL' },
        })
      ).statusCode,
    ).toBe(403);
    const v1 = await hr.request({ method: 'PUT', url: '/contents', payload: body });
    expect(v1.json<ContentDetail>()).toMatchObject({ version: 1, status: 'PENDING' });
    const v2 = await hr.request({
      method: 'PUT',
      url: '/contents',
      payload: { ...body, status: 'VALIDATED', body: 'Version 2 fictive.', note: 'Validée' },
    });
    expect(v2.json<ContentDetail>().version).toBe(2);
    const read = (await shopA.get('/contents/HR/embauche-fictive')).json<ContentDetail>();
    expect(read).toMatchObject({ body: 'Version 2 fictive.', status: 'VALIDATED', canEdit: false });
    const versions = (await hr.get('/contents/HR/embauche-fictive/versions')).json<{
      items: { version: number }[];
    }>();
    expect(versions.items.map((item) => item.version)).toEqual([2, 1]);
    expect((await shopA.get('/contents/HR/embauche-fictive/versions')).statusCode).toBe(403);
    const restored = (
      await hr.post('/contents/HR/embauche-fictive/restore', { version: 1 })
    ).json<ContentDetail>();
    expect(restored).toMatchObject({
      version: 3,
      body: '# Étape 1\n\nTexte fictif.',
      status: 'PENDING',
    });
    await expect(
      prisma.contentVersion.updateMany({
        where: { page: { slug: 'embauche-fictive' } },
        data: { body: 'x' },
      }),
    ).rejects.toThrow();
    // Le texte est rendu côté écran par un moteur sans HTML : le serveur le stocke tel quel.
    const script = await hr.request({
      method: 'PUT',
      url: '/contents',
      payload: page({ slug: 'avec-script', body: '<script>alert(1)</script>' }),
    });
    expect(script.json<ContentDetail>().body).toBe('<script>alert(1)</script>');
  });

  it('contenus et contacts selon l’enseigne du magasin', async () => {
    await admin.request({
      method: 'PUT',
      url: '/contents',
      payload: page({ space: 'GENERAL', slug: 'livret-monop', banner: 'MONOP' }),
    });
    expect((await shopA.get('/contents/GENERAL/livret-monop')).statusCode).toBe(404);
    expect((await shopMonop.get('/contents/GENERAL/livret-monop')).statusCode).toBe(200);
    expect(
      (
        await hr.request({
          method: 'PUT',
          url: '/contacts',
          payload: { category: 'SUPPORT', name: 'x' },
        })
      ).statusCode,
    ).toBe(403);
    await admin.request({
      method: 'PUT',
      url: '/contacts',
      payload: { category: 'HEADQUARTERS', name: 'Contact Franprix fictif', banner: 'FRANPRIX' },
    });
    await admin.request({
      method: 'PUT',
      url: '/contacts',
      payload: { category: 'SUPPORT', name: 'Support fictif' },
    });
    const names = async (client: TestClient) =>
      (await client.get('/contacts'))
        .json<{ items: { name: string }[] }>()
        .items.map((item) => item.name);
    expect(await names(shopA)).toEqual(
      expect.arrayContaining(['Contact Franprix fictif', 'Support fictif']),
    );
    expect(await names(shopMonop)).not.toContain('Contact Franprix fictif');
    expect(await names(shopMonop)).toContain('Support fictif');
  });

  it('arborescence des contenus : administrateur seul, idempotente, brouillons vides cachés aux lecteurs', async () => {
    const create = (client: TestClient) =>
      client.request({ method: 'POST', url: '/contents/structure' });
    // Hors périmètre : un service du siège, un MR ou un magasin ne crée pas l'arborescence.
    for (const client of [hr, mr, shopA]) expect((await create(client)).statusCode).toBe(403);

    // Base de test partagée (autres fichiers en parallèle) : on compte, sans supposer l'état initial.
    const first = await create(admin);
    expect(first.statusCode).toBe(200);
    const counts = first.json<{ created: number; existing: number }>();
    expect(counts.created + counts.existing).toBe(CONTENT_STRUCTURE.length);
    const again = (await create(admin)).json<{ created: number; existing: number }>();
    expect(again).toEqual({ created: 0, existing: CONTENT_STRUCTURE.length });
    expect(
      await prisma.auditLog.count({ where: { action: 'content.structure', outcome: 'SUCCESS' } }),
    ).toBeGreaterThanOrEqual(2);
    // Une page de l'arborescence encore à rédiger (texte vide).
    await prisma.contentPage.update({
      where: { space_slug: { space: 'HR', slug: 'embauche' } },
      data: { body: '' },
    });

    // Page vide : visible par l'espace qui la rédige, pas par les lecteurs ni par un autre service.
    const titles = async (client: TestClient, space: string) =>
      (await client.get(`/contents?space=${space}`))
        .json<{ items: { slug: string; status: string }[] }>()
        .items.map((item) => item.slug);
    expect(await titles(hr, 'HR')).toContain('embauche');
    expect(await titles(shopA, 'HR')).not.toContain('embauche');
    expect(await titles(tech, 'HR')).not.toContain('embauche');
    expect((await shopA.get('/contents/HR/embauche')).statusCode).toBe(404);
    expect((await hr.get('/contents/HR/embauche')).json<ContentDetail>().status).toBe('PENDING');
    const found = await shopA.get('/search?q=Embauche');
    expect(JSON.stringify(found.json())).not.toContain('/contenus/HR/embauche');

    // Une fois rédigée, la page est visible (bandeau « en attente de validation » tant que non validée).
    await hr.request({
      method: 'PUT',
      url: '/contents',
      payload: page({ slug: 'embauche', title: 'Embauche', order: 10, body: 'Texte fictif.' }),
    });
    expect((await shopA.get('/contents/HR/embauche')).statusCode).toBe(200);
    // Une page déjà rédigée n'est jamais écrasée par l'arborescence.
    await create(admin);
    expect((await hr.get('/contents/HR/embauche')).json<ContentDetail>().body).toBe(
      'Texte fictif.',
    );
  });

  it('documents : DUERP par magasin, lien signé temporaire lié à l’utilisateur, jamais d’URL permanente', async () => {
    const upload = (client: TestClient, query: Record<string, string>) =>
      client.request({
        method: 'POST',
        url: `/documents?${new URLSearchParams({ documentDate: '2026-11-01', ...query }).toString()}`,
        headers: { 'content-type': 'application/pdf', 'x-file-name': 'duerp.pdf' },
        payload: PDF,
      });
    expect(
      (await upload(tech, { type: 'DUERP', title: 'DUERP', storeId: storeA.id })).statusCode,
    ).toBe(403);
    expect((await upload(hr, { type: 'DUERP', title: 'DUERP' })).statusCode).toBe(400);
    const duerp = (
      await upload(hr, { type: 'DUERP', title: 'DUERP', storeId: storeA.id })
    ).json<DocumentDto>();
    expect(duerp.version).toBe(1);
    expect(
      (await upload(hr, { type: 'DUERP', title: 'DUERP', storeId: storeA.id })).json<DocumentDto>()
        .version,
    ).toBe(2);
    const own = (await shopA.get('/documents/duerp')).json<{ document: DocumentDto | null }>();
    expect(own.document?.version).toBe(2);
    expect(
      (await shopMonop.get('/documents/duerp')).json<{ document: unknown }>().document,
    ).toBeNull();
    expect(
      (await mr.get(`/documents/duerp?storeId=${storeA.id}`)).json<{ document: unknown }>()
        .document,
    ).toBeNull();
    expect((await shopMonop.get(`/documents/${duerp.id}/link`)).statusCode).toBe(404);
    const { url } = (await shopA.get(`/documents/${duerp.id}/link`)).json<{ url: string }>();
    expect((await shopA.get(url)).statusCode).toBe(200);
    // Le lien est lié à l'utilisateur et expire.
    expect((await hr.get(url)).statusCode).toBe(403);
    const expired = url.replace(/exp=\d+/, 'exp=1000');
    expect((await shopA.get(expired)).statusCode).toBe(403);
    expect((await shopA.get(`/documents/${duerp.id}/download`)).statusCode).toBe(400);
  });

  it('documents pré-remplis du magasin, dans le périmètre', async () => {
    const notices = await shopA.get(`/stores/${storeA.id}/printables/notices.pdf`);
    expect(notices.statusCode).toBe(200);
    expect(notices.headers['content-type']).toBe('application/pdf');
    expect((await shopA.get(`/stores/${storeA.id}/printables/accident-form.pdf`)).statusCode).toBe(
      200,
    );
    expect((await shopA.get(`/stores/${storeB.id}/printables/notices.pdf`)).statusCode).toBe(404);
  });

  it('demandes de formation et de recrutement : déclarant, traitement RH, périmètre', async () => {
    const trainings = (await shopA.get('/trainings')).json<{
      items: { id: string; title: string }[];
    }>().items;
    expect(trainings.map((item) => item.title)).toContain('Incendie');
    const trainingId = trainings[0]?.id ?? '';
    expect(
      (
        await shopA.post('/staff-requests', {
          kind: 'TRAINING',
          trainingId,
          details: 'Deux personnes fictives.',
        })
      ).statusCode,
    ).toBe(400);
    const created = await shopA.post('/staff-requests', {
      kind: 'TRAINING',
      trainingId,
      details: 'Deux personnes fictives.',
      declarant: DECLARANT,
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json<{ id: string }>();
    expect(
      (
        await shopA.post('/staff-requests', {
          kind: 'RECRUITMENT',
          details: 'Poste fictif.',
          declarant: DECLARANT,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await shopMonop.get('/staff-requests'))
        .json<{ items: { id: string }[] }>()
        .items.map((item) => item.id),
    ).not.toContain(id);
    expect(
      (await mr.get('/staff-requests'))
        .json<{ items: { id: string }[] }>()
        .items.map((item) => item.id),
    ).not.toContain(id);
    expect(
      (
        await shopA.request({
          method: 'PATCH',
          url: `/staff-requests/${id}`,
          payload: { status: 'DONE' },
        })
      ).statusCode,
    ).toBe(403);
    const done = await hr.request({
      method: 'PATCH',
      url: `/staff-requests/${id}`,
      payload: { status: 'DONE', response: 'Session fictive planifiée.' },
    });
    expect(done.json<{ status: string }>().status).toBe('DONE');
  });

  it('éléments récents et préférences : propres à chaque utilisateur, côté serveur', async () => {
    await shopA.post('/me/recent', {
      type: 'content',
      resourceId: 'x',
      label: 'Procédure fictive',
      link: '/contenus/HR/x',
    });
    expect(
      (
        await shopA.post('/me/recent', {
          type: 'content',
          resourceId: 'y',
          label: 'x',
          link: 'https://exemple.test',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await shopA.get('/me/recent')).json<{ items: { label: string }[] }>().items[0]?.label,
    ).toBe('Procédure fictive');
    expect((await shopMonop.get('/me/recent')).json<{ items: unknown[] }>().items).toEqual([]);
    await shopA.request({
      method: 'PUT',
      url: '/me/preferences/interventions.filters',
      payload: { value: { statuses: ['NEW'] } },
    });
    expect(
      (await shopA.get('/me/preferences/interventions.filters')).json<{ value: unknown }>().value,
    ).toEqual({ statuses: ['NEW'] });
    expect(
      (await shopMonop.get('/me/preferences/interventions.filters')).json<{ value: unknown }>()
        .value,
    ).toBeNull();
  });

  it('préférences de notification : un utilisateur peut couper les mails unitaires', async () => {
    const person = await createPerson(prisma, {
      role: 'HQ_HR',
      legalEntityIds: [entity.id],
      mfa: true,
    });
    const client = new TestClient(app);
    await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
    await app.services.notifications.notify([person.user.id], {
      type: 'test',
      title: 'Test fictif 1',
      body: 'x',
      link: '/',
    });
    await app.services.outbox.processDue();
    expect(mailbox.lastTo(person.email)?.subject).toContain('Test fictif 1');
    await client.request({
      method: 'PUT',
      url: '/me/notification-preferences',
      payload: { mail: false, digest: true },
    });
    await app.services.notifications.notify([person.user.id], {
      type: 'test',
      title: 'Test fictif 2',
      body: 'x',
      link: '/',
    });
    await app.services.outbox.processDue();
    expect(mailbox.lastTo(person.email)?.subject).not.toContain('Test fictif 2');
    await prisma.setting.deleteMany({ where: { key: 'notifications.digestLastRun' } });
    expect(await app.services.notifications.sendDigests()).toBeGreaterThanOrEqual(1);
    await app.services.outbox.processDue();
    expect(mailbox.lastTo(person.email)?.subject).toMatch(/notification\(s\) non lue\(s\)/);
    expect(await app.services.notifications.sendDigests()).toBe(0);
  });
});
