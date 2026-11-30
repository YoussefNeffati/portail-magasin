import type { Permission, Role, Space, UserKind } from '@portail/shared';
import { SPACE_LIMITED_ROLES } from './defaults.js';

/**
 * Utilisateur authentifié tel que la politique le voit. Construit une fois par requête
 * (context.ts) à partir du rôle, de PermissionGrant, des droits personnels et des rattachements.
 */
export interface Principal {
  userId: string;
  kind: UserKind;
  role: Role;
  login: string;
  permissions: ReadonlySet<Permission>;
  /** Entités juridiques accordées (UserEntityAccess). */
  legalEntityIds: readonly string[];
  /** Magasins rattachés, ou « ALL » : tous les magasins des entités accordées. */
  storeIds: readonly string[] | 'ALL';
  spaces: readonly Space[];
}

/** Ressource visée par une action : chaque champ renseigné est vérifié. */
export interface ResourceRef {
  legalEntityId?: string;
  storeId?: string;
  space?: Space;
}

/**
 * Seul point de décision des droits (CLAUDE.md). Refus par défaut : sans la permission, ou hors
 * de l'entité, du magasin ou de l'espace de la ressource, la réponse est non.
 */
export function can(principal: Principal, permission: Permission, resource?: ResourceRef): boolean {
  if (!principal.permissions.has(permission)) return false;
  if (!resource) return true;
  if (
    resource.legalEntityId !== undefined &&
    !principal.legalEntityIds.includes(resource.legalEntityId)
  ) {
    return false;
  }
  if (
    resource.storeId !== undefined &&
    principal.storeIds !== 'ALL' &&
    !principal.storeIds.includes(resource.storeId)
  ) {
    return false;
  }
  if (
    resource.space !== undefined &&
    SPACE_LIMITED_ROLES.includes(principal.role) &&
    !principal.spaces.includes(resource.space)
  ) {
    return false;
  }
  return true;
}

export function canAny(principal: Principal, permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => can(principal, permission));
}

/**
 * Filtre Prisma des magasins visibles : entité ET magasin, appliqué dans la requête (jamais
 * après coup). À utiliser pour toute liste, statistique, recherche, export ou sélecteur.
 */
export function storeScope(principal: Principal): {
  legalEntityId: { in: string[] };
  id?: { in: string[] };
} {
  return {
    legalEntityId: { in: [...principal.legalEntityIds] },
    ...(principal.storeIds === 'ALL' ? {} : { id: { in: [...principal.storeIds] } }),
  };
}

/** Filtre Prisma pour un dossier rattaché à un magasin (relation `store`). */
export function storeRelationScope(principal: Principal): { store: ReturnType<typeof storeScope> } {
  return { store: storeScope(principal) };
}

/** Filtre Prisma pour une donnée rattachée directement à une entité (`legalEntityId`). */
export function entityScope(principal: Principal): { legalEntityId: { in: string[] } } {
  return { legalEntityId: { in: [...principal.legalEntityIds] } };
}
