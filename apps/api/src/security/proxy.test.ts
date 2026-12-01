import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { testApp, testConfig } from '../test/helpers.js';

/**
 * Revue de sécurité 2026-12, constat AUTH-1 : l'adresse IP du client (limitation de débit,
 * journal d'audit) ne doit pas pouvoir être choisie par le client via X-Forwarded-For.
 */
describe('adresse IP du client derrière un mandataire', () => {
  let app: FastifyInstance | undefined;

  afterEach(async () => {
    await app?.close();
  });

  async function ipSeen(hops: string, forwarded: string): Promise<string> {
    app = await testApp({
      config: testConfig({ TRUST_PROXY_HOPS: hops }),
      extraRoutes: (instance) => {
        instance.get('/test/ip', { config: { access: { public: true } } }, (request) => ({
          ip: request.ip,
        }));
      },
    });
    const response = await app.inject({
      method: 'GET',
      url: '/test/ip',
      remoteAddress: '10.0.0.1',
      headers: { 'x-forwarded-for': forwarded },
    });
    return response.json<{ ip: string }>().ip;
  }

  it('ignore X-Forwarded-For sans mandataire déclaré', async () => {
    expect(await ipSeen('0', '203.0.113.9')).toBe('10.0.0.1');
  });

  it('ne croit que le dernier saut ajouté par le mandataire de confiance', async () => {
    // Le client a forgé « 198.51.100.1 » ; le mandataire (App Service) a ajouté la vraie adresse.
    expect(await ipSeen('1', '198.51.100.1, 203.0.113.9')).toBe('203.0.113.9');
  });
});
