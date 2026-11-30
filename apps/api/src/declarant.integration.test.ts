import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { declarantColumns } from './declarant.js';
import { requirePrincipal } from './policy/principal.js';
import {
  createEntity,
  createPerson,
  createStore,
  createStoreAccount,
  TEST_PASSWORD,
  TestClient,
} from './test/fixtures.js';
import { describeDb, testApp, testPrisma } from './test/helpers.js';

const prisma = testPrisma();

describeDb('nom du déclarant (intégration)', () => {
  let app: FastifyInstance;
  let store: TestClient;
  let person: TestClient;

  beforeAll(async () => {
    // Route d'écriture de test : la même vérification que celle des futurs modules métier.
    app = await testApp({
      extraRoutes: (instance) => {
        instance.post(
          '/test/declaration',
          { config: { access: { authenticated: true } } },
          async (request) => {
            const principal = requirePrincipal(request);
            const user = await prisma.user.findUniqueOrThrow({ where: { id: principal.userId } });
            return declarantColumns(
              principal,
              user,
              (request.body as { declarant?: unknown } | null)?.declarant,
            );
          },
        );
      },
    });
    const entity = await createEntity(prisma);
    const shop = await createStore(prisma, entity.id);
    const account = await createStoreAccount(prisma, shop);
    store = new TestClient(app);
    await store.loginFully(account.gescode, account.accessCode);
    const mr = await createPerson(prisma, { role: 'MRDR', legalEntityIds: [entity.id] });
    person = new TestClient(app);
    await person.loginFully(mr.email, TEST_PASSWORD);
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuse une écriture depuis un compte magasin sans nom de déclarant', async () => {
    const missing = await store.post('/test/declaration', {});
    expect(missing.statusCode).toBe(400);
    const partial = await store.post('/test/declaration', {
      declarant: { firstName: 'Prénom', lastName: ' ', jobTitle: '' },
    });
    expect(partial.statusCode).toBe(400);
    const paths = partial
      .json<{ error: { details: { path: string }[] } }>()
      .error.details.map((detail) => detail.path);
    expect(paths).toEqual(['declarant.lastName', 'declarant.jobTitle']);
  });

  it('enregistre le déclarant et la mention « compte du magasin »', async () => {
    const response = await store.post('/test/declaration', {
      declarant: { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Adjoint' },
    });
    expect(response.json()).toEqual({
      declarantName: 'Prénom Fictif',
      declarantRole: 'Adjoint',
      viaSharedAccount: true,
    });
  });

  it('prend la personne connectée comme déclarant pour un compte personnel', async () => {
    const response = await person.post('/test/declaration', {});
    expect(response.json()).toEqual({
      declarantName: 'Prénom Fictif',
      declarantRole: 'MRDR',
      viaSharedAccount: false,
    });
  });
});
