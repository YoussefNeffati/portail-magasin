import { APP_NAME } from '@portail/shared';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useAuth } from '../auth/auth-context';
import { ThemeToggle } from '../theme/ThemeToggle';
import { GlobalSearch } from '../pages/pilotage/Search';
import { NotificationBell } from './NotificationBell';

export function AppLayout() {
  const { session, environment, hasPermission, logout } = useAuth();
  const navigate = useNavigate();
  const active = session?.stage === 'ACTIVE';

  return (
    <>
      {(environment === 'dev' || environment === 'recette') && (
        <p className="environment-banner" role="note">
          <strong>DÉMO</strong> – environnement de{' '}
          {environment === 'dev' ? 'développement' : 'recette'} : données fictives uniquement, ne
          saisissez aucune donnée réelle.
        </p>
      )}
      <a className="skip-link" href="#contenu">
        Aller au contenu
      </a>
      <header className="app-header">
        <Link to="/" className="brand">
          {APP_NAME}
        </Link>
        <nav aria-label="Navigation principale" className="main-nav">
          {active ? (
            <>
              <NavLink to="/" end>
                Accueil
              </NavLink>
              {hasPermission('di.view', 'di.own', 'track') && (
                <NavLink to="/interventions">Interventions</NavLink>
              )}
              {hasPermission(
                'finance.discrepancy.view',
                'finance.discrepancy.create',
                'finance.safefund.view',
                'finance.audit.view',
              ) && <NavLink to="/finance">Flux financier</NavLink>}
              {hasPermission(
                'hr.sanction.create',
                'hr.sanction.view',
                'hr.sanction.process',
                'hr.sanction.stats',
                'hr.inspection.declare',
                'hr.inspection.view',
                'hr.inspection.process',
              ) && <NavLink to="/rh">RH</NavLink>}
              {hasPermission('legal.declare', 'legal.view', 'legal.edit', 'legal.analytics') && (
                <NavLink to="/juridique">Juridique</NavLink>
              )}
              <NavLink to="/contenus">Procédures</NavLink>
              <NavLink to="/documentation">Documents</NavLink>
              <NavLink to="/formations">Formations</NavLink>
              <NavLink to="/contacts-utiles">Contacts</NavLink>
              <NavLink to="/calendrier">Calendrier</NavLink>
              <NavLink to="/tableau-de-bord">Tableau de bord</NavLink>
              <NavLink to="/referentiels">Référentiels</NavLink>
              {hasPermission('users.manage', 'users.manage.limited') && (
                <NavLink to="/admin/utilisateurs">Comptes</NavLink>
              )}
              {hasPermission('admin') && <NavLink to="/admin/journal">Journal</NavLink>}
              {hasPermission('admin') && (
                <NavLink to="/admin/parametres/interventions">Paramètres</NavLink>
              )}
              {hasPermission('admin') && (
                <NavLink to="/admin/parametres/finance">Paramètres finance</NavLink>
              )}
              {hasPermission('admin') && <NavLink to="/admin/parametres/rh">Paramètres RH</NavLink>}
              {hasPermission('admin') && <NavLink to="/admin/rh/droits">Droits RH</NavLink>}
              {hasPermission('admin') && (
                <NavLink to="/admin/parametres/notifications">Paramètres notifications</NavLink>
              )}
              <NavLink to="/profil">Mon compte</NavLink>
            </>
          ) : (
            !session && <NavLink to="/connexion">Connexion</NavLink>
          )}
        </nav>
        {active && <GlobalSearch />}
        {active && <NotificationBell />}
        {session && (
          <button
            type="button"
            className="button-ghost"
            onClick={() => {
              void logout().then(() => navigate('/connexion', { replace: true }));
            }}
          >
            Se déconnecter
          </button>
        )}
        <ThemeToggle />
      </header>
      <main id="contenu" className="app-main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="app-footer">
        <p>Application interne au réseau de magasins.</p>
        {session?.version && <p>Version {session.version}</p>}
      </footer>
    </>
  );
}
