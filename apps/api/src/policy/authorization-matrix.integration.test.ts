import { randomUUID } from 'node:crypto';
import { ROLES, type Role } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAuditModel, seedStoreResources, type StoreResources } from '../test/cases.js';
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
import type { RegisteredRoute } from './access.js';

const prisma = testPrisma();

type StoreTarget = Exclude<keyof StoreResources, 'markers'>;
type EntityTarget = 'person' | 'provider' | 'user' | 'import' | 'notification';

/**
 * Comment chaque route est couverte par la matrice rôle × route × périmètre (phase 8, tâche 2).
 * **Toute route doit trouver une règle** : une nouvelle route non classée fait échouer la CI.
 */
type Coverage =
  | { kind: 'store-resource'; target: StoreTarget }
  | { kind: 'entity-resource'; target: EntityTarget }
  | { kind: 'banner-content' }
  | { kind: 'collection' }
  | { kind: 'file' }
  | { kind: 'exempt'; reason: string };

const RULES: readonly [RegExp, Coverage][] = [
  [/^\/stores\/:id/, { kind: 'store-resource', target: 'store' }],
  [/^\/equipment\/:id/, { kind: 'store-resource', target: 'equipment' }],
  [/^\/interventions\/:id/, { kind: 'store-resource', target: 'intervention' }],
  [/^\/attachments\/:id/, { kind: 'store-resource', target: 'attachment' }],
  [/^\/cash-discrepancies\/:id/, { kind: 'store-resource', target: 'discrepancy' }],
  [/^\/safe-funds\/:id/, { kind: 'store-resource', target: 'safeFund' }],
  [/^\/finance-audits\/:id/, { kind: 'store-resource', target: 'audit' }],
  [/^\/hr\/(sanctions|sanction-statuses)\/:id/, { kind: 'store-resource', target: 'sanction' }],
  [/^\/hr\/inspections\/:id/, { kind: 'store-resource', target: 'inspection' }],
  [/^\/legal\/(cases|my-cases)\/:id/, { kind: 'store-resource', target: 'legal' }],
  [/^\/legal\/safety-actions\/:id/, { kind: 'store-resource', target: 'safetyAction' }],
  [/^\/documents\/:id/, { kind: 'store-resource', target: 'document' }],
  [/^\/staff-requests\/:id/, { kind: 'store-resource', target: 'staffRequest' }],
  [/^\/people\/:id/, { kind: 'entity-resource', target: 'person' }],
  [/^\/providers\/:id/, { kind: 'entity-resource', target: 'provider' }],
  [/^\/admin\/users\/:id/, { kind: 'entity-resource', target: 'user' }],
  [/^\/imports\/:id/, { kind: 'entity-resource', target: 'import' }],
  [/^\/notifications\/:id/, { kind: 'entity-resource', target: 'notification' }],
  [/^\/contents\/:space\/:slug/, { kind: 'banner-content' }],
  [
    /^\/imports\/(templates\/:kind|:kind\/preview)$/,
    { kind: 'exempt', reason: 'modèle vide ou dépôt d’un fichier : aucune ressource existante' },
  ],
  [
    /^\/contacts\/:id$/,
    {
      kind: 'exempt',
      reason: 'annuaire commun ; écriture réservée à contacts.edit (matrice des droits)',
    },
  ],
  [
    /^\/me\/preferences\/:key$/,
    { kind: 'exempt', reason: 'préférences du seul utilisateur connecté, par construction' },
  ],
];

function coverageOf(route: RegisteredRoute): Coverage | null {
  if ('public' in route.access)
    return { kind: 'exempt', reason: 'route publique (connexion, santé)' };
  const rule = RULES.find(([pattern]) => pattern.test(route.url));
  if (rule) return rule[1];
  if (route.url.includes(':')) return null;
  if (route.method !== 'GET')
    return {
      kind: 'exempt',
      reason: 'création ou action sans ressource : magasin cible vérifié dans les tests du module',
    };
  return /\.(xlsx|pdf|csv)$/.test(route.url) ? { kind: 'file' } : { kind: 'collection' };
}

/** Rôles limités à un magasin : le magasin A2 (même entité) leur est aussi étranger. */
const STORE_LIMITED: readonly Role[] = ['STORE', 'MRDR'];
const SESSION_ENDING = new Set(['/auth/logout', '/auth/logout-all']);

