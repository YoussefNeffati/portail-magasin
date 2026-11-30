import type { FastifyInstance } from 'fastify';

export const JOB_INTERVAL_MS = 30_000;

/**
 * Tâches de fond légères (docs/01) : envoi et reprise des mails en file, relances échues.
 * Plusieurs instances peuvent tourner : chaque ligne est réservée par une mise à jour
 * conditionnelle, jamais traitée deux fois. Arrêtées avec le serveur.
 */
export function startJobs(app: FastifyInstance, intervalMs = JOB_INTERVAL_MS): void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await app.services.outbox.processDue();
      await app.interventions.notifyDueReminders();
    } catch (error) {
      app.log.error({ err: error }, 'Échec d’une tâche de fond');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  app.addHook('onClose', () => {
    clearInterval(timer);
  });
}
