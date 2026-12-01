import { z } from 'zod';
import { declarantSchema } from './declarant.js';
import { bannerSchema } from './referentials.js';
import { SPACE_LABELS, SPACES, spaceSchema } from './roles.js';

const isoDate = z.iso.date();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

// ─── Contenus éditoriaux (procédures, fiches, pages) ─────────────────────────────────────────────

export const CONTENT_KINDS = ['PROCEDURE', 'SHEET', 'PAGE'] as const;
export const contentKindSchema = z.enum(CONTENT_KINDS);
export type ContentKind = z.infer<typeof contentKindSchema>;
export const CONTENT_KIND_LABELS: Readonly<Record<ContentKind, string>> = {
  PROCEDURE: 'Procédure',
  SHEET: 'Fiche',
  PAGE: 'Page',
};

export const CONTENT_STATUSES = ['VALIDATED', 'PENDING'] as const;
export const contentStatusSchema = z.enum(CONTENT_STATUSES);
export type ContentStatus = z.infer<typeof contentStatusSchema>;
export const CONTENT_STATUS_LABELS: Readonly<Record<ContentStatus, string>> = {
  VALIDATED: 'Validé',
  PENDING: 'En attente de validation',
};

/** Espace d'un contenu ; « GENERAL » : contenus communs (modifiables par l'administrateur). */
export const contentSpaceSchema = z.union([spaceSchema, z.literal('GENERAL')]);
export type ContentSpace = z.infer<typeof contentSpaceSchema>;
export const CONTENT_SPACES = ['GENERAL', ...SPACES] as const;
export const CONTENT_SPACE_LABELS: Readonly<Record<ContentSpace, string>> = {
  GENERAL: 'Commun',
  ...SPACE_LABELS,
};

const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Identifiant : minuscules, chiffres et tirets.')
  .max(80);

export const contentInputSchema = z.object({
  space: contentSpaceSchema,
  slug,
  title: z.string().trim().min(1).max(200),
  kind: contentKindSchema,
  /** Enseigne concernée ; vide : toutes. */
  banner: bannerSchema.nullable().default(null),
  order: z.number().int().min(0).max(10_000).default(0),
  status: contentStatusSchema,
  /** Markdown : le HTML brut n'est jamais rendu (rendu assaini). */
  body: z.string().max(100_000),
  /** Note de version (facultative). */
  note: optionalText(300),
});
export type ContentInput = z.input<typeof contentInputSchema>;

export const contentSummarySchema = z.object({
  id: z.uuid(),
  space: contentSpaceSchema,
  slug: z.string(),
  title: z.string(),
  kind: contentKindSchema,
  banner: bannerSchema.nullable(),
  order: z.number().int(),
  status: contentStatusSchema,
  version: z.number().int(),
  updatedAt: z.iso.datetime(),
  updatedBy: z.string(),
});
export type ContentSummary = z.infer<typeof contentSummarySchema>;

export const contentDetailSchema = contentSummarySchema.extend({
  body: z.string(),
  canEdit: z.boolean(),
});
export type ContentDetail = z.infer<typeof contentDetailSchema>;

export const contentVersionSchema = z.object({
  version: z.number().int(),
  title: z.string(),
  status: contentStatusSchema,
  note: z.string().nullable(),
  createdBy: z.string(),
  createdAt: z.iso.datetime(),
});

// ─── Documents ──────────────────────────────────────────────────────────────────────────────────

export const DOCUMENT_TYPES = [
  'DUERP',
  'WELCOME_BOOKLET',
  'CHARTER',
  'TRAINING_BOOKLET',
  'TECHNICAL_BOOKLET',
  'IT_BOOKLET',
  'TEMPLATE',
  'OTHER',
] as const;
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);
export type DocumentType = z.infer<typeof documentTypeSchema>;
export const DOCUMENT_TYPE_LABELS: Readonly<Record<DocumentType, string>> = {
  DUERP: 'DUERP',
  WELCOME_BOOKLET: 'Livret d’accueil',
  CHARTER: 'Charte (apprentis, stagiaires)',
  TRAINING_BOOKLET: 'Livret de formation',
  TECHNICAL_BOOKLET: 'Livret technique',
  IT_BOOKLET: 'Livret informatique',
  TEMPLATE: 'Modèle',
  OTHER: 'Autre document',
};

export const documentMetaSchema = z.object({
  type: documentTypeSchema,
  title: z.string().trim().min(1).max(200),
  banner: bannerSchema.nullable().default(null),
  /** Document propre à un magasin (DUERP). */
  storeId: z.uuid().nullable().default(null),
  documentDate: isoDate,
});
export type DocumentMeta = z.input<typeof documentMetaSchema>;

export const documentSchema = z.object({
  id: z.uuid(),
  type: documentTypeSchema,
  title: z.string(),
  banner: bannerSchema.nullable(),
  store: z.object({ id: z.uuid(), gescode: z.string(), name: z.string() }).nullable(),
  version: z.number().int(),
  documentDate: isoDate,
  fileName: z.string(),
  size: z.number().int(),
  createdAt: z.iso.datetime(),
});
export type DocumentDto = z.infer<typeof documentSchema>;

