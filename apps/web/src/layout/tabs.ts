import type { Permission } from '@portail/shared';
import { useAuth } from '../auth/auth-context';
import { spaceOf, type SpaceKey, type SpaceTab } from './spaces';

/** Onglets d'un espace visibles pour la session (le serveur reste seul juge des droits). */
export function useVisibleTabs(): (key: SpaceKey) => SpaceTab[] {
  const { hasPermission, session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  return (key) => {
    const tabs = spaceOf(key).tabs.filter(
      (tab) =>
        (tab.permissions.length === 0 || hasPermission(...(tab.permissions as Permission[]))) &&
        (tab.store === undefined || tab.store === isStore),
    );
    return tabs.some((tab) => !tab.secondary) ? tabs : [];
  };
}

/** Chemin sans paramètres d'un onglet. */
const pathOf = (to: string) => to.split('?')[0] ?? to;

/** Onglet actif : correspondance exacte, sinon le préfixe le plus long. */
export function activeTab(tabs: readonly SpaceTab[], pathname: string): SpaceTab | undefined {
  let best: SpaceTab | undefined;
  for (const tab of tabs) {
    const path = pathOf(tab.to);
    const match = pathname === path || (!tab.end && pathname.startsWith(`${path}/`));
    if (match && (!best || path.length > pathOf(best.to).length)) best = tab;
  }
  return best;
}
