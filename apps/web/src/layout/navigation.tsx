import { useEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { SpaceIcon } from './SpaceIcon';
import { RAIL_SPACES, spaceForPath, spaceOf, type SpaceKey } from './spaces';
import { activeTab, useVisibleTabs } from './tabs';

/** Barre latérale des espaces (ordinateur) : nommée « Navigation principale ». */
export function Rail() {
  const { pathname, search } = useLocation();
  const visibleTabs = useVisibleTabs();
  const current = spaceForPath(pathname, search);
  const link = (key: SpaceKey) => {
    const first = visibleTabs(key)[0];
    if (!first) return null;
    const space = spaceOf(key);
    const on = current === key;
    return (
      <Link
        key={key}
        to={first.to}
        className={`rail-item space-${key}${on ? ' on' : ''}`}
        aria-current={on ? 'page' : undefined}
      >
        <span className="rail-icon">
          <SpaceIcon name={key} size={21} />
        </span>
        {space.label}
      </Link>
    );
  };
  return (
    <nav aria-label="Navigation principale" className="rail">
      <NavLink to="/" end className={({ isActive }) => `rail-item home${isActive ? ' on' : ''}`}>
        <span className="rail-icon">
          <SpaceIcon name="home" size={21} />
        </span>
        Accueil
      </NavLink>
      {RAIL_SPACES.map(link)}
      <span className="rail-spacer" />
      {link('acces')}
    </nav>
  );
}

/** Onglets de l'espace courant, en haut de chaque page de l'espace. */
export function SpaceTabs() {
  const { pathname, search } = useLocation();
  const visibleTabs = useVisibleTabs();
  const bar = useRef<HTMLElement>(null);
  // Sur téléphone, les onglets défilent : l'onglet actif est ramené dans la zone visible.
  useEffect(() => {
    const current = bar.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (bar.current && current && bar.current.scrollWidth > bar.current.clientWidth)
      bar.current.scrollLeft = Math.max(
        0,
        current.offsetLeft - (bar.current.clientWidth - current.offsetWidth) / 2,
      );
  }, [pathname, search]);
  const key = spaceForPath(pathname, search);
  if (!key) return null;
  const tabs = visibleTabs(key);
  if (tabs.length === 0) return null;
  const space = spaceOf(key);
  const on = activeTab(tabs, pathname);
  return (
    <nav
      ref={bar}
      aria-label={space.name === 'Documents et ressources' ? 'Ressources' : space.name}
      className={`space-tabs space-${key}`}
    >
      <span className="space-tabs-head">
        <SpaceIcon name={key} size={17} />
        {space.name}
      </span>
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          className={`space-tab${tab === on ? ' on' : ''}${tab.alert ? ' alert' : ''}`}
          aria-current={tab === on ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** Barre d'onglets du téléphone : accueil, suivi, contacts, documents. */
export function MobileTabbar() {
  const items: { to: string; label: string; icon: 'home' | 'suivi' | 'contacts' | 'ressources' }[] =
    [
      { to: '/', label: 'Accueil', icon: 'home' },
      { to: '/mes-suivis', label: 'Suivi', icon: 'suivi' },
      { to: '/contacts-utiles', label: 'Contacts', icon: 'contacts' },
      { to: '/contenus', label: 'Documents', icon: 'ressources' },
    ];
  return (
    <nav aria-label="Navigation rapide" className="tabbar">
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.to === '/'}>
          <SpaceIcon name={item.icon} size={22} />
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}
