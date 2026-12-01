import { useEffect } from 'react';
import { api } from '../../api/client';

export interface RecentInput {
  type: string;
  resourceId: string;
  label: string;
  link: string;
}

/**
 * Enregistre côté serveur l'élément consulté (accueil : « consultés récemment »). Appel best
 * effort, une fois par élément affiché ; rien n'est gardé dans le navigateur.
 */
export function useRecordRecent(item: RecentInput | undefined | null | false): void {
  const type = item ? item.type : null;
  const resourceId = item ? item.resourceId : null;
  const label = item ? item.label : null;
  const link = item ? item.link : null;
  useEffect(() => {
    if (type === null || resourceId === null || label === null || link === null) return;
    void api('/me/recent', { method: 'POST', body: { type, resourceId, label, link } }).catch(
      () => {
        // l'historique est une commodité : un échec n'empêche pas la consultation
      },
    );
  }, [type, resourceId, label, link]);
}
