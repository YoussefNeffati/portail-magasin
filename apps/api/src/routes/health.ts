import { healthResponseSchema, readyResponseSchema } from '@portail/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { DatabaseHealth } from '../db.js';
import { AppError } from '../errors.js';

export interface HealthRoutesOptions {
  database: DatabaseHealth;
}

/** Sondes d'exploitation. Elles ne renvoient aucune donnée sensible (ni version, ni détail d'erreur). */
export const healthRoutes: FastifyPluginCallbackZod<HealthRoutesOptions> = (app, options, done) => {
  app.get(
    '/health',
    { config: { access: { public: true } }, schema: { response: { 200: healthResponseSchema } } },
    (_request, reply) => {
      void reply.header('cache-control', 'no-store');
      return { status: 'ok' as const };
    },
  );

  app.get(
    '/ready',
    { config: { access: { public: true } }, schema: { response: { 200: readyResponseSchema } } },
    async (_request, reply) => {
      void reply.header('cache-control', 'no-store');
      if (!(await options.database.isReachable())) {
        throw new AppError('NOT_READY');
      }
      return { status: 'ready' as const };
    },
  );
  done();
};
