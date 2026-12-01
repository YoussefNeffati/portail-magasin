// Test de charge de recette (phase 8, tâche 8) : même scénario que apps/api/scripts/charge-run.ts,
// pour l'environnement Azure de recette (phase 9). Données fictives uniquement.
// Usage : k6 run -e BASE_URL=https://recette.example -e CREDENTIALS=./identifiants.json k6-70-magasins.js
// Le fichier d'identifiants (hors dépôt) est produit par apps/api/scripts/charge-volume.ts ; les
// comptes du siège de recette passent la double authentification avec leur secret TOTP (non géré ici :
// utiliser des comptes magasin uniquement en recette, ou le script Node local pour le siège).
import { check, sleep } from 'k6';
import http from 'k6/http';

const BASE = __ENV.BASE_URL;
const credentials = JSON.parse(open(__ENV.CREDENTIALS));

export const options = {
  scenarios: {
    magasins: {
      executor: 'per-vu-iterations',
      vus: credentials.stores.length,
      iterations: 1,
      maxDuration: '10m',
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{type:lecture}': ['p(95)<800'],
    'http_req_duration{type:ecriture}': ['p(95)<1500'],
  },
};

const think = () => sleep(1 + Math.random() * 2);

export default function () {
  const store = credentials.stores[__VU - 1];
  const jar = http.cookieJar();
  const login = http.post(
    `${BASE}/auth/login`,
    JSON.stringify({ identifier: store.login, secret: store.secret }),
    { headers: { 'content-type': 'application/json', origin: BASE }, tags: { type: 'ecriture' } },
  );
  check(login, { 'connexion 200': (response) => response.status === 200 });
  const csrf = http.get(`${BASE}/auth/session`).json('csrfToken');
  const today = new Date().toISOString().slice(0, 10);
  const inTwoWeeks = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const deadline = Date.now() + 3 * 60 * 1000;
  while (Date.now() < deadline) {
    const list = http.get(`${BASE}/interventions?pageSize=30`, { tags: { type: 'lecture' } });
    check(list, { 'liste 200': (response) => response.status === 200 });
    think();
    const first = (list.json('items') || [])[0];
    if (first) http.get(`${BASE}/interventions/${first.id}`, { tags: { type: 'lecture' } });
    http.get(`${BASE}/calendar?from=${today}&to=${inTwoWeeks}`, { tags: { type: 'lecture' } });
    http.get(`${BASE}/me/recent`, { tags: { type: 'lecture' } });
    think();
    if (Math.random() < 0.15) http.get(`${BASE}/search?q=Froid`, { tags: { type: 'lecture' } });
    if (Math.random() < 0.05)
      http.post(
        `${BASE}/interventions`,
        JSON.stringify({
          service: 'TECHNICAL',
          breakdownType: 'Froid (meuble, chambre froide)',
          urgency: 'STANDARD',
          description: 'Demande fictive créée pendant le test de charge.',
          declarant: { firstName: 'Prénom', lastName: 'Fictif', jobTitle: 'Directeur' },
        }),
        {
          headers: { 'content-type': 'application/json', origin: BASE, 'x-csrf-token': csrf },
          tags: { type: 'ecriture' },
          responseCallback: http.expectedStatuses(201, 409),
        },
      );
    think();
  }
  jar.clear(BASE);
}
