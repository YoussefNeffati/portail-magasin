import { APP_NAME, storeDetailSchema } from '@portail/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { useApi } from '../api/useApi';
import { useAuth } from '../auth/auth-context';
import { GlobalSearch } from '../pages/pilotage/Search';
import { ThemeToggle } from '../theme/ThemeToggle';
import { MobileTabbar, Rail, SpaceTabs } from './navigation';
import { NotificationBell } from './NotificationBell';
import { SpaceIcon } from './SpaceIcon';
import { rememberService } from './spaces';

const storesSchema = z.object({ items: z.array(storeDetailSchema) });

/** Magasin du compte magasin, rappelé en haut de chaque page (menu : adresse, Mon accès). */
function StoreChip() {
  const { data } = useApi('/stores?status=active&limit=1', storesSchema);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !box.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('click', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const store = data?.items[0];
  if (!store) return null;
  const address = [store.addressLine, [store.postalCode, store.city].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="store-chip" ref={box}>
      <button
        type="button"
        className="store-chip-button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          setOpen(!open);
        }}
      >
        <SpaceIcon name="store" size={18} />
        <span className="store-chip-name">
          {store.name} · {store.gescode}
        </span>
        <SpaceIcon name="chevron" size={16} />
      </button>
      {open && (
        <div className="store-chip-menu">
          <p>
            <b>{store.name}</b>
            {address && <br />}
            {address}
            <br />
            Gescode {store.gescode}
          </p>
          <Link to="/profil" className="button-secondary button-link">
            Mon accès
          </Link>
        </div>
      )}
    </div>
  );
}

export function AppLayout() {
  const { session, environment, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const active = session?.stage === 'ACTIVE';
  const isStore = session?.user.kind === 'STORE_ACCOUNT';

  // Technique ou Informatique : retenu pour les pages d'intervention sans paramètre (détail).
  useEffect(() => {
    const service = new URLSearchParams(search).get('service');
    if (pathname.startsWith('/interventions') && (service === 'IT' || service === 'TECHNICAL'))
      rememberService(service);
  }, [pathname, search]);

  return (
    <div className={active ? 'shell with-rail' : 'shell'}>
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
      {active && <Rail />}
      <header className="app-header">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            PM
          </span>
          <span className="brand-name">{APP_NAME}</span>
        </Link>
        {active && isStore && <StoreChip />}
        <span className="confidential">Confidentiel · usage interne</span>
        {active && <GlobalSearch />}
        {active && <NotificationBell />}
        {!session && (
          <nav aria-label="Navigation principale" className="main-nav">
            <NavLink to="/connexion">Connexion</NavLink>
          </nav>
        )}
        {session && (
          <button
            type="button"
            className="button-ghost icon-button"
            aria-label="Se déconnecter"
            title="Se déconnecter"
            onClick={() => {
              void logout().then(() => navigate('/connexion', { replace: true }));
            }}
          >
            <SpaceIcon name="logout" size={20} />
          </button>
        )}
        <ThemeToggle />
      </header>
      <main id="contenu" className="app-main" tabIndex={-1}>
        {active && <SpaceTabs />}
        <Outlet />
      </main>
      <footer className="app-footer">
        <p>Application interne au réseau de magasins.</p>
        {session?.version && <p>Version {session.version}</p>}
      </footer>
      {active && <MobileTabbar />}
    </div>
  );
}
