import { rateCategory, type RateCategory } from '../security/limits.js';

/** Bornes des tranches de temps de réponse, en millisecondes. */
export const LATENCY_BUCKETS_MS = [50, 100, 250, 500, 1000, 2500, 5000] as const;

const WINDOW_MS = 60 * 60_000;

/** Horodatages récents (fenêtre d'une heure), pour compter « dans les N dernières minutes ». */
class RecentEvents {
  private times: number[] = [];

  add(now: number): void {
    this.times.push(now);
    if (this.times.length > 10_000 || (this.times[0] ?? now) < now - WINDOW_MS)
      this.times = this.times.filter((time) => time >= now - WINDOW_MS);
  }

  countSince(since: number): number {
    return this.times.filter((time) => time >= since).length;
  }
}

interface Histogram {
  buckets: number[];
  count: number;
  sumMs: number;
}

/**
 * Métriques de l'instance (phase 8, tâche 7) : requêtes par catégorie et classe de statut,
 * temps de réponse, erreurs serveur et échecs de connexion récents. **Aucune donnée personnelle** :
 * ni utilisateur, ni adresse IP, ni paramètre de route.
 */
export class Metrics {
  readonly startedAt = Date.now();
  private readonly requests = new Map<string, number>();
  private readonly latency = new Map<RateCategory | 'other', Histogram>();
  private readonly serverErrors = new RecentEvents();
  private readonly loginFailures = new RecentEvents();

  recordRequest(method: string, routeUrl: string | undefined, status: number, elapsedMs: number) {
    const category = routeUrl ? (rateCategory(method, routeUrl) ?? 'other') : 'other';
    const statusClass = `${String(Math.floor(status / 100))}xx`;
    const key = `${category}|${statusClass}`;
    this.requests.set(key, (this.requests.get(key) ?? 0) + 1);
    const histogram = this.latency.get(category) ?? {
      buckets: LATENCY_BUCKETS_MS.map(() => 0),
      count: 0,
      sumMs: 0,
    };
    LATENCY_BUCKETS_MS.forEach((bound, index) => {
      if (elapsedMs <= bound) histogram.buckets[index] = (histogram.buckets[index] ?? 0) + 1;
    });
    histogram.count += 1;
    histogram.sumMs += elapsedMs;
    this.latency.set(category, histogram);
    const now = Date.now();
    if (status >= 500) this.serverErrors.add(now);
    if (method === 'POST' && routeUrl === '/auth/login' && (status === 401 || status === 429))
      this.loginFailures.add(now);
  }

  serverErrorsSince(since: number): number {
    return this.serverErrors.countSince(since);
  }

  loginFailuresSince(since: number): number {
    return this.loginFailures.countSince(since);
  }

  /** Format texte Prometheus (lisible aussi par Application Insights / Azure Monitor). */
  render(extra: Readonly<Record<string, number>>): string {
    const lines: string[] = [
      '# HELP portail_requests_total Requêtes HTTP par catégorie et classe de statut.',
      '# TYPE portail_requests_total counter',
    ];
    for (const [key, value] of this.requests) {
      const [category, statusClass] = key.split('|');
      lines.push(
        `portail_requests_total{category="${category ?? ''}",status="${statusClass ?? ''}"} ${String(value)}`,
      );
    }
    lines.push(
      '# HELP portail_request_duration_ms Temps de réponse par catégorie (millisecondes).',
      '# TYPE portail_request_duration_ms histogram',
    );
    for (const [category, histogram] of this.latency) {
      LATENCY_BUCKETS_MS.forEach((bound, index) => {
        lines.push(
          `portail_request_duration_ms_bucket{category="${category}",le="${String(bound)}"} ${String(histogram.buckets[index] ?? 0)}`,
        );
      });
      lines.push(
        `portail_request_duration_ms_bucket{category="${category}",le="+Inf"} ${String(histogram.count)}`,
        `portail_request_duration_ms_sum{category="${category}"} ${histogram.sumMs.toFixed(1)}`,
        `portail_request_duration_ms_count{category="${category}"} ${String(histogram.count)}`,
      );
    }
    const now = Date.now();
    const gauges: Record<string, number> = {
      portail_uptime_seconds: Math.round((now - this.startedAt) / 1000),
      portail_server_errors_last_5m: this.serverErrorsSince(now - 5 * 60_000),
      portail_login_failures_last_15m: this.loginFailuresSince(now - 15 * 60_000),
      ...extra,
    };
    for (const [name, value] of Object.entries(gauges))
      lines.push(`# TYPE ${name} gauge`, `${name} ${String(value)}`);
    return `${lines.join('\n')}\n`;
  }
}
