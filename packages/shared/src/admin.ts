import { z } from 'zod';
import { permissionSchema } from './permissions.js';
import { roleSchema, spaceSchema, userKindSchema } from './roles.js';

const name = z.string().trim().min(1, 'Champ obligatoire.').max(80);
const ids = z.array(z.uuid()).max(500);

export const legalEntitySchema = z.object({ id: z.uuid(), code: z.string(), name: z.string() });
export type LegalEntityDto = z.infer<typeof legalEntitySchema>;

export const storeSummarySchema = z.object({
  id: z.uuid(),
  gescode: z.string(),
  name: z.string(),
  banner: z.enum(['FRANPRIX', 'MONOP']),
  legalEntityId: z.uuid(),
  isActive: z.boolean(),
});
export type StoreSummary = z.infer<typeof storeSummarySchema>;

export const createUserRequestSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('PERSON'),
    email: z.email('Adresse e-mail invalide.').max(254),
    firstName: name,
    lastName: name,
    role: roleSchema.exclude(['STORE']),
    legalEntityIds: ids.min(1, 'Choisissez au moins une entité.'),
    /** Fiche de l'organigramme d'un MR / DR : son périmètre en est calculé (obligatoire pour MRDR). */
    personId: z.uuid().optional(),
    /** Espaces d'un profil siège ; par défaut ceux du rôle (docs/03). */
    spaces: z.array(spaceSchema).max(5).optional(),
  }),
  z.object({
    kind: z.literal('STORE_ACCOUNT'),
    storeId: z.uuid(),
  }),
]);
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const updateUserRequestSchema = z.object({
  firstName: name.optional(),
  lastName: name.optional(),
  role: roleSchema.exclude(['STORE']).optional(),
  legalEntityIds: ids.min(1, 'Choisissez au moins une entité.').optional(),
  personId: z.uuid().nullable().optional(),
  spaces: z.array(spaceSchema).max(5).optional(),
  /** Droits accordés personnellement (ex. users.manage.limited pour le compte DRH). */
  personalPermissions: z.array(permissionSchema).max(50).optional(),
});
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;

export const adminUserSchema = z.object({
  id: z.uuid(),
  kind: userKindSchema,
  role: roleSchema,
  login: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  isActive: z.boolean(),
  activated: z.boolean(),
  mfaEnabled: z.boolean(),
  failedAttempts: z.number().int(),
  lastLoginAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  deactivatedAt: z.iso.datetime().nullable(),
  /** Dernier mot de passe choisi (activation, réinitialisation ou changement). */
  passwordChangedAt: z.iso.datetime().nullable(),
  /** Compte magasin dont le magasin n'a pas d'e-mail : ni activation ni réinitialisation possibles. */
  storeEmailMissing: z.boolean(),
  /** Aucune connexion depuis 90 jours (ou jamais depuis la création il y a plus de 90 jours). */
  inactiveAlert: z.boolean(),
  legalEntityIds: z.array(z.uuid()),
  /** Magasin d'un compte magasin. Le périmètre d'un MR / DR vient de sa fiche (personId). */
  storeIds: z.array(z.uuid()),
  personId: z.uuid().nullable(),
  spaces: z.array(spaceSchema),
  personalPermissions: z.array(permissionSchema),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const userListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: roleSchema.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active'),
  inactiveOnly: z.stringbool().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type UserListQuery = z.input<typeof userListQuerySchema>;

export const userListResponseSchema = z.object({
  items: z.array(adminUserSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

/** Tout nouveau compte (personne ou magasin) reçoit un lien d'activation : aucun secret renvoyé. */
export const createUserResponseSchema = z.object({ user: adminUserSchema });

export const permissionMatrixSchema = z.object({
  grants: z.array(z.object({ role: roleSchema, permission: permissionSchema })),
  locked: z.array(z.object({ role: roleSchema, permission: permissionSchema })),
});

export const permissionChangeSchema = z.object({
  role: roleSchema,
  permission: permissionSchema,
  granted: z.boolean(),
});

export const auditOutcomeSchema = z.enum(['SUCCESS', 'DENIED', 'FAILURE']);

export const auditQuerySchema = z.object({
  actor: z.string().trim().max(254).optional(),
  action: z.string().trim().max(100).optional(),
  outcome: auditOutcomeSchema.optional(),
  resourceType: z.string().trim().max(50).optional(),
  resourceId: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
export type AuditQuery = z.input<typeof auditQuerySchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  occurredAt: z.iso.datetime(),
  actorUserId: z.string().nullable(),
  actorLabel: z.string().nullable(),
  action: z.string(),
  outcome: auditOutcomeSchema,
  resourceType: z.string().nullable(),
  resourceId: z.string().nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
  metadata: z.unknown(),
});
export type AuditEntryDto = z.infer<typeof auditEntrySchema>;

export const auditListResponseSchema = z.object({
  items: z.array(auditEntrySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
