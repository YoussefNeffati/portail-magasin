import { vi } from 'vitest';

export interface MockCall {
  method: string;
  path: string;
  /** Paramètres d'URL (« ?a=b »), pour vérifier les filtres envoyés. */
  search: string;
  headers: Record<string, string>;
  body: unknown;
}

type Handler = (call: MockCall) => { status?: number; body?: unknown };

/**
 * Faux serveur pour les tests du front : chaque route « MÉTHODE /chemin » renvoie une réponse.
 * Les appels sont enregistrés pour vérifier ce que le front envoie (jeton CSRF, corps…).
 */
export function mockApi(routes: Record<string, Handler | { status?: number; body?: unknown }>) {
  const calls: MockCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = input instanceof Request ? input.url : input.toString();
    const url = new URL(href, 'http://localhost');
    const call: MockCall = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      search: url.search,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    if (!route) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            error: { code: 'NOT_FOUND', message: 'Introuvable', correlationId: 't' },
          }),
          {
            status: 404,
          },
        ),
      );
    }
    const result = typeof route === 'function' ? route(call) : route;
    const status = result.status ?? 200;
    return Promise.resolve(
      new Response(status === 204 ? null : JSON.stringify(result.body ?? {}), { status }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls };
}

export const ANONYMOUS = { body: { authenticated: false } };

export function activeSession(
  overrides: { permissions?: string[]; role?: string; kind?: string; stage?: string } = {},
) {
  return {
    body: {
      authenticated: true,
      stage: overrides.stage ?? 'ACTIVE',
      csrfToken: 'jeton-csrf-de-test',
      expiresAt: '2030-01-01T00:00:00.000Z',
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        kind: overrides.kind ?? 'PERSON',
        role: overrides.role ?? 'HQ_TECH',
        login: 'personne@example.test',
        firstName: 'Prénom',
        lastName: 'Fictif',
        mfaEnabled: true,
        mfaRequired: true,
      },
      permissions: overrides.permissions ?? [],
      spaces: [],
    },
  };
}
