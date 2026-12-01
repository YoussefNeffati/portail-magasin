import { randomInt, randomUUID } from 'node:crypto';
import type { Role, SearchResult } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createEntity,
  createPerson,
  createStore,
  createStoreAccount,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { describeDb, testApp, testPrisma } from '../test/helpers.js';

const prisma = testPrisma();
const TAG = `Zircon${String(randomInt(10_000, 99_999))}`;

type Store = Awaited<ReturnType<typeof createStore>>;
type Group = SearchResult['group'];

/**
 * Groupes de dossiers que chaque profil doit retrouver pour un magasin de son périmètre
 * (docs/03) : la recherche n'en montre ni plus ni moins que les modules.
 */
const EXPECTED: Readonly<Partial<Record<Role, readonly Group[]>>> = {
  ADMIN: ['interventions', 'discrepancies', 'audits', 'sanctions', 'legal'],
  // Direction : statistiques RH seulement, pas le détail des sanctions.
  DIRECTION: ['interventions', 'discrepancies', 'audits', 'legal'],
  HQ_TECH: ['interventions'],
  HQ_IT: [],
  HQ_HR: ['sanctions'],
  // Juridique : espaces Juridique et Technique par défaut (docs/03).
  HQ_LEGAL: ['interventions', 'legal'],
  HQ_FINANCE: ['discrepancies', 'audits'],
  MRDR: ['interventions', 'discrepancies', 'audits', 'sanctions', 'legal'],
  STORE: ['interventions', 'audits', 'sanctions', 'legal'],
};

/** Un dossier de chaque module, dans le magasin donné. */
async function seedCases(store: Store, userId: string, modelId: string) {
  const suffix = String(randomInt(100_000, 999_999));
  const day = new Date('2026-11-20T00:00:00Z');
  await prisma.interventionRequest.create({
    data: {
      number: `DS-26-T${suffix}`,
      storeId: store.id,
      service: 'TECHNICAL',
      breakdownType: 'Éclairage',
      urgency: 'STANDARD',
      description: 'Panne fictive',
      createdById: userId,
    },
  });
  await prisma.cashDiscrepancy.create({
    data: {
      number: `EC-26-T${suffix}`,
      storeId: store.id,
      date: day,
      amountCents: -1500,
      reason: 'CASH_TO_JUSTIFY',
      createdById: userId,
      summaryKey: `test/${suffix}.pdf`,
      outboxId: randomUUID(),
    },
  });
  const audit = await prisma.financeAudit.create({
    data: {
      number: `AUD-26-T${suffix}`,
      storeId: store.id,
      modelId,
      modelSnapshot: { name: 'Modèle fictif', version: 1, sections: [] },
      auditDate: day,
      auditorId: userId,
      auditorName: 'Auditeur fictif',
      status: 'VALIDATED',
      scoreBp: 9000,
      validatedAt: day,
    },
  });
  await prisma.auditActionPlan.create({
    data: {
      auditId: audit.id,
      action: 'Action fictive',
      priority: 'HIGH',
      dueDate: new Date('2026-12-10T00:00:00Z'),
      owner: 'Responsable fictif',
      createdById: userId,
    },
  });
  await prisma.disciplinaryRequest.create({
    data: {
      number: `DS-26-R${suffix}`,
      storeId: store.id,
      createdById: userId,
      employeeFirstName: 'Salarié',
      employeeLastName: 'Fictif',
      employeeJobTitle: 'Employé',
      factsDate: day,
      findingDate: day,
      status: 'CONVOCATION_SENT',
      convocationDate: new Date('2026-12-08T00:00:00Z'),
    },
  });
  await prisma.legalCase.create({
    data: {
      number: `SIN-26-T${suffix}`,
      kind: 'CLAIM',
      storeId: store.id,
      eventDate: day,
      createdById: userId,
    },
  });
}

