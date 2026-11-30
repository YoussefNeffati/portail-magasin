import { describe, expect, it } from 'vitest';
import { testApp } from '../test/helpers.js';

describe('contrat : toute route déclare son accès', () => {
  it('refuse de démarrer si une route n’a pas de déclaration', async () => {
    await expect(
      testApp({ extraRoutes: (app) => app.get('/oubli', () => ({ ok: true })) }),
    ).rejects.toThrow(/Routes sans déclaration d'accès valide[\s\S]*GET,HEAD \/oubli|GET \/oubli/);
  });

  it('refuse de démarrer si une permission est inconnue', async () => {
    await expect(
      testApp({
        extraRoutes: (app) =>
          app.get(
            '/inconnue',
            { config: { access: { permission: 'n.existe.pas' as never } } },
            () => ({ ok: true }),
          ),
      }),
    ).rejects.toThrow(/permission inconnue : n\.existe\.pas/);
  });

  it('enregistre chaque route de l’application avec sa déclaration', async () => {
    const app = await testApp();
    expect(app.routeRegistry.length).toBeGreaterThan(10);
    for (const route of app.routeRegistry) expect(route.access).toBeDefined();
    const login = app.routeRegistry.find((route) => route.url === '/auth/login');
    expect(login?.access).toEqual({ public: true });
    await app.close();
  });
});
