import { APP_NAME } from '@portail/shared';
import { Link, NavLink, Outlet } from 'react-router';
import { ThemeToggle } from '../theme/ThemeToggle';

export function AppLayout() {
  return (
    <>
      <a className="skip-link" href="#contenu">
        Aller au contenu
      </a>
      <header className="app-header">
        <Link to="/" className="brand">
          {APP_NAME}
        </Link>
        <nav aria-label="Navigation principale" className="main-nav">
          <NavLink to="/" end>
            Accueil
          </NavLink>
          <NavLink to="/connexion">Connexion</NavLink>
        </nav>
        <ThemeToggle />
      </header>
      <main id="contenu" className="app-main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="app-footer">
        <p>Application interne au réseau de magasins.</p>
      </footer>
    </>
  );
}
