import type { FastifyInstance } from 'fastify';

export const JOB_INTERVAL_MS = 30_000;

/**
 * Tâches de fond légères (docs/01) : envoi et reprise des mails en file, relances échues,
 * échéances des plans d'action d'audit, alertes de délai RH et conservation (une fois par jour).
 * Plusieurs instances peuvent tourner : chaque ligne est réservée par une mise à jour
 * conditionnelle, jamais traitée deux fois. Démarrées après l'écoute : la fonction renvoyée
 * les arrête (un hook ne peut plus être ajouté à un serveur déjà démarré).
 */
export function startJobs(app: FastifyInstance, intervalMs = JOB_INTERVAL_MS): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await app.services.outbox.processDue();
      await app.interventions.notifyDueReminders();
      await app.financeAudits.notifyDuePlans();
      await app.hrCompliance.runDaily();
      await app.services.notifications.sendDigests();
      await app.services.alerts.evaluate();
    } catch (error) {
      app.log.error({ err: error }, 'Échec d’une tâche de fond');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
