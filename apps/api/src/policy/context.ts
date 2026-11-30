import type { Permission, Role, UserKind } from '@portail/shared';
import { PERMISSION_KEYS } from '@portail/shared';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { Principal } from './policy.js';

const KNOWN_PERMISSIONS = new Set<string>(PERMISSION_KEYS);

/** Rôles dont le périmètre magasin est « tous les magasins des entités accordées ». */
const ALL_STORES_ROLES: readonly Role[] = [
  'ADMIN',
  'DIRECTION',
  'HQ_HR',
  'HQ_LEGAL',
  'HQ_TECH',
  'HQ_IT',
  'HQ_FINANCE',
  'HQ_CONSULT',
];

export interface PrincipalSource {
  id: string;
  kind: UserKind;
  role: Role;
  login: string;
}

/** Charge droits et rattachements d'un utilisateur. Une clé inconnue en base est ignorée. */
export async function loadPrincipal(
  prisma: PrismaClient,
  user: PrincipalSource,
): Promise<Principal> {
  const [roleGrants, userGrants, entities, stores, spaces] = await Promise.all([
    prisma.permissionGrant.findMany({ where: { role: user.role }, select: { permission: true } }),
    prisma.userPermissionGrant.findMany({
      where: { userId: user.id },
      select: { permission: true },
    }),
    prisma.userEntityAccess.findMany({
      where: { userId: user.id },
      select: { legalEntityId: true },
    }),
    user.role === 'MRDR' ? organizationStores(prisma, user.id) : directStores(prisma, user.id),
    prisma.userSpaceAccess.findMany({ where: { userId: user.id }, select: { space: true } }),
  ]);

  const permissions = new Set<Permission>();
  for (const { permission } of [...roleGrants, ...userGrants]) {
    if (KNOWN_PERMISSIONS.has(permission)) permissions.add(permission as Permission);
  }
  const legalEntityIds = entities.map((entity) => entity.legalEntityId);

  return {
    userId: user.id,
    kind: user.kind,
    role: user.role,
    login: user.login,
    permissions,
    legalEntityIds,
    // Un rattachement magasin hors des entités accordées est ignoré (cloisonnement d'abord).
    storeIds: ALL_STORES_ROLES.includes(user.role)
      ? 'ALL'
      : stores
          .filter((store) => legalEntityIds.includes(store.legalEntityId))
          .map((store) => store.id),
    spaces: spaces.map((space) => space.space),
  };
}

interface ScopedStore {
  id: string;
  legalEntityId: string;
}

/** Compte magasin : son magasin, par rattachement direct (UserStoreAccess). */
async function directStores(prisma: PrismaClient, userId: string): Promise<ScopedStore[]> {
  const rows = await prisma.userStoreAccess.findMany({
    where: { userId },
    select: { store: { select: { id: true, legalEntityId: true } } },
  });
  return rows.map((row) => row.store);
}

/**
 * Compte MRDR : périmètre calculé depuis l'organigramme (docs/03 règle 3, question A6). Un MR voit
 * les magasins qui lui sont rattachés ; un DR, les magasins de ses MR. Une fiche inactive, ou un
 * compte sans fiche, ne donne accès à aucun magasin.
 */
async function organizationStores(prisma: PrismaClient, userId: string): Promise<ScopedStore[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { person: { select: { id: true, role: true, isActive: true } } },
  });
  const person = user?.person;
  if (!person?.isActive) return [];
  if (person.role === 'REGIONAL_MANAGER') {
    return prisma.store.findMany({
      where: { regionalManagerId: person.id },
      select: { id: true, legalEntityId: true },
    });
  }
  if (person.role === 'REGIONAL_DIRECTOR') {
    return prisma.store.findMany({
      where: { regionalManager: { managerId: person.id, isActive: true } },
      select: { id: true, legalEntityId: true },
    });
  }
  return [];
}
