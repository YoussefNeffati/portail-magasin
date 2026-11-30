import { legalEntitySchema, storeSummarySchema } from '@portail/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requirePrincipal } from '../policy/principal.js';
import { entityScope, storeScope } from '../policy/policy.js';
import type { AppServices } from '../services.js';

/**
 * Magasins et entités visibles par l'utilisateur connecté, pour les sélecteurs et listes. Le
 * périmètre (entité + magasin) est appliqué dans la requête (docs/03 règles 1, 2 et 9).
 */
export const storeRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  const { prisma } = services;

  app.get(
    '/stores',
    {
      config: { access: { authenticated: true } },
      schema: { response: { 200: z.object({ items: z.array(storeSummarySchema) }) } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      const items = await prisma.store.findMany({
        where: storeScope(principal),
        orderBy: [{ gescode: 'asc' }],
        select: {
          id: true,
          gescode: true,
          name: true,
          banner: true,
          legalEntityId: true,
          isActive: true,
        },
      });
      return { items };
    },
  );

  app.get(
    '/legal-entities',
    {
      config: { access: { authenticated: true } },
      schema: { response: { 200: z.object({ items: z.array(legalEntitySchema) }) } },
    },
    async (request) => {
      const principal = requirePrincipal(request);
      const items = await prisma.legalEntity.findMany({
        where: { id: entityScope(principal).legalEntityId },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true },
      });
      return { items };
    },
  );

  done();
};
