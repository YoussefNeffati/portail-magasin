import { contactSchema, recentItemSchema, ROLE_LABELS, type Permission } from '@portail/shared';
import { Link } from 'react-router';
import { z } from 'zod';
import { useApi } from '../api/useApi';
import { useAuth } from '../auth/auth-context';
import { today } from './finance/finance-utils';
import { CalendarList } from './pilotage/PilotagePages';
import { calendarSchema } from './pilotage/schemas';

const recentSchema = z.object({ items: z.array(recentItemSchema) });
const contactsSchema = z.object({ items: z.array(contactSchema) });

interface Shortcut {
  to: string;
  label: string;
  permissions: Permission[];
}

/** Actions rapides : affichées selon les droits (le serveur décide de toute façon). */
const QUICK_ACTIONS: readonly Shortcut[] = [
  { to: '/interventions/nouvelle', label: 'Demander une intervention', permissions: ['di.create'] },
  {
    to: '/finance/ecarts/nouveau',
    label: 'Déclarer un écart de caisse',
    permissions: ['finance.discrepancy.create'],
  },
  {
    to: '/juridique/declarer',
    label: 'Déclarer un contrôle ou un sinistre',
    permissions: ['legal.declare'],
  },
  {
    to: '/rh/sanctions/nouvelle',
    label: 'Demander une sanction',
    permissions: ['hr.sanction.create'],
  },
  { to: '/formations', label: 'Demander une formation', permissions: ['hr.requests.create'] },
];

const SPACES: readonly Shortcut[] = [
  {
    to: '/interventions',
    label: 'Espace Interventions',
    permissions: ['di.view', 'di.own', 'track'],
  },
  {
    to: '/finance',
    label: 'Espace Flux financier',
    permissions: [
      'finance.discrepancy.view',
      'finance.discrepancy.create',
      'finance.safefund.view',
      'finance.audit.view',
    ],
  },
  {
    to: '/rh',
    label: 'Espace RH',
    permissions: [
      'hr.sanction.create',
      'hr.sanction.view',
      'hr.sanction.process',
      'hr.sanction.stats',
      'hr.inspection.declare',
      'hr.inspection.view',
    ],
  },
  {
    to: '/juridique',
    label: 'Espace Juridique',
    permissions: ['legal.declare', 'legal.view', 'legal.edit', 'legal.analytics'],
  },
  { to: '/contenus', label: 'Procédures et fiches', permissions: [] },
  { to: '/documentation', label: 'Documents et DUERP', permissions: [] },
  { to: '/formations', label: 'Formations et recrutement', permissions: [] },
  { to: '/contacts-utiles', label: 'Contacts utiles', permissions: [] },
  { to: '/calendrier', label: 'Calendrier des échéances', permissions: [] },
  { to: '/tableau-de-bord', label: 'Tableau de bord des indicateurs', permissions: [] },
];

function addDays(day: string, days: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export function HomePage() {
  const { session, hasPermission } = useAuth();
  const user = session?.user;
  const name = user?.kind === 'PERSON' ? user.firstName : null;
  const allowed = (item: Shortcut) =>
    item.permissions.length === 0 || hasPermission(...item.permissions);
  const start = today();
  const calendar = useApi(`/calendar?from=${start}&to=${addDays(start, 14)}`, calendarSchema);
  const recent = useApi('/me/recent', recentSchema);
  const contacts = useApi('/contacts', contactsSchema);
  const support = contacts.data?.items.filter((item) => item.category === 'SUPPORT') ?? [];
  return (
    <section aria-labelledby="titre-accueil" className="page">
      <h1 id="titre-accueil">Accueil</h1>
      {user && (
        <p>
          {name ? `Bonjour ${name}.` : 'Bonjour.'} Vous êtes connecté avec le profil «{' '}
          {ROLE_LABELS[user.role]} ».
        </p>
      )}
      <div className="home-grid">
        <section aria-labelledby="titre-actions" className="card">
          <h2 id="titre-actions">Actions rapides</h2>
          <ul className="quick-actions">
            {QUICK_ACTIONS.filter(allowed).map((item) => (
              <li key={item.to}>
                <Link className="button-primary button-link" to={item.to}>
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <nav aria-labelledby="titre-espaces" className="card">
          <h2 id="titre-espaces">Espaces</h2>
          <ul className="space-links">
            {SPACES.filter(allowed).map((item) => (
              <li key={item.to}>
                <Link to={item.to}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
        <section aria-labelledby="titre-echeances" className="card">
          <h2 id="titre-echeances">Échéances des 15 prochains jours</h2>
          {calendar.data?.items.length === 0 && <p className="muted">Aucune échéance.</p>}
          {calendar.data && <CalendarList items={calendar.data.items.slice(0, 8)} />}
          <Link to="/calendrier">Tout le calendrier</Link>
        </section>
        <section aria-labelledby="titre-recents" className="card">
          <h2 id="titre-recents">Consultés récemment</h2>
          {recent.data?.items.length === 0 && <p className="muted">Rien pour l’instant.</p>}
          <ul className="list">
            {recent.data?.items.map((item) => (
              <li key={`${item.type}:${item.resourceId}`}>
                <Link to={item.link}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="titre-support" className="card">
          <h2 id="titre-support">Support</h2>
          {support.length === 0 ? (
            <p className="muted">
              Voir les <Link to="/contacts-utiles">contacts utiles</Link>.
            </p>
          ) : (
            <ul className="list">
              {support.map((item) => (
                <li key={item.id}>
                  <strong>{item.name}</strong>
                  {item.phone && (
                    <>
                      {' '}
                      · <a href={`tel:${item.phone.replace(/\s/g, '')}`}>{item.phone}</a>
                    </>
                  )}
                  {item.email && (
                    <>
                      {' '}
                      · <a href={`mailto:${item.email}`}>{item.email}</a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}