export const signedLinkSchema = z.object({ url: z.string(), expiresAt: z.iso.datetime() });

// ─── Formations et demandes ─────────────────────────────────────────────────────────────────────

export const TRAINING_CATEGORIES = ['MANDATORY', 'DEVELOPMENT'] as const;
export const trainingCategorySchema = z.enum(TRAINING_CATEGORIES);
export const TRAINING_CATEGORY_LABELS: Readonly<
  Record<(typeof TRAINING_CATEGORIES)[number], string>
> = {
  MANDATORY: 'Obligatoire',
  DEVELOPMENT: 'Développement',
};

export const trainingInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: trainingCategorySchema,
  audience: z.string().trim().max(200).default(''),
  durationHours: z.number().int().min(1).max(1000).nullable().default(null),
  reference: optionalText(300),
  isActive: z.boolean().default(true),
});
export const trainingSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  category: trainingCategorySchema,
  audience: z.string(),
  durationHours: z.number().int().nullable(),
  reference: z.string().nullable(),
  isActive: z.boolean(),
});
export type TrainingDto = z.infer<typeof trainingSchema>;

export const STAFF_REQUEST_KINDS = ['TRAINING', 'RECRUITMENT'] as const;
export const staffRequestKindSchema = z.enum(STAFF_REQUEST_KINDS);
export const STAFF_REQUEST_KIND_LABELS: Readonly<
  Record<(typeof STAFF_REQUEST_KINDS)[number], string>
> = {
  TRAINING: 'Demande de formation',
  RECRUITMENT: 'Demande de recrutement',
};
export const STAFF_REQUEST_STATUSES = ['NEW', 'IN_PROGRESS', 'DONE', 'REFUSED'] as const;
export const staffRequestStatusSchema = z.enum(STAFF_REQUEST_STATUSES);
export type StaffRequestStatus = z.infer<typeof staffRequestStatusSchema>;
export const STAFF_REQUEST_STATUS_LABELS: Readonly<Record<StaffRequestStatus, string>> = {
  NEW: 'Nouvelle',
  IN_PROGRESS: 'En cours',
  DONE: 'Traitée',
  REFUSED: 'Refusée',
};

export const staffRequestInputSchema = z
  .object({
    kind: staffRequestKindSchema,
    storeId: z.uuid().optional(),
    trainingId: z.uuid().optional(),
    /** Poste à pourvoir (recrutement). */
    jobTitle: optionalText(120),
    headcount: z.number().int().min(1).max(50).optional(),
    desiredDate: isoDate.optional(),
    details: z.string().trim().min(5, 'Précisez la demande.').max(2000),
    declarant: declarantSchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.kind === 'TRAINING' && !value.trainingId)
      context.addIssue({
        code: 'custom',
        path: ['trainingId'],
        message: 'Choisissez la formation.',
      });
    if (value.kind === 'RECRUITMENT' && !value.jobTitle)
      context.addIssue({ code: 'custom', path: ['jobTitle'], message: 'Indiquez le poste.' });
  });

export const staffRequestUpdateSchema = z.object({
  status: staffRequestStatusSchema,
  response: optionalText(2000),
});

