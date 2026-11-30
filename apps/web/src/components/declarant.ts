import type { Declarant } from '@portail/shared';

export const EMPTY_DECLARANT: Declarant = { firstName: '', lastName: '', jobTitle: '' };

/** Déclarant en paramètres d'URL, pour un dépôt de fichier (le corps est le fichier). */
export function declarantQuery(declarant: Declarant): string {
  return new URLSearchParams({
    declarantFirstName: declarant.firstName,
    declarantLastName: declarant.lastName,
    declarantJobTitle: declarant.jobTitle,
  }).toString();
}
