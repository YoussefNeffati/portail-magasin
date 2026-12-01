import { z } from 'zod';
import { permissionSchema } from './permissions.js';
import { roleSchema, spaceSchema, userKindSchema } from './roles.js';

/** Identifiant : e-mail professionnel (personne) ou Gescode (compte magasin). */
export const loginRequestSchema = z.object({
  identifier: z.string().trim().min(1, 'Identifiant obligatoire.').max(254),
  secret: z.string().min(1, 'Mot de passe obligatoire.').max(256),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const sessionStageSchema = z.enum(['MFA_REQUIRED', 'MFA_ENROLLMENT_REQUIRED', 'ACTIVE']);
export type SessionStage = z.infer<typeof sessionStageSchema>;

export const loginResponseSchema = z.object({ stage: sessionStageSchema });

export const mfaCodeRequestSchema = z.object({
  code: z.string().trim().min(6, 'Code obligatoire.').max(32),
});

export const mfaEnrollmentResponseSchema = z.object({
  otpauthUri: z.string(),
  qrCodeDataUrl: z.string(),
  manualKey: z.string(),
});

export const backupCodesResponseSchema = z.object({
  backupCodes: z.array(z.string()),
});

/** Le mot de passe est validé finement côté serveur (longueur, liste des mots de passe courants). */
const newPassword = z.string().min(1, 'Mot de passe obligatoire.').max(256);

export const tokenPasswordRequestSchema = z.object({
  token: z.string().min(20).max(200),
  password: newPassword,
});

/** Mot de passe oublié, pour tous les comptes : adresse e-mail (personne) ou Gescode (magasin). */
export const passwordResetRequestSchema = z.object({
  identifier: z.string().trim().min(1, 'Identifiant obligatoire.').max(254),
});

export const passwordChangeRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Mot de passe actuel obligatoire.').max(256),
  newPassword,
});

export const sessionUserSchema = z.object({
  id: z.uuid(),
  kind: userKindSchema,
  role: roleSchema,
  login: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  mfaEnabled: z.boolean(),
  mfaRequired: z.boolean(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

/** Environnement de déploiement : le portail affiche un bandeau « DÉMO » hors production. */
export const APP_ENVIRONMENTS = ['local', 'dev', 'recette', 'prod'] as const;
export const appEnvironmentSchema = z.enum(APP_ENVIRONMENTS);
export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;

export const sessionResponseSchema = z.discriminatedUnion('authenticated', [
  z.object({ authenticated: z.literal(false), environment: appEnvironmentSchema.optional() }),
  z.object({
    authenticated: z.literal(true),
    environment: appEnvironmentSchema.optional(),
    /** Version livrée (commit abrégé), affichée en pied de page aux utilisateurs connectés. */
    version: z.string().max(40).optional(),
    stage: sessionStageSchema,
    csrfToken: z.string(),
    expiresAt: z.iso.datetime(),
    user: sessionUserSchema,
    permissions: z.array(permissionSchema),
    spaces: z.array(spaceSchema),
  }),
]);
export type SessionResponse = z.infer<typeof sessionResponseSchema>;