export const staffRequestSchema = z.object({
  id: z.uuid(),
  kind: staffRequestKindSchema,
  store: z.object({ id: z.uuid(), gescode: z.string(), name: z.string() }),
  training: z.object({ id: z.uuid(), title: z.string() }).nullable(),
  jobTitle: z.string().nullable(),
  headcount: z.number().int().nullable(),
  desiredDate: isoDate.nullable(),
  details: z.string(),
  status: staffRequestStatusSchema,
  response: z.string().nullable(),
  declarantName: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type StaffRequestDto = z.infer<typeof staffRequestSchema>;

// ─── Contacts utiles ────────────────────────────────────────────────────────────────────────────

export const CONTACT_CATEGORIES = [
  'SUPPORT',
  'HEADQUARTERS',
  'EMERGENCY',
  'PROVIDER',
  'OTHER',
] as const;
export const contactCategorySchema = z.enum(CONTACT_CATEGORIES);
export const CONTACT_CATEGORY_LABELS: Readonly<
  Record<(typeof CONTACT_CATEGORIES)[number], string>
> = {
  SUPPORT: 'Support du portail',
  HEADQUARTERS: 'Siège',
  EMERGENCY: 'Urgences',
  PROVIDER: 'Prestataires',
  OTHER: 'Autres',
};

export const contactInputSchema = z.object({
  category: contactCategorySchema,
  name: z.string().trim().min(1).max(120),
  role: optionalText(120),
  phone: optionalText(40),
  email: z.email().nullable().optional(),
  /** Enseigne concernée ; vide : toutes (docs/04 : contacts selon l'enseigne du magasin). */
  banner: bannerSchema.nullable().default(null),
  order: z.number().int().min(0).max(10_000).default(0),
});
export const contactSchema = z.object({
  id: z.uuid(),
  category: contactCategorySchema,
  name: z.string(),
  role: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  banner: bannerSchema.nullable(),
  order: z.number().int(),
});
export type ContactDto = z.infer<typeof contactSchema>;

// ─── Accueil, recherche, calendrier, préférences ────────────────────────────────────────────────

export const recentItemInputSchema = z.object({
  type: z.string().trim().min(1).max(40),
  resourceId: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(200),
  link: z
    .string()
    .trim()
    .max(300)
    .regex(/^\/[a-z0-9/_-]*$/i, 'Lien interne attendu.'),
});
export const recentItemSchema = recentItemInputSchema.extend({ viewedAt: z.iso.datetime() });

export const SEARCH_GROUPS = [
  'contents',
  'documents',
  'contacts',
  'interventions',
  'discrepancies',
  'audits',
  'sanctions',
  'legal',
] as const;
export const searchGroupSchema = z.enum(SEARCH_GROUPS);
export type SearchGroup = z.infer<typeof searchGroupSchema>;
export const SEARCH_GROUP_LABELS: Readonly<Record<SearchGroup, string>> = {
  contents: 'Procédures et fiches',
  documents: 'Documents',
  contacts: 'Contacts',
  interventions: 'Demandes d’intervention',
  discrepancies: 'Écarts de caisse',
  audits: 'Audits',
  sanctions: 'Demandes de sanction',
  legal: 'Déclarations juridiques',
};
export const searchResultSchema = z.object({
  group: searchGroupSchema,
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  link: z.string(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;
export const searchResponseSchema = z.object({ q: z.string(), items: z.array(searchResultSchema) });

export const CALENDAR_KINDS = [
  'ACTION_PLAN',
  'REMINDER',
  'SAFETY_ACTION',
  'HR_CONVOCATION',
  'HR_INTERVIEW',
  'TRAINING',
] as const;
export const calendarKindSchema = z.enum(CALENDAR_KINDS);
export const CALENDAR_KIND_LABELS: Readonly<Record<(typeof CALENDAR_KINDS)[number], string>> = {
  ACTION_PLAN: 'Plan d’action d’audit',
  REMINDER: 'Relance d’intervention',
  SAFETY_ACTION: 'Commission de sécurité',
  HR_CONVOCATION: 'Convocation RH',
  HR_INTERVIEW: 'Entretien RH',
  TRAINING: 'Formation demandée',
};
export const calendarItemSchema = z.object({
  kind: calendarKindSchema,
  date: isoDate,
  title: z.string(),
  store: z.string().nullable(),
  link: z.string(),
  overdue: z.boolean(),
});
export type CalendarItem = z.infer<typeof calendarItemSchema>;

/** Préférences de notification : mail à chaque notification, récapitulatif quotidien. */
export const notificationPreferencesSchema = z.object({
  mail: z.boolean(),
  digest: z.boolean(),
});
export type NotificationPreferences = z.infer<typeof notificationPreferencesSchema>;

/** Préférence libre d'un utilisateur (filtres mémorisés, tris…), clé courte, valeur JSON bornée. */
export const preferenceKeySchema = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,59}$/, 'Clé invalide.');

// ─── Périodes et périmètre partagés par toutes les statistiques ─────────────────────────────────

export const PERIOD_PRESETS = ['7d', '30d', 'month', 'quarter', 'year', 'all'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];
export const PERIOD_PRESET_LABELS: Readonly<Record<PeriodPreset, string>> = {
  '7d': '7 derniers jours',
  '30d': '30 derniers jours',
  month: 'Mois en cours',
  quarter: 'Trimestre en cours',
  year: 'Année en cours',
  all: 'Toute la période',
};

/** Dates d'une présélection (AAAA-MM-JJ), calculées à partir du jour donné. */
export function presetRange(preset: PeriodPreset, today: string): { from?: string; to?: string } {
  const [year = 0, month = 1] = today.split('-').map(Number);
  const iso = (date: Date) => date.toISOString().slice(0, 10);
  const day = new Date(`${today}T00:00:00Z`);
  switch (preset) {
    case '7d':
      return { from: iso(new Date(day.getTime() - 6 * 86_400_000)), to: today };
    case '30d':
      return { from: iso(new Date(day.getTime() - 29 * 86_400_000)), to: today };
    case 'month':
      return { from: `${String(year)}-${String(month).padStart(2, '0')}-01`, to: today };
    case 'quarter': {
      const first = Math.floor((month - 1) / 3) * 3 + 1;
      return { from: `${String(year)}-${String(first).padStart(2, '0')}-01`, to: today };
    }
    case 'year':
      return { from: `${String(year)}-01-01`, to: today };
    default:
      return {};
  }
}

const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
    z.array(item).max(500),
  );

/** Période et périmètre communs (tous, enseigne, DR, MR, plusieurs magasins). */
export const perimeterQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  storeIds: csv(z.uuid()).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
});
export type PerimeterQuery = z.input<typeof perimeterQuerySchema>;

export const dashboardSchema = z.object({
  tiles: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      value: z.number().int(),
      detail: z.string().nullable(),
      link: z.string(),
    }),
  ),
});
