import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyRequest } from 'fastify';

/** Préfixes réservés à l'API : jamais servis par le repli vers l'application web. */
const API_PREFIXES = ['/api/', '/health', '/ready'];

/**
 * Sert le front compilé depuis l'API (une seule origine en production : pas de CORS, cookies simples).
 * Les fichiers hachés de Vite sont mis en cache longtemps ; index.html et le service worker jamais.
 */
export async function registerWebApp(app: FastifyInstance, webDistPath: string): Promise<void> {
  if (!existsSync(join(webDistPath, 'index.html'))) {
    throw new Error(`Front compilé introuvable : ${webDistPath}/index.html (lancer pnpm build).`);
  }

  // @fastify/static n'accepte pas de configuration de route : ses routes sont déclarées publiques
  // ici, dans un contexte encapsulé, avant la vérification du démarrage (policy/access.ts).
  await app.register(async (scope) => {
    scope.addHook('onRoute', (routeOptions) => {
      routeOptions.config = { ...routeOptions.config, access: { public: true } };
    });
    await scope.register(fastifyStatic, {
      root: webDistPath,
      index: 'index.html',
      wildcard: true,
      cacheControl: false,
      setHeaders(res, filePath) {
        const immutable = filePath.startsWith(join(webDistPath, 'assets') + sep);
        void res.header(
          'cache-control',
          immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        );
      },
    });
  });
}

/** Vrai si la requête est une navigation du navigateur vers une page de l'application web. */
export function isWebNavigation(request: FastifyRequest): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const path = request.url.split('?')[0] ?? '/';
  if (
    API_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))
  ) {
    return false;
  }
  const accept = request.headers.accept ?? '';
  return accept.includes('text/html');
}