describeDb('matrice d’autorisation rôle × route × périmètre (intégration)', () => {
  let app: FastifyInstance;
  let inside: StoreResources;
  let sameEntity: StoreResources;
  let outside: StoreResources;
  const outsideEntity = {} as Record<EntityTarget, string>;
  let monopSlug: string;
  const clients = new Map<Role, TestClient>();

  beforeAll(async () => {
    app = await testApp();
    const entityA = await createEntity(prisma, 'Entité A');
    const entityB = await createEntity(prisma, 'Entité B');
    const storeA1 = await createStore(prisma, entityA.id);
    const storeA2 = await createStore(prisma, entityA.id);
    const storeB1 = await createStore(prisma, entityB.id);
    const model = await createAuditModel(prisma);
    const outsider = await createPerson(prisma, {
      role: 'ADMIN',
      legalEntityIds: [entityB.id],
    });
    inside = await seedStoreResources(prisma, storeA1, outsider.user.id, model.id);
    sameEntity = await seedStoreResources(prisma, storeA2, outsider.user.id, model.id);
    outside = await seedStoreResources(prisma, storeB1, outsider.user.id, model.id);

    outsideEntity.person = (await createOrgPerson(prisma, { legalEntityId: entityB.id })).id;
    outsideEntity.provider = (
      await prisma.provider.create({
        data: {
          name: `Prestataire B ${randomUUID().slice(0, 6)}`,
          service: 'TECHNICAL',
          legalEntityId: entityB.id,
        },
      })
    ).id;
    outsideEntity.user = outsider.user.id;
    outsideEntity.import = (
      await prisma.importBatch.create({
        data: {
          kind: 'STORES',
          fileName: 'import.xlsx',
          createdById: outsider.user.id,
          expiresAt: new Date(Date.now() + 3_600_000),
          rows: [],
          errorCount: 0,
        },
      })
    ).id;
    outsideEntity.notification = (
      await prisma.notification.create({
        data: { userId: outsider.user.id, type: 'TEST', title: 'Fictif', body: 'Fictif' },
      })
    ).id;
    monopSlug = `monop-${randomUUID().slice(0, 8)}`;
    await prisma.contentPage.create({
      data: {
        space: 'GENERAL',
        slug: monopSlug,
        title: 'Page Monop’ fictive',
        kind: 'PAGE',
        banner: 'MONOP',
        status: 'VALIDATED',
        body: 'Texte fictif',
        updatedBy: 'Test',
      },
    });

    for (const role of ROLES) {
      const client = new TestClient(app);
      if (role === 'STORE') {
        const account = await createStoreAccount(prisma, storeA1);
        await client.loginFully(account.gescode, account.accessCode);
      } else {
        const person = await createPerson(prisma, {
          role,
          legalEntityIds: [entityA.id],
          ...(role === 'MRDR' ? { managedStoreIds: [storeA1.id] } : {}),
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

  const routes = () =>
    app.routeRegistry.filter((route) => route.method !== 'HEAD' && !SESSION_ENDING.has(route.url));

  /** Remplace le premier paramètre par la ressource visée, les suivants par des inconnus. */
  const urlFor = (route: RegisteredRoute, id: string) => {
    let first = true;
    return route.url.replace(/:[A-Za-z]+/g, () => {
      if (!first) return randomUUID();
      first = false;
      return id;
    });
  };

  it('chaque route est couverte par une règle de la matrice', () => {
    const missing = routes()
      .filter((route) => coverageOf(route) === null)
      .map((route) => `${route.method} ${route.url}`);
    expect(missing).toEqual([]);
  });

  describe.each(ROLES)('profil %s', (role) => {
    const foreignStores = () => (STORE_LIMITED.includes(role) ? [outside, sameEntity] : [outside]);

    it('ressource hors périmètre : jamais de succès ni de fuite', async () => {
      for (const route of routes()) {
        const coverage = coverageOf(route);
        const targets: { id: string; markers: string[] }[] = [];
        if (coverage?.kind === 'store-resource')
          for (const resources of foreignStores())
            targets.push({ id: resources[coverage.target], markers: resources.markers });
        if (coverage?.kind === 'entity-resource')
          targets.push({ id: outsideEntity[coverage.target], markers: [] });
        for (const target of targets) {
          const response = await client(role).request({
            method: route.method,
            url: urlFor(route, target.id),
            ...(route.method === 'GET' ? {} : { payload: {} }),
          });
          const label = `${role} ${route.method} ${route.url} → ${String(response.statusCode)}`;
          expect(response.statusCode < 200 || response.statusCode >= 300, label).toBe(true);
          if (route.method === 'GET') expect([400, 403, 404], label).toContain(response.statusCode);
          for (const marker of target.markers) expect(response.body, label).not.toContain(marker);
        }
      }
    });

    it('listes, statistiques et recherches : aucune donnée hors périmètre', async () => {
      const markers = foreignStores().flatMap((resources) => resources.markers);
      for (const route of routes()) {
        if (coverageOf(route)?.kind !== 'collection') continue;
        const response = await client(role).get(
          route.url === '/search' ? '/search?q=fictif' : route.url,
        );
        const label = `${role} GET ${route.url}`;
        for (const marker of markers) expect(response.body, label).not.toContain(marker);
      }
    });
  });

  it('contenu réservé à une autre enseigne : introuvable pour un magasin Franprix', async () => {
    expect((await client('STORE').get(`/contents/GENERAL/${monopSlug}`)).statusCode).toBe(404);
    expect((await client('ADMIN').get(`/contents/GENERAL/${monopSlug}`)).statusCode).toBe(200);
  });

  it('les ressources du périmètre sont bien servies (contrôle des données de test)', async () => {
    const admin = client('ADMIN');
    for (const [url, id] of [
      ['/stores/:id', inside.store],
      ['/interventions/:id', inside.intervention],
      ['/cash-discrepancies/:id', inside.discrepancy],
      ['/safe-funds/:id', inside.safeFund],
      ['/finance-audits/:id', inside.audit],
      ['/hr/sanctions/:id', inside.sanction],
      ['/hr/inspections/:id', inside.inspection],
      ['/legal/cases/:id', inside.legal],
      ['/documents/:id/link', inside.document],
    ] as const) {
      const response = await admin.get(url.replace(':id', id));
      expect(response.statusCode, url).toBe(200);
    }
    // Les mêmes ressources du magasin voisin restent visibles du siège (même entité)…
    expect((await admin.get(`/interventions/${sameEntity.intervention}`)).statusCode).toBe(200);
    // … mais pas du MR, qui n'a que le magasin A1.
    expect((await client('MRDR').get(`/interventions/${sameEntity.intervention}`)).statusCode).toBe(
      404,
    );
  });
});
