import { CONTENT_SPACES, type ContentSpace, type DocumentType, type Space } from '@portail/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { SPACE_LIMITED_ROLES } from './defaults.js';
import { can, storeScope, type Principal } from './policy.js';

/**
 * Contenus (prompt 07, E4) : chaque service du siège édite les contenus de son espace ; les
 * contenus communs (« GENERAL ») relèvent des profils non limités à un espace (administrateur).
 */
export function canEditContent(principal: Principal, space: ContentSpace): boolean {
  if (space === 'GENERAL')
    return can(principal, 'content.edit') && !SPACE_LIMITED_ROLES.includes(principal.role);
  return can(principal, 'content.edit', { space });
}

/**
 * Pages lisibles : une page sans texte (brouillon de l'arborescence, à rédiger) n'est montrée
 * qu'aux personnes qui peuvent l'éditer ; les autres pages restent visibles par tous.
 */
export function readableContentFilter(principal: Principal): Prisma.ContentPageWhereInput {
  const editable = CONTENT_SPACES.filter((space) => canEditContent(principal, space));
  return { OR: [{ body: { not: '' } }, { space: { in: editable } }] };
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

/** Demandes de formation et de recrutement : demandeurs (magasin, MR/DR) et RH, au périmètre. */
export function staffRequestScope(principal: Principal): Prisma.StaffRequestWhereInput {
  if (
    !can(principal, 'hr.requests.create') &&
    !can(principal, 'hr.requests.process', { space: TRAINING_SPACE })
  )
    return { id: { in: [] } };
  return { store: storeScope(principal) };
}
