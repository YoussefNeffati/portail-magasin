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
  // Flux financier (phase 4) : le magasin déclare et lit son fonds et ses audits ; le suivi est
  // réservé aux MR/DR, au siège finance, à la direction et à l'administrateur (docs/04).
  'finance.discrepancy.create': ['STORE', 'MRDR', 'HQ_FINANCE', 'ADMIN'],
  'finance.discrepancy.view': ['MRDR', 'HQ_FINANCE', 'DIRECTION', 'ADMIN'],
  'finance.safefund.view': ['STORE', 'MRDR', 'HQ_FINANCE', 'DIRECTION', 'ADMIN'],
  'finance.safefund.edit': ['HQ_FINANCE', 'ADMIN'],
  'finance.audit.view': ['STORE', 'MRDR', 'HQ_FINANCE', 'DIRECTION', 'ADMIN'],
  'finance.audit.create': ['MRDR', 'HQ_FINANCE', 'ADMIN'],
  'finance.audit.model.edit': ['HQ_FINANCE', 'ADMIN'],
  // RH (phase 5, docs/03 et prompt 05) : le magasin dépose et voit le statut ; le détail est
  // réservé au MR/DR et à la RH (A8) ; le traitement à la RH ; les statistiques à la RH, à la
  // direction et à l'administrateur.
  'hr.sanction.create': ['STORE', 'MRDR'],
  'hr.sanction.view': ['MRDR', 'HQ_HR', 'ADMIN'],
  'hr.sanction.process': ['HQ_HR', 'ADMIN'],
  'hr.sanction.stats': ['HQ_HR', 'DIRECTION', 'ADMIN'],
  'hr.inspection.declare': ['STORE', 'MRDR'],
  'hr.inspection.view': ['MRDR', 'HQ_HR', 'ADMIN'],
  'hr.inspection.process': ['HQ_HR', 'ADMIN'],
  // Juridique (phase 6, docs/04) : modification par le siège juridique, la direction et
  // l'administrateur ; lecture des MR/DR dans leur périmètre ; le magasin déclare et suit ses
  // propres déclarations (E3) ; analyses réservées au siège juridique (hors consultation).
  'legal.declare': ['STORE', 'MRDR'],
  'legal.view': ['MRDR', 'HQ_LEGAL', 'DIRECTION', 'ADMIN'],
  'legal.edit': ['HQ_LEGAL', 'DIRECTION', 'ADMIN'],
  'legal.analytics': ['HQ_LEGAL', 'DIRECTION', 'ADMIN'],
  // Contenus (phase 7, E4) : chaque service du siège édite les contenus de son espace ; les
  // contenus communs relèvent de l'administrateur.
  'content.edit': [...HQ, 'ADMIN'],
  // L'annuaire des contacts est commun à tous les espaces : réservé à l'administrateur.
  'contacts.edit': ['ADMIN'],
  'hr.requests.create': ['STORE', 'MRDR'],
  'hr.requests.process': ['HQ_HR', 'ADMIN'],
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
 * Profils limités à une seule entité (docs/03, règle 11). Le siège en consultation peut voir les
 * deux entités (B7, tranchée en décembre 2026).
 * Les autres profils (administrateur, direction, siège par service) peuvent accéder aux deux
 * entités ; dès qu'un compte en a plus d'une, la double authentification est obligatoire.
 */
export const SINGLE_ENTITY_ROLES: readonly Role[] = ['STORE', 'MRDR'];

/** Rôles qu'un détenteur de users.manage.limited (compte DRH) ne peut ni créer ni modifier. */
export const PROTECTED_ROLES: readonly Role[] = ['ADMIN', 'DIRECTION'];
