import {
  SERVICE_SPACE,
  INTERVENTION_SERVICES,
  type InterventionService,
  type Permission,
} from '@portail/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { SPACE_LIMITED_ROLES } from './defaults.js';
import { can, storeScope, type Principal } from './policy.js';

/**
 * Ce qu'un utilisateur voit d'une demande d'intervention (docs/03) :
 * - « full » : dossier complet (siège et administrateur, di.view), limité aux espaces du profil ;
 * - « store » : demandes de son magasin et événements « visibles par le magasin » (di.own) ;
 * - « track » : le stade uniquement (MR/DR, direction, consultation…).
 */
export type InterventionView = 'full' | 'store' | 'track';

export function interventionView(principal: Principal): InterventionView | null {
  if (can(principal, 'di.view')) return 'full';
  if (principal.kind === 'STORE_ACCOUNT' && can(principal, 'di.own')) return 'store';
  if (can(principal, 'track')) return 'track';
  return null;
}

/** Services d'un profil limité à ses espaces (Technique → TECHNICAL, Juridique → copropriété…). */
export function allowedServices(principal: Principal): InterventionService[] {
  if (!SPACE_LIMITED_ROLES.includes(principal.role)) return [...INTERVENTION_SERVICES];
  return INTERVENTION_SERVICES.filter((service) =>
    principal.spaces.includes(SERVICE_SPACE[service]),
  );
}

/**
 * Filtre Prisma des demandes visibles, appliqué dans toutes les requêtes (listes, détails,
 * statistiques, exports, notifications) : périmètre magasin + entité, et services de ses espaces.
 */
export function interventionScope(principal: Principal): Prisma.InterventionRequestWhereInput {
  return {
    deletedAt: null,
    store: storeScope(principal),
    service: { in: allowedServices(principal) },
  };
}

/** Une action du siège sur un dossier : la permission, sur ce magasin, dans l'espace du service. */
export function canActOn(
  principal: Principal,
  permission: Permission,
  request: { service: InterventionService; storeId: string; store: { legalEntityId: string } },
): boolean {
  return can(principal, permission, {
    storeId: request.storeId,
    legalEntityId: request.store.legalEntityId,
    space: SERVICE_SPACE[request.service],
  });
}
