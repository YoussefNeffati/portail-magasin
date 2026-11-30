import { apiErrorSchema, CORRELATION_ID_HEADER } from '@portail/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from './errors.js';
import { fakeDatabase, testApp, testConfig } from './test/helpers.js';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /health', () => {
  it('répond ok sans donnée sensible', async () => {
    app = await testApp();
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    expect(response.headers['cache-control']).toBe('no-store');
  });
});

describe('GET /ready', () => {
  it('répond prêt quand la base répond', async () => {
    app = await testApp({ database: fakeDatabase(true) });
    const response = await app.inject({ method: 'GET', url: '/ready' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ready' });
  });

  it('répond 503 au format d’erreur stable quand la base ne répond pas', async () => {
    app = await testApp({ database: fakeDatabase(false) });
    const response = await app.inject({ method: 'GET', url: '/ready' });
    expect(response.statusCode).toBe(503);
    const body = apiErrorSchema.parse(response.json());
    expect(body.error.code).toBe('NOT_READY');
    expect(body.error.message).toBe('Le service est momentanément indisponible.');
  });
});

describe('identifiant de corrélation', () => {
  it('en génère un et le renvoie dans l’en-tête et dans les erreurs', async () => {
    app = await testApp();
    const response = await app.inject({ method: 'GET', url: '/inconnu' });
    const header = response.headers[CORRELATION_ID_HEADER];
    expect(header).toMatch(/^[0-9a-f-]{36}$/);
    expect(apiErrorSchema.parse(response.json()).error.correlationId).toBe(header);
  });

  it('reprend un identifiant entrant valide', async () => {
    app = await testApp();
    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { [CORRELATION_ID_HEADER]: 'trace-1234abcd' },
    });
    expect(response.headers[CORRELATION_ID_HEADER]).toBe('trace-1234abcd');
  });

  it('ignore un identifiant entrant malformé', async () => {
    app = await testApp();
    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { [CORRELATION_ID_HEADER]: '<script>' },
    });
    expect(response.headers[CORRELATION_ID_HEADER]).not.toBe('<script>');
  });
});

describe('gestion d’erreurs uniforme', () => {
  async function appWithTestRoutes() {
    return testApp({
      extraRoutes: (instance) => {
        const typed = instance.withTypeProvider<ZodTypeProvider>();
        const access = { access: { public: true as const } };
        typed.post(
          '/test/validation',
          { config: access, schema: { body: z.object({ name: z.string().min(2) }) } },
          () => ({ ok: true }),
        );
        typed.get('/test/app-error', { config: access }, () => {
          throw new AppError('FORBIDDEN');
        });
        typed.get('/test/crash', { config: access }, () => {
          throw new Error('détail interne à ne pas exposer');
        });
      },
    });
  }

  it('renvoie 404 au format stable pour une route inconnue', async () => {
    app = await testApp();
    const response = await app.inject({ method: 'GET', url: '/api/inconnu' });
    expect(response.statusCode).toBe(404);
    expect(apiErrorSchema.parse(response.json()).error).toMatchObject({
      code: 'NOT_FOUND',
      message: 'La ressource demandée est introuvable.',
    });
  });

  it('renvoie 400 avec le détail des champs invalides, en français', async () => {
    app = await appWithTestRoutes();
    const response = await app.inject({
      method: 'POST',
      url: '/test/validation',
      payload: { name: 'a' },
    });
    expect(response.statusCode).toBe(400);
    const body = apiErrorSchema.parse(response.json());
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details?.[0]?.path).toBe('name');
    expect(body.error.details?.[0]?.message).toMatch(/trop petit|caractères/i);
  });

  it('renvoie 400 pour un JSON mal formé', async () => {
    app = await appWithTestRoutes();
    const response = await app.inject({
      method: 'POST',
      url: '/test/validation',
      headers: { 'content-type': 'application/json' },
      payload: '{"name":',
    });
    expect(response.statusCode).toBe(400);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe('VALIDATION_ERROR');
  });

  it('traduit une AppError', async () => {
    app = await appWithTestRoutes();
    const response = await app.inject({ method: 'GET', url: '/test/app-error' });
    expect(response.statusCode).toBe(403);
    expect(apiErrorSchema.parse(response.json()).error.code).toBe('FORBIDDEN');
  });

  it('masque le détail des erreurs inattendues', async () => {
    app = await appWithTestRoutes();
    const response = await app.inject({ method: 'GET', url: '/test/crash' });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('détail interne');
    expect(apiErrorSchema.parse(response.json()).error.code).toBe('INTERNAL_ERROR');
  });
});

describe('en-têtes de sécurité', () => {
  it('pose une CSP stricte et les en-têtes de base', async () => {
    app = await testApp();
    const response = await app.inject({ method: 'GET', url: '/health' });
    const csp = String(response.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers['permissions-policy']).toContain('camera=(self)');
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('active HSTS quand le portail est servi en HTTPS', async () => {
    app = await testApp({ config: testConfig({ APP_BASE_URL: 'https://portail.example.test' }) });
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.headers['strict-transport-security']).toContain('max-age=31536000');
  });
});
