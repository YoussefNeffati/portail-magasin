import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { safeEqual } from '../auth/crypto.js';
import { AppError } from '../errors.js';
import { actorOf, requirePrincipal } from '../policy/principal.js';
import type { AppServices } from '../services.js';

/**
 * Supervision (phase 8, tâche 7). /metrics est lu par l'outil de supervision avec un jeton
 * (pas de session) : sans METRICS_TOKEN configuré, la route n'existe pas (404).
 */
export const observabilityRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  app.get('/metrics', { config: { access: { public: true } } }, async (request, reply) => {
    const expected = services.config.METRICS_TOKEN;
    const sent = request.headers.authorization?.replace(/^Bearer /, '') ?? '';
    if (!expected) throw new AppError('NOT_FOUND');
    if (!safeEqual(sent, expected)) throw new AppError('UNAUTHENTICATED');
    const state = await services.alerts.opsState();
    return reply
      .header('content-type', 'text/plain; version=0.0.4; charset=utf-8')
      .header('cache-control', 'no-store')
      .send(
        services.metrics.render({
          portail_mail_failed_last_hour: state.failedMailsLastHour,
          portail_mail_queue_delay_minutes: state.oldestPendingMailMinutes,
        }),
      );
  });

  /** Alerte de test : vérifie de bout en bout que les alertes arrivent (recette, runbook). */
  app.post(
    '/admin/alerts/test',
    {
      config: { access: { permission: 'admin' } },
      schema: { response: { 204: z.null() } },
    },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      await services.alerts.send({
        rule: 'TEST',
        title: 'Alerte de test',
        detail: `Alerte déclenchée volontairement par ${principal.login} pour vérifier la chaîne d’alerte.`,
        runbook: 'Alertes',
      });
      await services.audit.record({
        action: 'ops.alert.test',
        outcome: 'SUCCESS',
        actor: actorOf(principal),
        request,
      });
      return reply.status(204).send(null);
    },
  );

  done();
};
