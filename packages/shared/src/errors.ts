import { z } from 'zod';

/**
 * Codes d'erreur stables renvoyés par l'API. Le front s'appuie sur le code, jamais sur le message.
 * Ajouter un code ici plutôt que d'inventer une chaîne dans une route.
 */
export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'MFA_REQUIRED',
  'CSRF_INVALID',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'NOT_READY',
  'INTERNAL_ERROR',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Messages par défaut, en français, affichables tels quels à l'utilisateur. */
export const DEFAULT_ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  VALIDATION_ERROR: 'Les données envoyées sont invalides.',
  UNAUTHENTICATED: 'Vous devez être connecté pour accéder à cette ressource.',
  MFA_REQUIRED: 'La double authentification est requise pour continuer.',
  CSRF_INVALID: 'La page a expiré. Rechargez-la puis recommencez.',
  FORBIDDEN: "Vous n'avez pas les droits nécessaires pour cette action.",
  NOT_FOUND: 'La ressource demandée est introuvable.',
  CONFLICT: 'Cette action entre en conflit avec l’état actuel des données.',
  PAYLOAD_TOO_LARGE: 'Le contenu envoyé est trop volumineux.',
  RATE_LIMITED: 'Trop de tentatives. Veuillez réessayer dans quelques instants.',
  NOT_READY: 'Le service est momentanément indisponible.',
  INTERNAL_ERROR: 'Une erreur interne est survenue. Veuillez réessayer plus tard.',
};

export const fieldIssueSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type FieldIssue = z.infer<typeof fieldIssueSchema>;

/** Format JSON unique de toutes les réponses d'erreur de l'API. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    correlationId: z.string(),
    details: z.array(fieldIssueSchema).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
