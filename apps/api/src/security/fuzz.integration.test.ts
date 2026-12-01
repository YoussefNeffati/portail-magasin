import { randomBytes, randomUUID } from 'node:crypto';
import { apiErrorSchema } from '@portail/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { z } from 'zod';
import type { RegisteredRoute } from '../policy/access.js';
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
const SESSION_ENDING = new Set(['/auth/logout', '/auth/logout-all']);

/** Valeurs hostiles injectées champ par champ. */
const HOSTILE: readonly unknown[] = [
  null,
  '',
  'x'.repeat(100_000),
  -1,
  1e308,
  Number.MAX_SAFE_INTEGER,
  [],
  {},
  [{ a: [{ b: [1] }] }],
  true,
  '<script>alert(1)</script>',
  "' OR 1=1 --",
  '\u0000‮\ud83d',
  '../../../../etc/passwd',
  '2026-02-31',
  'not-a-uuid',
];

/** Payloads entiers malformés, envoyés à toutes les routes d'écriture. */
function deepObject(depth: number): unknown {
  let value: unknown = 'fond';
  for (let index = 0; index < depth; index += 1) value = { a: value };
  return value;
}
const GENERIC: readonly string[] = [
  'null',
  '[]',
  '"chaîne"',
  '42',
  '{',
  '{"a":',
  JSON.stringify(deepObject(500)),
  '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}',
];

/** Clés déclarées dans un schéma Zod de corps (objet, union, extension, transformation). */
function keysOf(schema: unknown, seen = new Set<unknown>()): string[] {
  if (!schema || typeof schema !== 'object' || seen.has(schema)) return [];
  seen.add(schema);
  if (schema instanceof z.ZodObject) return Object.keys(schema.shape);
  const def = (schema as { def?: Record<string, unknown> }).def ?? {};
  const inner = [
    def.in,
    def.innerType,
    def.schema,
    ...((def.options as unknown[] | undefined) ?? []),
  ];
  return [...new Set(inner.flatMap((item) => keysOf(item, seen)))];
}

function isUpload(route: RegisteredRoute): boolean {
  return (
    route.method === 'POST' &&
    (route.url.endsWith('/attachments') ||
      route.url === '/documents' ||
      route.url.endsWith('/preview'))
  );
}

/**
 * Fuzzing léger (phase 8, tâche 3) : aucune entrée ne doit provoquer d'erreur serveur, de pile
 * d'appels, de texte de la base ou de pollution de prototype.
 */
describeDb('robustesse des entrées (fuzzing léger)', () => {
  let app: FastifyInstance;
  const clients: [string, TestClient][] = [];

  beforeAll(async () => {
    app = await testApp();
    const entity = await createEntity(prisma);
    const store = await createStore(prisma, entity.id);
    const admin = await createPerson(prisma, {
      role: 'ADMIN',
      legalEntityIds: [entity.id],
      mfa: true,
    });
    const adminClient = new TestClient(app);
    await adminClient.loginFully(admin.email, TEST_PASSWORD, admin.mfaSecret);
    const account = await createStoreAccount(prisma, store);
    const storeClient = new TestClient(app);
    await storeClient.loginFully(account.gescode, account.accessCode);
    clients.push(['ADMIN', adminClient], ['STORE', storeClient]);
  });

  afterAll(async () => {
    await app.close();
  });

  const writes = () =>
    app.routeRegistry.filter(
      (route) =>
        !['GET', 'HEAD'].includes(route.method) &&
        !SESSION_ENDING.has(route.url) &&
        !('public' in route.access),
    );

  const concrete = (route: RegisteredRoute) => route.url.replace(/:[A-Za-z]+/g, randomUUID());

  function expectClean(response: LightMyRequestResponse, label: string) {
    expect(response.statusCode, `${label} → ${String(response.statusCode)}`).toBeLessThan(500);
    expect(response.body, label).not.toMatch(/\n\s+at |Prisma|SELECT |INSERT /);
    if (response.statusCode >= 400)
      expect(apiErrorSchema.safeParse(response.json()).success, label).toBe(true);
  }

  it.each(['ADMIN', 'STORE'])(
    'profil %s : corps malformés et champs hostiles',
    async (name) => {
      const client = clients.find(([role]) => role === name)?.[1];
      if (!client) throw new Error('client absent');
      let requests = 0;
      let fields = 0;
      for (const route of writes()) {
        if (isUpload(route)) continue;
        const url = concrete(route);
        for (const raw of GENERIC) {
          const response = await client.request({
            method: route.method,
            url,
            payload: raw,
            headers: { 'content-type': 'application/json' },
          });
          expectClean(response, `${name} ${route.method} ${route.url} ${raw.slice(0, 30)}`);
          requests += 1;
        }
        for (const key of keysOf(route.bodySchema)) {
          fields += 1;
          for (const value of HOSTILE) {
            const response = await client.request({
              method: route.method,
              url,
              payload: { [key]: value },
            });
            expectClean(response, `${name} ${route.method} ${route.url} ${key}`);
            requests += 1;
          }
        }
      }
      expect(requests).toBeGreaterThan(500);
      // Les champs des schémas Zod ont bien été trouvés et mutés.
      expect(fields).toBeGreaterThan(150);
      // Aucune pollution du prototype des objets du serveur.
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      // La session est restée valide pendant toute la campagne.
      expect((await client.get('/auth/session')).statusCode).toBe(200);
    },
    180_000,
  );

  it('téléversements : octets aléatoires, types trompeurs, corps vide ou trop gros', async () => {
    const client = clients[0]?.[1];
    if (!client) throw new Error('client absent');
    const bodies: [string, Buffer][] = [
      ['image/jpeg', randomBytes(2048)],
      ['application/pdf', Buffer.from('%PDF-pas vraiment un PDF')],
      ['application/pdf', Buffer.alloc(0)],
      ['text/html', Buffer.from('<script>alert(1)</script>')],
      ['application/octet-stream', Buffer.from('MZ\u0090\u0000exécutable fictif')],
      ['application/pdf', Buffer.alloc(30 * 1024 * 1024, 1)],
    ];
    for (const route of app.routeRegistry.filter(isUpload)) {
      for (const [type, body] of bodies) {
        const response = await client.request({
          method: 'POST',
          url: concrete(route),
          payload: body,
          headers: { 'content-type': type, 'x-file-name': '../../évasion.pdf' },
        });
        expectClean(response, `POST ${route.url} ${type} ${String(body.length)}`);
        expect(response.statusCode, route.url).not.toBe(201);
      }
    }
  }, 120_000);
});
