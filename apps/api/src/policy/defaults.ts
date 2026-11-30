import { HQ_SERVICE_ROLES, type Permission, type Role, type Space } from '@portail/shared';

const HQ = HQ_SERVICE_ROLES;

/**
 * Droits par défaut de chaque profil, transcrits du tableau de docs/03 (« hq » = siège par service,
 * « consult » = HQ_CONSULT). Chargés en base par la migration de données ; l'administrateur les
 * modifie ensuite dans PermissionGrant. Un test vérifie que la base migrée correspond à ce tableau.
 */
const MATRIX: Readonly<Record<Permission, readonly Role[]>> = {
  'di.create': ['STORE', ...HQ, 'MRDR', 'DIRECTION', 'ADMIN'],
  'di.own': ['STORE'],
  'di.view': [...HQ, 'HQ_CONSULT', 'ADMIN'],
  'di.qualify': [...HQ, 'ADMIN'],
  'di.edit': [...HQ, 'ADMIN'],
  'di.reassign': [...HQ, 'ADMIN'],
  'pay.1': [...HQ, 'ADMIN'],
  'pay.2': ['ADMIN'],
  track: ['MRDR', 'DIRECTION', ...HQ, 'HQ_CONSULT', 'ADMIN'],
  'di.comment': ['STORE', ...HQ, 'MRDR', 'DIRECTION', 'ADMIN'],
  stats: [...HQ, 'HQ_CONSULT', 'MRDR', 'DIRECTION', 'ADMIN'],
  'inv.view': [...HQ, 'HQ_CONSULT', 'MRDR', 'DIRECTION', 'ADMIN'],
  'inv.edit': [...HQ, 'ADMIN'],
  'presta.edit': [...HQ, 'ADMIN'],
  'org.edit': ['DIRECTION', 'ADMIN'],
  admin: ['ADMIN'],
  'users.manage': ['ADMIN'],
  // Accordé personnellement au compte DRH (UserPermissionGrant), jamais à un profil entier.
  'users.manage.limited': [],
};

export function defaultPermissionGrants(): { role: Role; permission: Permission }[] {
  return Object.entries(MATRIX).flatMap(([permission, roles]) =>
    roles.map((role) => ({ role, permission: permission as Permission })),
  );
}

/** Droits que l'administrateur ne peut pas retirer à un profil (docs/03). */
export const LOCKED_GRANTS: readonly { role: Role; permission: Permission }[] = [
  { role: 'ADMIN', permission: 'admin' },
  { role: 'ADMIN', permission: 'users.manage' },
];

/** Espaces visibles par défaut pour un profil siège (docs/03), modifiables par l'administrateur. */
export const DEFAULT_SPACES: Readonly<Partial<Record<Role, readonly Space[]>>> = {
  HQ_HR: ['HR'],
  HQ_LEGAL: ['LEGAL', 'TECHNICAL'],
  HQ_TECH: ['TECHNICAL'],
  HQ_IT: ['IT'],
  HQ_FINANCE: ['FINANCE'],
  HQ_CONSULT: ['TECHNICAL', 'IT'],
};

/** Profils limités à leurs espaces (les autres ne sont pas filtrés par espace). */
export const SPACE_LIMITED_ROLES: readonly Role[] = [...HQ, 'HQ_CONSULT'];

/**
 * Profils transverses : accès aux deux entités et double authentification obligatoire
 * (docs/03, règle 10 ; question B5). HQ_CONSULT n'en fait pas partie tant que B5 n'est pas tranchée.
 */
export const TRANSVERSE_ROLES: readonly Role[] = ['ADMIN', 'DIRECTION', ...HQ];

/** Profils limités à une seule entité (docs/03, règle 11 ; hypothèse prudente pour HQ_CONSULT). */
export const SINGLE_ENTITY_ROLES: readonly Role[] = ['STORE', 'MRDR', 'HQ_CONSULT'];

/** Rôles qu'un détenteur de users.manage.limited (compte DRH) ne peut ni créer ni modifier. */
export const PROTECTED_ROLES: readonly Role[] = ['ADMIN', 'DIRECTION'];
