import type { Permission } from '@portail/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { can, storeScope, type Principal } from './policy.js';

/**
 * Juridique (docs/03, docs/04) : chaque droit s'exerce dans le périmètre magasin + entité et,
 * pour un profil du siège limité à ses espaces, dans l'espace Juridique (un HQ_TECH n'y a pas
 * accès). Un magasin ne voit que la liste de ses propres déclarations (E3).
 */
export function canLegal(
  principal: Principal,
  permission: Permission,
  store?: { id: string; legalEntityId: string },
): boolean {
  return can(principal, permission, {
    space: 'LEGAL',
    ...(store ? { storeId: store.id, legalEntityId: store.legalEntityId } : {}),
  });
}

const NONE = { id: { in: [] as string[] } };

/** Dossiers consultables en détail (suivi) : jamais par un compte magasin. */
export function legalDetailScope(principal: Principal): Prisma.LegalCaseWhereInput {
  if (principal.kind === 'STORE_ACCOUNT') return NONE;
  if (!canLegal(principal, 'legal.view') && !canLegal(principal, 'legal.edit')) return NONE;
  return { store: storeScope(principal) };
}

/** Déclarations propres à un compte magasin (ou à un déposant MR/DR de son périmètre). */
export function legalOwnScope(principal: Principal): Prisma.LegalCaseWhereInput {
  if (!canLegal(principal, 'legal.declare')) return NONE;
  return { store: storeScope(principal) };
}

/** La franchise n'est visible que par le siège juridique, la direction et l'administrateur. */
export function canSeeDeductible(principal: Principal): boolean {
  return principal.kind !== 'STORE_ACCOUNT' && canLegal(principal, 'legal.edit');
}
