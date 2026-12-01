import { signedLinkSchema } from '@portail/shared';
import { api } from '../../api/client';

/** Navigation du navigateur (remplaçable dans les tests). */
export const browser = {
  assign(url: string): void {
    window.location.assign(url);
  },
};

/**
 * Ouverture d'un document : le serveur fournit un lien temporaire signé, lié à l'utilisateur ;
 * aucune adresse permanente n'est exposée.
 */
export async function openDocument(id: string): Promise<void> {
  const link = await api(`/documents/${id}/link`, { schema: signedLinkSchema });
  browser.assign(link.url);
}
