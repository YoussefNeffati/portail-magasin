/**
 * Test de charge local (phase 8, tâche 8) : 70 comptes magasin et 7 comptes du siège actifs en
 * même temps, avec un temps de réflexion de 1 à 3 s entre deux actions (pic de matinée).
 * Usage : BASE_URL=http://127.0.0.1:4180 DURATION_S=180 tsx scripts/charge-run.ts <identifiants.json>
 * Le scénario équivalent pour la recette Azure est scripts/charge/k6-70-magasins.js.
 */
import { readFileSync } from 'node:fs';
import { totpCode, totpStep } from '../src/auth/totp.js';

interface Credentials {
  stores: { login: string; secret: string }[];
  hq: { role: string; login: string; password: string; mfaSecret: string }[];
}

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4180';
const DURATION_MS = Number(process.env.DURATION_S ?? '180') * 1000;
const credentials = JSON.parse(readFileSync(process.argv[2] ?? '', 'utf8')) as Credentials;

const samples = new Map<string, { ms: number[]; errors: number; statuses: Map<number, number> }>();
function record(label: string, ms: number, status: number) {
  const entry = samples.get(label) ?? { ms: [], errors: 0, statuses: new Map<number, number>() };
  entry.ms.push(ms);
  if (status >= 400) entry.errors += 1;
  entry.statuses.set(status, (entry.statuses.get(status) ?? 0) + 1);
  samples.set(label, entry);
}

class User {
  private cookie = '';
  private csrf = '';
  constructor(readonly name: string) {}

  async call(label: string, method: string, path: string, body?: unknown): Promise<Response> {
    const started = performance.now();
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        origin: BASE,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(method !== 'GET' && this.csrf ? { 'x-csrf-token': this.csrf } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0] ?? '';
    await response.arrayBuffer();
    record(label, performance.now() - started, response.status);
    return response;
  }

  async refreshCsrf() {
    const response = await fetch(`${BASE}/auth/session`, { headers: { cookie: this.cookie } });
    this.csrf = ((await response.json()) as { csrfToken?: string }).csrfToken ?? '';
  }

  async login(identifier: string, secret: string, mfaSecret?: string) {
    const response = await this.call('POST /auth/login', 'POST', '/auth/login', {
      identifier,
      secret,
    });
    if (response.status !== 200) throw new Error(`Connexion refusée pour ${this.name}`);
    await this.refreshCsrf();
    if (mfaSecret) {
      const code = totpCode(mfaSecret, totpStep(new Date()));
      const verified = await this.call('POST /auth/mfa/verify', 'POST', '/auth/mfa/verify', {
        code,
      });
      if (verified.status !== 200)
        throw new Error(`Double authentification refusée pour ${this.name}`);
      await this.refreshCsrf();
    }
  }

  async json<T>(label: string, path: string): Promise<T | null> {
    const started = performance.now();
    const response = await fetch(`${BASE}${path}`, {
      headers: { cookie: this.cookie, accept: 'application/json' },
    });
    const text = await response.text();
    record(label, performance.now() - started, response.status);
    return response.ok ? (JSON.parse(text) as T) : null;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** THINK_FACTOR < 1 : variante de stress (temps de réflexion réduit). */
const THINK_FACTOR = Number(process.env.THINK_FACTOR ?? '1');
const think = () => sleep((1000 + Math.random() * 2000) * THINK_FACTOR);
const today = new Date().toISOString().slice(0, 10);
const inTwoWeeks = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);

async function storeLoop(user: User, deadline: number) {
  while (Date.now() < deadline) {
    const list = await user.json<{ items: { id: string }[] }>(
      'GET /interventions (liste)',
      '/interventions?pageSize=30',
    );
    await think();
    const first = list?.items[Math.floor(Math.random() * Math.min(10, list.items.length))];
    if (first) await user.json('GET /interventions/:id', `/interventions/${first.id}`);
    await think();
    await user.json('GET /calendar', `/calendar?from=${today}&to=${inTwoWeeks}`);
    await user.json('GET /me/recent', '/me/recent');
    await think();
    if (Math.random() < 0.15) await user.json('GET /search', '/search?q=Froid');
    if (Math.random() < 0.05)
      await user.call('POST /interventions', 'POST', '/interventions', {
        service: 'TECHNICAL',
        breakdownType: 'Froid (meuble, chambre froide)',
        urgency: 'STANDARD',
        description: 'Demande fictive créée pendant le test de charge.',
        declarant: { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Directeur' },
      });
    await think();
  }
}

const FINANCE_ROLES = new Set(['ADMIN', 'HQ_FINANCE', 'DIRECTION']);

async function hqLoop(user: User, deadline: number) {
  while (Date.now() < deadline) {
    await user.json(
      'GET /interventions (siège, filtre)',
      '/interventions?pageSize=30&statuses=NEW',
    );
    await think();
    await user.json('GET /interventions-stats', '/interventions-stats');
    await think();
    await user.json('GET /dashboard', `/dashboard?from=${today.slice(0, 4)}-01-01&to=${today}`);
    // Seuls les profils qui ont le suivi des écarts appellent la liste (sinon 403 attendu).
    if (FINANCE_ROLES.has(user.name))
      await user.json('GET /cash-discrepancies', '/cash-discrepancies?pageSize=50');
    await think();
    if (Math.random() < 0.2)
      await user.call(
        'GET /exports/interventions.xlsx',
        'GET',
        '/exports/interventions.xlsx?statuses=NEW',
      );
    await user.json('GET /search', '/search?q=CH-00');
    await think();
  }
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
};

const users: Promise<void>[] = [];
const deadline = Date.now() + DURATION_MS;
const startedAt = Date.now();
for (const [index, store] of credentials.stores.entries()) {
  const user = new User(store.login);
  users.push(
    (async () => {
      await sleep(index * 100); // montée en charge progressive (7 s)
      await user.login(store.login, store.secret);
      await storeLoop(user, deadline);
    })(),
  );
}
for (const person of credentials.hq) {
  const user = new User(person.role);
  users.push(
    (async () => {
      await user.login(person.login, person.password, person.mfaSecret);
      await hqLoop(user, deadline);
    })(),
  );
}
const results = await Promise.allSettled(users);
const failedUsers = results.filter(
  (result): result is PromiseRejectedResult => result.status === 'rejected',
);

const lines = [
  `| Requête | Nombre | Erreurs | Statuts | p50 (ms) | p95 (ms) | p99 (ms) | max (ms) |`,
  `|---|---:|---:|---|---:|---:|---:|---:|`,
];
let total = 0;
let errors = 0;
for (const [label, entry] of [...samples].sort(([a], [b]) => a.localeCompare(b))) {
  total += entry.ms.length;
  errors += entry.errors;
  lines.push(
    `| ${label} | ${String(entry.ms.length)} | ${String(entry.errors)} | ${[...entry.statuses].map(([code, count]) => `${String(code)}×${String(count)}`).join(' ')} | ${percentile(entry.ms, 50).toFixed(0)} | ${percentile(entry.ms, 95).toFixed(0)} | ${percentile(entry.ms, 99).toFixed(0)} | ${Math.max(...entry.ms).toFixed(0)} |`,
  );
}
const seconds = (Date.now() - startedAt) / 1000;
process.stdout.write(
  `${lines.join('\n')}\n\nDurée ${seconds.toFixed(0)} s, ${String(total)} requêtes (${(total / seconds).toFixed(1)} req/s), ${String(errors)} erreur(s), ${String(failedUsers.length)} utilisateur(s) en échec.\n`,
);
for (const failure of failedUsers)
  process.stdout.write(`${String(failure.reason)}
`);