describeDb('pilotage : recherche, calendrier, tableau de bord (intégration)', () => {
  let app: FastifyInstance;
  let storeIn: Store;
  let storeOther: Store;
  let storeOut: Store;
  const clients = new Map<Role, TestClient>();

  beforeAll(async () => {
    app = await testApp();
    const entityA = await createEntity(prisma);
    const entityB = await createEntity(prisma);
    storeIn = await createStore(prisma, entityA.id);
    storeOther = await createStore(prisma, entityA.id);
    storeOut = await createStore(prisma, entityB.id);
    for (const store of [storeIn, storeOther, storeOut])
      await prisma.store.update({
        where: { id: store.id },
        data: { name: `${TAG} ${store.gescode}` },
      });
    const model = await prisma.financeAuditModel.create({
      data: {
        version: randomInt(1_000, 1_000_000),
        name: 'Modèle fictif',
        sections: [],
        createdBy: 'Test',
      },
    });
    const author = await createPerson(prisma, { role: 'ADMIN', legalEntityIds: [entityA.id] });
    for (const store of [storeIn, storeOther, storeOut])
      await seedCases(store, author.user.id, model.id);

    for (const role of Object.keys(EXPECTED) as Role[]) {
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

  const client = (role: Role) => {
    const found = clients.get(role);
    if (!found) throw new Error(`Client ${role} absent`);
    return found;
  };

  /** Magasins hors périmètre de droits pour un profil. */
  const forbiddenStores = (role: Role) =>
    role === 'STORE' || role === 'MRDR' ? [storeOther, storeOut] : [storeOut];

  describe.each(Object.keys(EXPECTED) as Role[])('profil %s', (role) => {
    it('recherche : chaque module applique son périmètre, aucun dossier hors périmètre', async () => {
      const response = await client(role).request({
        method: 'GET',
        url: `/search?q=${encodeURIComponent(TAG)}`,
      });
      expect(response.statusCode).toBe(200);
      const items = response.json<{ items: SearchResult[] }>().items;
      for (const item of items)
        for (const store of forbiddenStores(role))
          expect(item.subtitle ?? '', `${role} ${item.group} ${item.title}`).not.toContain(
            store.gescode,
          );
      const groups = new Set(
        items.filter((item) => item.subtitle?.includes(storeIn.gescode)).map((item) => item.group),
      );
      expect([...groups].sort()).toEqual([...(EXPECTED[role] ?? [])].sort());
      // Ni nom de salarié ni montant dans les résultats.
      expect(response.body).not.toContain('Salarié');
      expect(response.body).not.toContain('-1500');
    });

    it('calendrier : échéances du périmètre seulement', async () => {
      const response = await client(role).request({
        method: 'GET',
        url: '/calendar?from=2026-12-01&to=2026-12-31',
      });
      expect(response.statusCode).toBe(200);
      const items = response.json<{ items: { kind: string; store: string | null }[] }>().items;
      for (const item of items)
        for (const store of forbiddenStores(role))
          expect(item.store ?? '').not.toContain(store.gescode);
      const mine = items.filter((item) => item.store?.includes(storeIn.gescode));
      const kinds = new Set(mine.map((item) => item.kind));
      expect(kinds.has('HR_CONVOCATION')).toBe(
        (EXPECTED[role] ?? []).includes('sanctions') && role !== 'STORE',
      );
    });

    it('tableau de bord : tuiles des modules accessibles, au périmètre', async () => {
      const response = await client(role).request({
        method: 'GET',
        url: `/dashboard?storeIds=${storeIn.id}`,
      });
      expect(response.statusCode).toBe(200);
      const tiles = response.json<{ tiles: { key: string; value: number }[] }>().tiles;
      const keys = tiles.map((tile) => tile.key);
      if (role === 'HQ_TECH') expect(keys).toEqual(['interventions']);
      if (role === 'STORE') {
        expect(keys).not.toContain('discrepancies');
        expect(keys).not.toContain('sanctions');
      }
      // Le filtre d'écran s'ajoute au périmètre : un magasin hors périmètre donne zéro.
      const outside = await client(role).request({
        method: 'GET',
        url: `/dashboard?storeIds=${storeOut.id}`,
      });
      for (const tile of outside.json<{ tiles: { value: number }[] }>().tiles)
        expect(tile.value).toBe(0);
    });
  });

  it('calendrier : période bornée', async () => {
    const response = await client('ADMIN').request({
      method: 'GET',
      url: '/calendar?from=2026-01-01&to=2026-12-31',
    });
    expect(response.statusCode).toBe(400);
  });

  it('recherche : au moins deux caractères', async () => {
    const response = await client('ADMIN').request({ method: 'GET', url: '/search?q=a' });
    expect(response.statusCode).toBe(400);
  });
});
