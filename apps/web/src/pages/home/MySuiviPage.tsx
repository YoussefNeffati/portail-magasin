import type { Permission } from '@portail/shared';
import { Link } from 'react-router';
import { useAuth } from '../../auth/auth-context';
import { SpaceIcon } from '../../layout/SpaceIcon';
import type { SpaceKey } from '../../layout/spaces';

interface Entry {
  to: string;
  label: string;
  space: SpaceKey;
  permissions: Permission[];
}

const ENTRIES: readonly Entry[] = [
  {
    to: '/interventions?service=TECHNICAL',
    label: 'Interventions techniques',
    space: 'technique',
    permissions: ['di.view', 'di.own', 'track'],
  },
  {
    to: '/interventions?service=IT',
    label: 'Interventions informatiques',
    space: 'informatique',
    permissions: ['di.view', 'di.own', 'track'],
  },
  {
    to: '/finance/ecarts',
    label: 'Écarts de caisse',
    space: 'finance',
    permissions: ['finance.discrepancy.view'],
  },
  {
    to: '/finance/audits',
    label: 'Audits financiers',
    space: 'finance',
    permissions: ['finance.audit.view'],
  },
  {
    to: '/rh/sanctions',
    label: 'Demandes de sanction',
    space: 'rh',
    permissions: ['hr.sanction.view', 'hr.sanction.process'],
  },
  {
    to: '/rh/sanctions/statuts',
    label: 'Mes demandes de sanction',
    space: 'rh',
    permissions: ['hr.sanction.create'],
  },
  {
    to: '/juridique/mes-declarations',
    label: 'Mes déclarations juridiques',
    space: 'juridique',
    permissions: ['legal.declare'],
  },
  {
    to: '/juridique/dossiers',
    label: 'Dossiers juridiques',
    space: 'juridique',
    permissions: ['legal.view', 'legal.edit'],
  },
];

/** « Suivi » (onglet du téléphone) : où en sont mes demandes et déclarations, espace par espace. */
export function MySuiviPage() {
  const { hasPermission } = useAuth();
  const entries = ENTRIES.filter((entry) => hasPermission(...entry.permissions));
  return (
    <section aria-labelledby="titre-suivi" className="page">
      <h1 id="titre-suivi">Suivi</h1>
      <p className="lead">Où en sont vos demandes et vos déclarations.</p>
      {entries.length === 0 ? (
        <p className="muted">Aucun suivi disponible pour votre profil.</p>
      ) : (
        <ul className="hub-list">
          {entries.map((entry) => (
            <li key={entry.to}>
              <Link to={entry.to} className={`hub-link space-${entry.space}`}>
                <span className="hub-icon">
                  <SpaceIcon name={entry.space} />
                </span>
                <span>{entry.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
