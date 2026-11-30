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
    prisma.userStoreAccess.findMany({
      where: { userId: user.id },
      select: { storeId: true, store: { select: { legalEntityId: true } } },
    }),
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
          .filter((store) => legalEntityIds.includes(store.store.legalEntityId))
          .map((store) => store.storeId),
    spaces: spaces.map((space) => space.space),
  };
}
