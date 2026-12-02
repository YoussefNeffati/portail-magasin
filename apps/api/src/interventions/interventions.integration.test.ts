import { randomUUID } from 'node:crypto';
import type { InterventionDetail } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readExportTable } from '../documents/export-kit.js';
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
const DECLARANT = { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Adjoint' };
const DECLARANT_QUERY = new URLSearchParams({
  declarantFirstName: DECLARANT.firstName,
  declarantLastName: DECLARANT.lastName,
  declarantJobTitle: DECLARANT.jobTitle,
}).toString();
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('photo fictive')]);
const PDF = Buffer.from('%PDF-1.4\n% document fictif\n');

describeDb('demandes d’intervention (intégration)', () => {
  let app: FastifyInstance;
  const mailbox = new MemoryMailbox();
  let entity: { id: string };
  let storeA: Awaited<ReturnType<typeof createStore>>;
  let storeB: Awaited<ReturnType<typeof createStore>>;
  let shopA: TestClient;
  let shopB: TestClient;
  let tech: TestClient;
  let techBis: TestClient;
  let it_: TestClient;
  let mr: TestClient;
  let admin: TestClient;
  let providerId: string;
  let mrEmail: string;

  const newRequest = (client: TestClient, overrides: Record<string, unknown> = {}) =>
    client.post('/interventions', {
      service: 'TECHNICAL',
      breakdownType: 'Électricité',
      urgency: 'STANDARD',
      description: 'Panne fictive de test',
      declarant: DECLARANT,
      ...overrides,
    });

  beforeAll(async () => {
    app = await testApp({ mailbox });
    entity = await createEntity(prisma);
    storeA = await createStore(prisma, entity.id);
    storeB = await createStore(prisma, entity.id);
    const accountA = await createStoreAccount(prisma, storeA);
    const accountB = await createStoreAccount(prisma, storeB);
    shopA = new TestClient(app);
    await shopA.loginFully(accountA.gescode, accountA.password);
    shopB = new TestClient(app);
    await shopB.loginFully(accountB.gescode, accountB.password);
    const login = async (role: 'HQ_TECH' | 'HQ_IT' | 'ADMIN') => {
      const person = await createPerson(prisma, { role, legalEntityIds: [entity.id], mfa: true });
      const client = new TestClient(app);
      await client.loginFully(person.email, TEST_PASSWORD, person.mfaSecret);
      return client;
    };
    tech = await login('HQ_TECH');
    techBis = await login('HQ_TECH');
    it_ = await login('HQ_IT');
    admin = await login('ADMIN');
    const mrPerson = await createPerson(prisma, {
      role: 'MRDR',
      legalEntityIds: [entity.id],
      managedStoreIds: [storeA.id],
    });
    mrEmail = mrPerson.email;
    mr = new TestClient(app);
    await mr.loginFully(mrPerson.email, TEST_PASSWORD);
    const provider = await prisma.provider.create({
      data: {
        name: `Prestataire fictif ${randomUUID().slice(0, 6)}`,
        service: 'TECHNICAL',
        legalEntityId: entity.id,
        dispatchEmails: {
          create: [{ email: 'bons@prestataire.example.test', legalEntityId: entity.id }],
        },
      },
    });
    providerId = provider.id;
    await createOrgPerson(prisma, { legalEntityId: entity.id });
  });

  afterAll(async () => {
    await app.close();
  });

  const detail = async (client: TestClient, id: string) =>
    (await client.get(`/interventions/${id}`)).json<InterventionDetail>();

  it('parcours complet : création → qualification → traitement → bon → facture → clôture, tout dans l’historique', async () => {
    const created = await newRequest(shopA, { urgency: 'BLOCKING' });
    expect(created.statusCode).toBe(201);
    const { id, number } = created.json<{ id: string; number: string }>();
    expect(number).toMatch(new RegExp(`^\\d{2}FP${storeA.gescode.padStart(4, '0')}\\d{5}$`));
    // Panne bloquante : notification et mail immédiats au service.
    await app.services.outbox.processDue();
    expect(mailbox.sent.some((mail) => mail.subject.includes('Panne bloquante'))).toBe(true);
    // Le MR du magasin est alerté aussi (prototype, version 6).
    expect(
      mailbox.sent.some(
        (mail) => mail.to.includes(mrEmail) && mail.subject.includes('Panne bloquante'),
      ),
    ).toBe(true);

    expect(
      (await tech.post(`/interventions/${id}/qualification`, { decision: 'REFUSE' })).statusCode,
    ).toBe(400);
    expect(
      (
        await tech.post(`/interventions/${id}/qualification`, {
          decision: 'CLARIFY',
          message: 'Quel meuble ?',
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await shopA.post(`/interventions/${id}/comments`, {
          text: 'Le meuble froid de l’entrée.',
          declarant: DECLARANT,
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await tech.post(`/interventions/${id}/qualification`, { decision: 'ACCEPT' })).statusCode,
    ).toBe(204);

    const treatment = await tech.request({
      method: 'PATCH',
      url: `/interventions/${id}/treatment`,
      payload: { providerId, amountExcludingTaxCents: 45_000, deadline: '2030-01-15' },
    });
    expect(treatment.statusCode).toBe(204);
    expect(
      (await tech.post(`/interventions/${id}/status`, { status: 'INTERVENTION_REQUESTED' }))
        .statusCode,
    ).toBe(204);

    const preview = await tech.get(`/interventions/${id}/work-order/preview`);
    expect(preview.headers['content-type']).toBe('application/pdf');
    expect(preview.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const sent = await tech.post(`/interventions/${id}/work-orders`, {
      message: 'Accès par la réserve.',
    });
    expect(sent.statusCode).toBe(201);
    expect(sent.json()).toMatchObject({ status: 'SENT', attempts: 1 });
    const mail = mailbox.lastTo('bons@prestataire.example.test');
    expect(mail?.attachments?.[0]?.fileName).toBe(`bon-intervention-${number}.pdf`);

    expect(
      (await tech.post(`/interventions/${id}/status`, { status: 'DONE_INVOICED' })).statusCode,
    ).toBe(400);
    expect(
      (
        await tech.post(`/interventions/${id}/invoices`, {
          reference: 'FAC-FICTIVE-1',
          amountCents: 45_000,
          invoiceDate: '2030-01-20',
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (await tech.post(`/interventions/${id}/status`, { status: 'DONE_INVOICED' })).statusCode,
    ).toBe(204);

    const full = await detail(tech, id);
    expect(full.status).toBe('DONE_INVOICED');
    const types = full.events.map((event) => event.type);
    expect(types).toEqual(
      expect.arrayContaining([
        'CREATED',
        'QUALIFIED',
        'STORE_REPLY',
        'PROVIDER_CHANGED',
        'STATUS_CHANGED',
        'WORK_ORDER_QUEUED',
        'WORK_ORDER_SENT',
        'INVOICE_ADDED',
      ]),
    );
    for (const event of full.events) {
      expect(event.authorLabel).toBeTruthy();
      expect(Date.parse(event.createdAt)).not.toBeNaN();
    }
    const creation = full.events.find((event) => event.type === 'CREATED');
    expect(creation).toMatchObject({
      declarantName: 'Prénom Fictif',
      declarantRole: 'Adjoint',
      viaSharedAccount: true,
    });
    const record = await prisma.interventionRequest.findUniqueOrThrow({ where: { id } });
    expect(record.closedAt).not.toBeNull();
    expect(record.acceptedAt).not.toBeNull();
  });

  it('refuse la 6ᵉ demande non clôturée avec un message clair ; une demande clôturée libère une place', async () => {
    const store = await createStore(prisma, entity.id);
    const account = await createStoreAccount(prisma, store);
    const shop = new TestClient(app);
    await shop.loginFully(account.gescode, account.password);
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const response = await newRequest(shop);
      expect(response.statusCode).toBe(201);
      ids.push(response.json<{ id: string }>().id);
    }
    const sixth = await newRequest(shop);
    expect(sixth.statusCode).toBe(409);
    expect(sixth.json<{ error: { message: string } }>().error.message).toMatch(
      /déjà 5 demandes non clôturées \(maximum 5\)/,
    );
    await tech.post(`/interventions/${ids[0] ?? ''}/qualification`, {
      decision: 'REFUSE',
      message: 'Doublon',
    });
    expect((await newRequest(shop)).statusCode).toBe(201);
  });

  it('deux créations simultanées n’obtiennent jamais le même numéro', async () => {
    const stores = await Promise.all(
      Array.from({ length: 5 }, () => createStore(prisma, entity.id)),
    );
    const responses = await Promise.all(
      stores.flatMap((store) =>
        Array.from({ length: 4 }, () =>
          newRequest(admin, { storeId: store.id, declarant: undefined }),
        ),
      ),
    );
    expect(responses.every((response) => response.statusCode === 201)).toBe(true);
    const numbers = responses.map((response) => response.json<{ number: string }>().number);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('applique le seuil même sous des créations simultanées sur un même magasin', async () => {
    const store = await createStore(prisma, entity.id);
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        newRequest(admin, { storeId: store.id, declarant: undefined }),
      ),
    );
    expect(responses.filter((response) => response.statusCode === 201)).toHaveLength(5);
    expect(responses.filter((response) => response.statusCode === 409)).toHaveLength(3);
  });

  it('exige le nom du déclarant depuis un compte magasin', async () => {
    const response = await newRequest(shopB, { declarant: undefined });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('déclaration');
  });

  it('un magasin ne peut ni lire ni commenter la demande d’un autre magasin, sur aucune route', async () => {
    const { id } = (await newRequest(shopA)).json<{ id: string }>();
    const attachment = (
      await shopA.request({
        method: 'POST',
        url: `/interventions/${id}/attachments?kind=PHOTO&${DECLARANT_QUERY}`,
        headers: { 'content-type': 'image/jpeg' },
        payload: JPEG,
      })
    ).json<{ id: string }>();
    const routes = app.routeRegistry.filter(
      (route) => /^\/(interventions|attachments)\/:id/.test(route.url) && route.method !== 'HEAD',
    );
    expect(routes.length).toBeGreaterThan(10);
    for (const route of routes) {
      const url = route.url
        .replace(/^\/attachments\/:id/, `/attachments/${attachment.id}`)
        .replace(':id', id)
        .replace(/:[A-Za-z]+/g, randomUUID());
      const response = await shopB.request({
        method: route.method,
        url: route.url.endsWith('/download') ? `${url}?exp=9999999999&sig=x` : url,
        ...(route.method === 'GET' ? {} : { payload: { text: 'intrusion', declarant: DECLARANT } }),
      });
      expect([403, 404], `${route.method} ${route.url} → ${String(response.statusCode)}`).toContain(
        response.statusCode,
      );
    }
    expect(
      (await shopB.get('/interventions'))
        .json<{ items: { id: string }[] }>()
        .items.map((item) => item.id),
    ).not.toContain(id);
  });

  it('un événement interne n’apparaît jamais côté magasin, ni dans l’API, ni dans l’export', async () => {
    const { id } = (await newRequest(shopA)).json<{ id: string }>();
    await tech.post(`/interventions/${id}/qualification`, { decision: 'ACCEPT' });
    await tech.post(`/interventions/${id}/comments`, {
      text: 'NOTE-INTERNE-SECRETE',
      visibleToStore: false,
    });
    await tech.post(`/interventions/${id}/comments`, {
      text: 'Message visible du magasin',
      visibleToStore: true,
    });
    await tech.request({
      method: 'PATCH',
      url: `/interventions/${id}/treatment`,
      payload: { amountExcludingTaxCents: 12_345, hqComment: 'COMMENTAIRE-SIEGE' },
    });
    await tech.request({
      method: 'POST',
      url: `/interventions/${id}/attachments?kind=OTHER&visibleToStore=false`,
      headers: { 'content-type': 'application/pdf' },
      payload: PDF,
    });

    const storeDetail = await shopA.get(`/interventions/${id}`);
    expect(storeDetail.body).not.toContain('NOTE-INTERNE-SECRETE');
    expect(storeDetail.body).not.toContain('COMMENTAIRE-SIEGE');
    expect(storeDetail.body).not.toContain('12345');
    expect(storeDetail.body).toContain('Message visible du magasin');
    const parsed = storeDetail.json<InterventionDetail>();
    expect(parsed.events.every((event) => event.visibleToStore)).toBe(true);
    expect(parsed.attachments.every((attachment) => attachment.visibleToStore)).toBe(true);
    expect(parsed.quotes).toBeUndefined();

    const list = (await shopA.get('/interventions')).body;
    expect(list).not.toContain('12345');
    const exported = await readExportTable(
      Buffer.from((await shopA.get('/exports/interventions.xlsx')).rawPayload),
      'Demandes',
    );
    const text = JSON.stringify(exported);
    expect(text).not.toContain('NOTE-INTERNE-SECRETE');
    expect(exported.headers).not.toContain('Montant HT');

    const hq = await detail(tech, id);
    expect(hq.events.some((event) => event.text === 'NOTE-INTERNE-SECRETE')).toBe(true);
  });

  it('un échec d’envoi du bon reste visible et se rejoue', async () => {
    const { id } = (await newRequest(shopB)).json<{ id: string }>();
    await tech.post(`/interventions/${id}/qualification`, { decision: 'ACCEPT' });
    await tech.request({
      method: 'PATCH',
      url: `/interventions/${id}/treatment`,
      payload: { providerId },
    });
    mailbox.failures = 1;
    const sent = await tech.post(`/interventions/${id}/work-orders`, {});
    expect(sent.json()).toMatchObject({
      status: 'FAILED',
      attempts: 1,
      lastError: 'Messagerie indisponible (simulation)',
    });
    const order = sent.json<{ id: string }>();
    const afterFailure = await detail(tech, id);
    expect(afterFailure.workOrders?.[0]).toMatchObject({
      status: 'FAILED',
      lastError: 'Messagerie indisponible (simulation)',
    });
    expect(afterFailure.events.some((event) => event.type === 'WORK_ORDER_FAILED')).toBe(true);

    const retried = await tech.post(`/interventions/${id}/work-orders/${order.id}/retry`);
    expect(retried.json()).toMatchObject({ status: 'SENT', attempts: 2 });
    expect((await tech.post(`/interventions/${id}/work-orders/${order.id}/retry`)).statusCode).toBe(
      409,
    );
  });

  it('la file d’envoi retente seule, avec des délais croissants', async () => {
    const outboxId = await app.services.outbox.enqueue({
      sender: 'noreply',
      to: ['file@example.test'],
      subject: 'Test',
      text: 'Test',
    });
    mailbox.failures = 1;
    await app.services.outbox.processDue();
    const failed = await prisma.mailOutbox.findUniqueOrThrow({ where: { id: outboxId } });
    expect(failed).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect(failed.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    await app.services.outbox.processDue(new Date(Date.now() + 2 * 60_000));
    expect((await prisma.mailOutbox.findUniqueOrThrow({ where: { id: outboxId } })).status).toBe(
      'SENT',
    );
  });

  it('un profil « suivi » ne voit que le stade ; un siège ne voit que les services de ses espaces', async () => {
    const { id } = (await newRequest(shopA)).json<{ id: string }>();
    const list = (await mr.get('/interventions')).json<{
      view: string;
      items: Record<string, unknown>[];
    }>();
    expect(list.view).toBe('track');
    expect(list.items.length).toBeGreaterThan(0);
    for (const item of list.items)
      expect(Object.keys(item).sort()).toEqual([
        'createdAt',
        'id',
        'number',
        'service',
        'status',
        'store',
        'urgency',
      ]);
    expect((await mr.get(`/interventions/${id}`)).json<Record<string, unknown>>()).toMatchObject({
      trackOnly: true,
      status: 'NEW',
    });
    expect((await mr.get(`/attachments/${randomUUID()}/link`)).statusCode).toBe(403);

    // HQ_IT ne voit pas les demandes Technique.
    expect((await it_.get(`/interventions/${id}`)).statusCode).toBe(404);
    expect(
      (await it_.post(`/interventions/${id}/qualification`, { decision: 'ACCEPT' })).statusCode,
    ).toBe(404);
  });

  it('valide le paiement en deux étapes, par deux personnes différentes, sans seuil fixé', async () => {
    const { id } = (await newRequest(shopB)).json<{ id: string }>();
    await tech.post(`/interventions/${id}/qualification`, { decision: 'ACCEPT' });
    await tech.post(`/interventions/${id}/invoices`, {
      reference: 'FAC-FICTIVE-2',
      amountCents: 9_900,
      invoiceDate: '2030-02-01',
    });
    const invoiceId = (await detail(tech, id)).invoices?.[0]?.id ?? '';
    expect((await detail(tech, id)).invoices?.[0]?.requiredSteps).toEqual([1, 2]);
    // HQ_TECH n'a que pay.1 ; l'administrateur a pay.1 et pay.2.
    expect(
      (await tech.post(`/interventions/${id}/invoices/${invoiceId}/payments`, { step: 2 }))
        .statusCode,
    ).toBe(403);
    expect(
      (await admin.post(`/interventions/${id}/invoices/${invoiceId}/payments`, { step: 2 }))
        .statusCode,
    ).toBe(409);
    expect(
      (await tech.post(`/interventions/${id}/invoices/${invoiceId}/payments`, { step: 1 }))
        .statusCode,
    ).toBe(204);
    expect(
      (await techBis.post(`/interventions/${id}/invoices/${invoiceId}/payments`, { step: 1 }))
        .statusCode,
    ).toBe(409);
    expect(
      (await admin.post(`/interventions/${id}/invoices/${invoiceId}/payments`, { step: 2 }))
        .statusCode,
    ).toBe(204);
    expect(
      (await detail(tech, id)).invoices?.[0]?.validations.map((validation) => validation.step),
    ).toEqual([1, 2]);
  });

  describe('pièces jointes', () => {
    it('vérifie le contenu réel, refuse un virus, et sert le fichier par un lien signé temporaire', async () => {
      const { id } = (await newRequest(shopA)).json<{ id: string }>();
      const anonymous = await shopA.request({
        method: 'POST',
        url: `/interventions/${id}/attachments`,
        headers: { 'content-type': 'image/jpeg' },
        payload: JPEG,
      });
      expect(anonymous.statusCode).toBe(400);
      expect(anonymous.json<{ error: { message: string } }>().error.message).toContain('fonction');
      const fake = await shopA.request({
        method: 'POST',
        url: `/interventions/${id}/attachments?${DECLARANT_QUERY}`,
        headers: { 'content-type': 'image/jpeg' },
        payload: Buffer.from('MZ pas une image'),
      });
      expect(fake.statusCode).toBe(400);
      const eicar = Buffer.concat([
        PDF,
        Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'),
      ]);
      const virus = await shopA.request({
        method: 'POST',
        url: `/interventions/${id}/attachments?kind=OTHER&${DECLARANT_QUERY}`,
        headers: { 'content-type': 'application/pdf' },
        payload: eicar,
      });
      expect(virus.statusCode).toBe(400);
      expect(virus.body).toContain('antivirus');

      const uploaded = await shopA.request({
        method: 'POST',
        url: `/interventions/${id}/attachments?${DECLARANT_QUERY}`,
        headers: {
          'content-type': 'image/jpeg',
          'x-file-name': encodeURIComponent('../../etc/photo.JPG'),
        },
        payload: JPEG,
      });
      expect(uploaded.statusCode).toBe(201);
      const attachment = uploaded.json<{ id: string; fileName: string }>();
      expect(attachment.fileName).toBe('photo.jpg');
      const stored = await prisma.interventionAttachment.findUniqueOrThrow({
        where: { id: attachment.id },
      });
      expect(stored.storageKey).toMatch(/^interventions\/\d{4}\/\d{2}\/[0-9a-f-]{36}$/);

      const { url } = (await shopA.get(`/attachments/${attachment.id}/link`)).json<{
        url: string;
      }>();
      const download = await shopA.get(url);
      expect(download.statusCode).toBe(200);
      expect(download.rawPayload.equals(JPEG)).toBe(true);
      // Le lien est propre à l'utilisateur et expire.
      expect((await tech.get(url)).statusCode).toBe(403);
      expect((await shopA.get(url.replace(/exp=\d+/, 'exp=1'))).statusCode).toBe(403);
      expect((await shopA.get(url.replace(/sig=[^&]+/, 'sig=falsifie'))).statusCode).toBe(403);
    });
  });

  it('notifie la relance échue', async () => {
    const { id } = (await newRequest(shopB)).json<{ id: string }>();
    await tech.post(`/interventions/${id}/qualification`, { decision: 'ACCEPT' });
    await tech.post(`/interventions/${id}/reminders`, {
      dueAt: new Date(Date.now() - 60_000).toISOString(),
      note: 'Relancer le prestataire',
    });
    expect(await app.interventions.notifyDueReminders()).toBeGreaterThan(0);
    const notifications = (await tech.get('/notifications')).json<{
      items: { type: string; title: string }[];
    }>();
    expect(notifications.items.some((item) => item.type === 'intervention.reminder')).toBe(true);
    expect((await detail(tech, id)).reminders?.[0]?.overdue).toBe(true);
  });

  it('transfère une demande vers un autre service', async () => {
    const { id } = (await newRequest(shopA)).json<{ id: string }>();
    const response = await tech.post(`/interventions/${id}/reassign`, {
      service: 'IT',
      breakdownType: 'Réseau / Wi-Fi',
      note: 'Problème réseau',
    });
    expect(response.statusCode).toBe(204);
    expect((await it_.get(`/interventions/${id}`)).statusCode).toBe(200);
    expect((await tech.get(`/interventions/${id}`)).statusCode).toBe(404);
  });

  it('les exports reprennent exactement les lignes de l’écran, au même périmètre', async () => {
    for (const client of [shopA, mr, tech]) {
      const screen = (await client.get('/interventions?pageSize=200&sort=number&order=asc')).json<{
        items: { number: string }[];
        total: number;
      }>();
      const exported = await readExportTable(
        Buffer.from(
          (await client.get('/exports/interventions.xlsx?sort=number&order=asc')).rawPayload,
        ),
        'Demandes',
      );
      const numberColumn = exported.headers.indexOf('Numéro');
      expect(exported.rows.map((row) => row[numberColumn])).toEqual(
        screen.items.map((item) => item.number),
      );
      expect(exported.rows).toHaveLength(screen.total);
    }
    const mrExport = await readExportTable(
      Buffer.from((await mr.get('/exports/interventions.xlsx')).rawPayload),
      'Demandes',
    );
    expect(mrExport.headers).toEqual([
      'Numéro',
      'Date',
      'Gescode',
      'Magasin',
      'Enseigne',
      'Service',
      'Urgence',
      'Stade',
    ]);
    const gescodeColumn = mrExport.headers.indexOf('Gescode');
    expect(mrExport.rows.every((row) => row[gescodeColumn] === storeA.gescode)).toBe(true);
  });

  it('analyses et pilotage dans le périmètre', async () => {
    const stats = (await mr.get('/interventions-stats')).json<{
      total: number;
      byStore: { key: string }[];
    }>();
    expect(stats.total).toBeGreaterThan(0);
    expect(stats.byStore.map((row) => row.key)).toEqual([storeA.id]);
    const pdf = await admin.get('/exports/interventions-stats.pdf');
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const pilotage = (await admin.get('/interventions-pilotage?groupBy=banner')).json<{
      items: { open: number }[];
    }>();
    expect(pilotage.items.length).toBeGreaterThan(0);
    expect((await shopA.get('/interventions-stats')).statusCode).toBe(403);
  });

  it('paramètres : seuil et types de panne modifiables par l’administrateur, tracés', async () => {
    const current = (await admin.get('/settings/interventions')).json<{
      blockThreshold: number;
      breakdownTypes: Record<string, string[]>;
    }>();
    expect(current.breakdownTypes.TECHNICAL).toContain('Électricité');
    const update = await admin.request({
      method: 'PUT',
      url: '/admin/settings/interventions',
      payload: { ...current, paymentStep2ThresholdCents: 50_000 },
    });
    expect(update.statusCode).toBe(204);
    try {
      expect(await app.interventions.requiredSteps(10_000)).toEqual([1]);
      expect(await app.interventions.requiredSteps(60_000)).toEqual([1, 2]);
    } finally {
      await admin.request({
        method: 'PUT',
        url: '/admin/settings/interventions',
        payload: { ...current, paymentStep2ThresholdCents: null },
      });
    }
    expect(
      (
        await tech.request({
          method: 'PUT',
          url: '/admin/settings/interventions',
          payload: current,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      await prisma.auditLog.count({ where: { action: 'settings.interventions' } }),
    ).toBeGreaterThan(0);
  });

  it('la chronologie d’un dossier n’est pas modifiable, même directement en base', async () => {
    const event = await prisma.interventionEvent.findFirstOrThrow();
    await expect(
      prisma.interventionEvent.update({ where: { id: event.id }, data: { text: 'falsifié' } }),
    ).rejects.toThrow();
    await expect(
      prisma.interventionEvent.deleteMany({ where: { id: event.id } }),
    ).rejects.toThrow();
  });
});
