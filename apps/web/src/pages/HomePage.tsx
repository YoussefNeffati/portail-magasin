import { contactSchema, recentItemSchema, ROLE_LABELS, type Permission } from '@portail/shared';
import { Link } from 'react-router';
import { useVisibleTabs } from '../layout/tabs';
import { SpaceIcon } from '../layout/SpaceIcon';
import { RAIL_SPACES, spaceOf, type SpaceKey } from '../layout/spaces';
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
  detail: string;
  space: SpaceKey;
  permissions: Permission[];
  alert?: boolean;
}

/** Actions rapides : affichées selon les droits (le serveur décide de toute façon). */
const QUICK_ACTIONS: readonly Shortcut[] = [
  {
    to: '/interventions/panne-bloquante?service=TECHNICAL',
    label: 'Panne bloquante',
    detail: 'Sécurité, magasin fermé, perte de froid : alerte immédiate',
    space: 'technique',
    permissions: ['di.create'],
    alert: true,
  },
  {
    to: '/interventions/nouvelle?service=TECHNICAL',
    label: 'Demande d’intervention technique',
    detail: 'Panne, travaux, maintenance',
    space: 'technique',
    permissions: ['di.create'],
  },
  {
    to: '/interventions/nouvelle?service=IT',
    label: 'Demande d’intervention informatique',
    detail: 'Caisse, poste, réseau',
    space: 'informatique',
    permissions: ['di.create'],
  },
  {
    to: '/finance/ecarts/nouveau',
    label: 'Déclarer un écart de caisse',
    detail: 'Flux financier',
    space: 'finance',
    permissions: ['finance.discrepancy.create'],
  },
  {
    to: '/juridique/declarer',
    label: 'Déclarer un contrôle ou un sinistre',
    detail: 'DDPP, sinistre, TIAC',
    space: 'juridique',
    permissions: ['legal.declare'],
  },
  {
    to: '/rh/sanctions/nouvelle',
    label: 'Demander une sanction',
    detail: 'Transmise à votre chargé(e) RH',
    space: 'rh',
    permissions: ['hr.sanction.create'],
  },
  {
    to: '/formations',
    label: 'Demander une formation',
    detail: 'Formation et recrutement',
    space: 'rh',
    permissions: ['hr.requests.create'],
  },
];

function addDays(day: string, days: number): string {
  return new Date(new Date(`${day}T00:00:00Z`).getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export function HomePage() {
  const { session, hasPermission } = useAuth();
  const visibleTabs = useVisibleTabs();
  const user = session?.user;
  const name = user?.kind === 'PERSON' ? user.firstName : null;
  const allowed = (item: Shortcut) => hasPermission(...item.permissions);
  const start = today();
  const calendar = useApi(`/calendar?from=${start}&to=${addDays(start, 14)}`, calendarSchema);
  const recent = useApi('/me/recent', recentSchema);
  const contacts = useApi('/contacts', contactsSchema);
  const support = contacts.data?.items.filter((item) => item.category === 'SUPPORT') ?? [];
  const spaces = RAIL_SPACES.map((key) => ({
    space: spaceOf(key),
    first: visibleTabs(key)[0],
  })).filter((item) => item.first);
  return (
    <section aria-labelledby="titre-accueil" className="page home">
      <header className="home-hello">
        <h1 id="titre-accueil">
          {name
            ? `Bonjour ${name}, que souhaitez-vous faire ?`
            : 'Bonjour, que souhaitez-vous faire ?'}
        </h1>
        {user && <p className="muted">Profil « {ROLE_LABELS[user.role]} »</p>}
      </header>
      <section aria-labelledby="titre-actions">
        <h2 id="titre-actions" className="home-heading">
          Actions rapides
        </h2>
        <ul className="quick-tiles">
          {QUICK_ACTIONS.filter(allowed).map((item) => (
            <li key={item.to}>
              <Link
                className={`quick-tile space-${item.space}${item.alert ? ' alert' : ''}`}
                to={item.to}
              >
                <span className="tile-icon">
                  <SpaceIcon name={item.space} size={22} />
                </span>
                <span>
                  <b>{item.label}</b>
                  <small>{item.detail}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <div className="home-cols">
        <div className="home-main">
          <nav aria-labelledby="titre-espaces">
            <h2 id="titre-espaces" className="home-heading">
              Mes espaces
            </h2>
            <ul className="space-tiles">
              {spaces.map(({ space, first }) => (
                <li key={space.key}>
                  <Link to={first?.to ?? '/'} className={`space-tile space-${space.key}`}>
                    <span className="tile-icon">
                      <SpaceIcon name={space.key} size={22} />
                    </span>
                    <span>
                      <b>{space.name}</b>
                      <small>{space.description}</small>
                    </span>
                  </Link>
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
        </div>
        <aside className="home-side">
          <section aria-labelledby="titre-recents" className="card">
            <h2 id="titre-recents">Consultés récemment</h2>
            {recent.data?.items.length === 0 && (
              <p className="muted">Les pages que vous ouvrez apparaîtront ici.</p>
            )}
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
        </aside>
      </div>
    </section>
  );
}
