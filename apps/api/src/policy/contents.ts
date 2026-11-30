import type { ContentSpace, DocumentType, Space } from '@portail/shared';
import { SPACE_LIMITED_ROLES } from './defaults.js';
import { can, type Principal } from './policy.js';

/**
 * Contenus (prompt 07, E4) : chaque service du siège édite les contenus de son espace ; les
 * contenus communs (« GENERAL ») relèvent des profils non limités à un espace (administrateur).
 */
export function canEditContent(principal: Principal, space: ContentSpace): boolean {
  if (space === 'GENERAL')
    return can(principal, 'content.edit') && !SPACE_LIMITED_ROLES.includes(principal.role);
  return can(principal, 'content.edit', { space });
}

/** Espace propriétaire de chaque type de document (hypothèse E4, à confirmer). */
export const DOCUMENT_SPACE: Readonly<Record<DocumentType, ContentSpace>> = {
  DUERP: 'HR',
  WELCOME_BOOKLET: 'HR',
  CHARTER: 'HR',
  TRAINING_BOOKLET: 'HR',
  TECHNICAL_BOOKLET: 'TECHNICAL',
  IT_BOOKLET: 'IT',
  TEMPLATE: 'GENERAL',
  OTHER: 'GENERAL',
};

export const TRAINING_SPACE: Space = 'HR';
