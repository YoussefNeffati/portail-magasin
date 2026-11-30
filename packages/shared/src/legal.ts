import { z } from 'zod';
import { declarantSchema } from './declarant.js';
import { bannerSchema } from './referentials.js';

const MAX_CENTS = 100_000_000_00;
const isoDate = z.iso.date();
const cents = z.number().int().min(0).max(MAX_CENTS);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

const storeRef = z.object({
  id: z.uuid(),
  gescode: z.string(),
  name: z.string(),
  banner: bannerSchema,
});

// ─── Types de dossier, numérotation (docs/04) ────────────────────────────────────────────────────

export const LEGAL_KINDS = ['HYGIENE', 'TIAC', 'CLAIM'] as const;
export const legalKindSchema = z.enum(LEGAL_KINDS);
export type LegalKind = z.infer<typeof legalKindSchema>;
export const LEGAL_KIND_LABELS: Readonly<Record<LegalKind, string>> = {
  HYGIENE: 'Contrôle DDPP / hygiène',
  TIAC: 'TIAC (intoxication alimentaire collective)',
  CLAIM: 'Sinistre',
};
/** Préfixe des numéros lisibles : `DDPP-AA-0001`, `TIAC-AA-0001`, `SIN-AA-0001`. */
export const LEGAL_NUMBER_PREFIX: Readonly<Record<LegalKind, string>> = {
  HYGIENE: 'DDPP',
  TIAC: 'TIAC',
  CLAIM: 'SIN',
};

// ─── Statuts et transitions ─────────────────────────────────────────────────────────────────────

export const LEGAL_STATUSES = [
  'DECLARED',
  'FILE_OPENED',
  'FORMAL_NOTICE',
  'FOLLOW_UP_VISIT',
  'ANALYSIS',
  'COLLECTING_DOCUMENTS',
  'BAILIFF_REPORT',
  'SENT_TO_INSURER',
  'COMPENSATED',
  'DEDUCTIBLE_NO_ACTION',
  'CLOSED',
] as const;
export const legalStatusSchema = z.enum(LEGAL_STATUSES);
export type LegalStatus = z.infer<typeof legalStatusSchema>;

/** Libellés de `docs/04` ; « Transmise / Envoyé à l'assureur » selon le type. */
export function legalStatusLabel(kind: LegalKind, status: LegalStatus): string {
  const labels: Record<LegalStatus, string> = {
    DECLARED: kind === 'CLAIM' ? 'Déclaré' : 'Déclarée',
    FILE_OPENED: 'Dossier ouvert',
    FORMAL_NOTICE: 'Mise en demeure en cours',
    FOLLOW_UP_VISIT: 'Contre-visite',
    ANALYSIS: 'En cours d’analyse',
    COLLECTING_DOCUMENTS: 'Pièces en cours de collecte',
    BAILIFF_REPORT: 'Constat d’huissier',
    SENT_TO_INSURER: kind === 'TIAC' ? 'Transmise à l’assureur' : 'Envoyé à l’assureur',
    COMPENSATED: 'Indemnisé',
    DEDUCTIBLE_NO_ACTION: 'Sous franchise / sans suite',
    CLOSED: kind === 'CLAIM' ? 'Clos' : 'Clôturée',
  };
  return labels[status];
}

/**
 * Matrice des transitions autorisées, par type (hypothèse « À trancher » E10 : docs/04 ne donne
 * que la liste des statuts). Toute transition absente est refusée par le serveur.
 */
export const LEGAL_TRANSITIONS: Readonly<
  Record<LegalKind, Readonly<Partial<Record<LegalStatus, readonly LegalStatus[]>>>>
> = {
  HYGIENE: {
    DECLARED: ['FILE_OPENED', 'CLOSED'],
    FILE_OPENED: ['FORMAL_NOTICE', 'FOLLOW_UP_VISIT', 'CLOSED'],
    FORMAL_NOTICE: ['FOLLOW_UP_VISIT', 'CLOSED'],
    FOLLOW_UP_VISIT: ['FORMAL_NOTICE', 'CLOSED'],
    CLOSED: [],
  },
  TIAC: {
    DECLARED: ['ANALYSIS', 'CLOSED'],
    ANALYSIS: ['SENT_TO_INSURER', 'CLOSED'],
    SENT_TO_INSURER: ['CLOSED'],
    CLOSED: [],
  },
  CLAIM: {
    DECLARED: ['COLLECTING_DOCUMENTS', 'BAILIFF_REPORT', 'SENT_TO_INSURER', 'DEDUCTIBLE_NO_ACTION'],
    COLLECTING_DOCUMENTS: ['BAILIFF_REPORT', 'SENT_TO_INSURER', 'DEDUCTIBLE_NO_ACTION'],
    BAILIFF_REPORT: ['COLLECTING_DOCUMENTS', 'SENT_TO_INSURER', 'DEDUCTIBLE_NO_ACTION'],
    SENT_TO_INSURER: ['COMPENSATED', 'DEDUCTIBLE_NO_ACTION'],
    COMPENSATED: ['CLOSED'],
    DEDUCTIBLE_NO_ACTION: ['CLOSED'],
    CLOSED: [],
  },
};

/** Statuts propres à un type (ceux qui figurent dans sa matrice). */
export function legalStatusesOf(kind: LegalKind): LegalStatus[] {
  return Object.keys(LEGAL_TRANSITIONS[kind]) as LegalStatus[];
}

export function isLegalTransitionAllowed(
  kind: LegalKind,
  from: LegalStatus,
  to: LegalStatus,
): boolean {
  return LEGAL_TRANSITIONS[kind][from]?.includes(to) ?? false;
}

// ─── Listes (docs/04) ───────────────────────────────────────────────────────────────────────────

export const HYGIENE_AUTHORITIES = ['DDPP', 'DGCCRF', 'VETERINARY', 'TOWN_HALL', 'OTHER'] as const;
export const HYGIENE_AUTHORITY_LABELS: Readonly<
  Record<(typeof HYGIENE_AUTHORITIES)[number], string>
> = {
  DDPP: 'DDPP',
  DGCCRF: 'DGCCRF',
  VETERINARY: 'Services vétérinaires',
  TOWN_HALL: 'Mairie',
  OTHER: 'Autre',
};
export const HYGIENE_CONTROL_TYPES = ['HYGIENE', 'CONSUMER_PRICES', 'CONSUMER_DATES'] as const;
export const HYGIENE_CONTROL_TYPE_LABELS: Readonly<
  Record<(typeof HYGIENE_CONTROL_TYPES)[number], string>
> = {
  HYGIENE: 'Hygiène',
  CONSUMER_PRICES: 'Information du consommateur : prix',
  CONSUMER_DATES: 'Information du consommateur : DLC',
};
export const HYGIENE_DOCUMENTS = [
  'REPORT',
  'FORMAL_NOTICE',
  'OFFICIAL_REPORT',
  'CLOSURE_ORDER',
] as const;
export const HYGIENE_DOCUMENT_LABELS: Readonly<Record<(typeof HYGIENE_DOCUMENTS)[number], string>> =
  {
    REPORT: 'Rapport',
    FORMAL_NOTICE: 'Mise en demeure',
    OFFICIAL_REPORT: 'Procès-verbal',
    CLOSURE_ORDER: 'Fermeture administrative',
  };
/** Niveau d'hygiène annoncé (hypothèse E11 : échelle publique à quatre niveaux, à confirmer). */
export const HYGIENE_LEVELS = [
  'VERY_GOOD',
  'GOOD',
  'TO_IMPROVE',
  'URGENT',
  'NOT_ANNOUNCED',
] as const;
export const HYGIENE_LEVEL_LABELS: Readonly<Record<(typeof HYGIENE_LEVELS)[number], string>> = {
  VERY_GOOD: 'Très satisfaisant',
  GOOD: 'Satisfaisant',
  TO_IMPROVE: 'À améliorer',
  URGENT: 'À corriger de manière urgente',
  NOT_ANNOUNCED: 'Non annoncé',
};

export const CLAIM_TYPES = [
  'COLD',
  'WATER_DAMAGE',
  'THEFT',
  'GLASS',
  'ELECTRICAL_FIRE',
  'BODILY_INJURY',
  'OTHER',
] as const;
export const claimTypeSchema = z.enum(CLAIM_TYPES);
export type ClaimType = z.infer<typeof claimTypeSchema>;
export const CLAIM_TYPE_LABELS: Readonly<Record<ClaimType, string>> = {
  COLD: 'Froid',
  WATER_DAMAGE: 'Dégât des eaux',
  THEFT: 'Vol / effraction / braquage',
  GLASS: 'Bris de vitre',
  ELECTRICAL_FIRE: 'Électrique / incendie',
  BODILY_INJURY: 'Corporel',
  OTHER: 'Autre',
};

/** Victime d'un sinistre corporel : catégorie seulement, jamais d'identité (hypothèse E12). */
export const VICTIM_CATEGORIES = ['CUSTOMER', 'EMPLOYEE', 'PROVIDER', 'OTHER'] as const;
export const VICTIM_CATEGORY_LABELS: Readonly<Record<(typeof VICTIM_CATEGORIES)[number], string>> =
  {
    CUSTOMER: 'Client',
    EMPLOYEE: 'Salarié',
    PROVIDER: 'Prestataire',
    OTHER: 'Autre personne',
  };

// ─── Déclarations ───────────────────────────────────────────────────────────────────────────────

const common = {
  storeId: z.uuid().optional(),
  eventDate: isoDate,
  declarant: declarantSchema.optional(),
};

export const hygieneDeclarationSchema = z.object({
  kind: z.literal('HYGIENE'),
  ...common,
  authority: z.enum(HYGIENE_AUTHORITIES),
  authorityOther: optionalText(120),
  inspectorName: z.string().trim().min(1, 'Nom de l’inspecteur obligatoire.').max(120),
  controlTypes: z
    .array(z.enum(HYGIENE_CONTROL_TYPES))
    .min(1, 'Choisissez au moins un type de contrôle.'),
  productsWithdrawn: optionalText(2000),
  documentsReceived: z.array(z.enum(HYGIENE_DOCUMENTS)).default([]),
  announcedLevel: z.enum(HYGIENE_LEVELS),
  comment: optionalText(4000),
});

export const tiacDeclarationSchema = z.object({
  kind: z.literal('TIAC'),
  ...common,
  /** Nombre de personnes concernées ; aucune identité ni donnée de santé détaillée (hypothèse E12). */
  affectedCount: z.number().int().min(1).max(10_000),
  suspectedProducts: z.string().trim().min(1, 'Indiquez les produits suspectés.').max(2000),
  productsSetAside: z.boolean(),
  description: z.string().trim().min(5, 'Décrivez la situation.').max(4000),
});

export const claimDeclarationSchema = z
  .object({
    kind: z.literal('CLAIM'),
    ...common,
    claimType: claimTypeSchema,
    circumstances: z.string().trim().min(5, 'Décrivez les circonstances.').max(4000),
    estimatedAmountCents: cents.nullable().optional(),
    policeReportFiled: z.boolean().default(false),
    /** Sinistre corporel (formulaire dédié) : catégorie de victime, nature, secours, témoins. */
    victimCategory: z.enum(VICTIM_CATEGORIES).optional(),
    injuryNature: optionalText(1000),
    emergencyServicesCalled: z.boolean().optional(),
    witnessesPresent: z.boolean().optional(),
  })
  .superRefine((value, context) => {
    if (value.claimType !== 'BODILY_INJURY') return;
    if (!value.victimCategory)
      context.addIssue({
        code: 'custom',
        path: ['victimCategory'],
        message: 'Indiquez la catégorie de la victime.',
      });
    if (!value.injuryNature)
      context.addIssue({
        code: 'custom',
        path: ['injuryNature'],
        message: 'Décrivez la nature des blessures.',
      });
    if (value.emergencyServicesCalled === undefined)
      context.addIssue({
        code: 'custom',
        path: ['emergencyServicesCalled'],
        message: 'Les secours ont-ils été appelés ?',
      });
  });

export const legalDeclarationSchema = z.discriminatedUnion('kind', [
  hygieneDeclarationSchema,
  tiacDeclarationSchema,
  claimDeclarationSchema,
]);
export type LegalDeclaration = z.input<typeof legalDeclarationSchema>;

// ─── Suivi ──────────────────────────────────────────────────────────────────────────────────────

export const legalStatusChangeSchema = z.object({
  status: legalStatusSchema,
  /** Obligatoire pour « Sous franchise / sans suite ». */
  reason: optionalText(2000),
  /** Message au magasin (facultatif, visible du magasin). */
  storeMessage: optionalText(2000),
});

/** Champs du suivi juridique (montants en centimes ; franchise réservée à legal.edit). */
export const legalCaseUpdateSchema = z.object({
  insurerReference: optionalText(80),
  compensationCents: cents.nullable().optional(),
  deductibleCents: cents.nullable().optional(),
  bailiffReport: z.boolean().optional(),
  announcedLevel: z.enum(HYGIENE_LEVELS).optional(),
});

export const legalNoteSchema = z.object({ text: z.string().trim().min(1).max(4000) });

export const legalEventSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  createdAt: z.iso.datetime(),
  authorLabel: z.string(),
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  text: z.string().nullable(),
  status: legalStatusSchema.nullable(),
});
export type LegalEvent = z.infer<typeof legalEventSchema>;
export const legalEventsResponseSchema = z.object({
  scope: z.enum(['store', 'internal']),
  items: z.array(legalEventSchema),
});

export const legalSummarySchema = z.object({
  id: z.uuid(),
  number: z.string(),
  kind: legalKindSchema,
  store: storeRef,
  status: legalStatusSchema,
  statusLabel: z.string(),
  eventDate: isoDate,
  /** Sous-type : service de contrôle, type de sinistre… */
  subtype: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type LegalSummary = z.infer<typeof legalSummarySchema>;

export const legalDetailSchema = legalSummarySchema.extend({
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  viaSharedAccount: z.boolean(),
  /** Champs propres au type (contrôle, TIAC, sinistre), libellés compris. */
  fields: z.array(z.object({ key: z.string(), label: z.string(), value: z.string() })),
  insurerReference: z.string().nullable(),
  compensationCents: z.number().int().nullable(),
  /** Franchise : absente pour les profils non autorisés (docs/03 règle 7). */
  deductibleCents: z.number().int().nullable().optional(),
  bailiffReport: z.boolean(),
  closureReason: z.string().nullable(),
  attachments: z.array(
    z.object({
      id: z.uuid(),
      fileName: z.string(),
      size: z.number().int(),
      createdAt: z.iso.datetime(),
    }),
  ),
  allowedStatuses: z.array(legalStatusSchema),
  canEdit: z.boolean(),
});
export type LegalDetail = z.infer<typeof legalDetailSchema>;

/** Vue magasin (E3) : ses déclarations, leur statut, les événements visibles. */
export const legalStoreCaseSchema = legalSummarySchema.extend({
  events: z.array(legalEventSchema),
  canUpload: z.boolean(),
});

const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
    z.array(item).max(500),
  );

export const LEGAL_SORTS = ['createdAt', 'eventDate', 'number', 'store', 'status'] as const;
export const legalListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  storeIds: csv(z.uuid()).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
  kind: legalKindSchema.optional(),
  statuses: csv(legalStatusSchema).optional(),
  sort: z.enum(LEGAL_SORTS).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type LegalListQuery = z.input<typeof legalListQuerySchema>;

export const legalListResponseSchema = z.object({
  items: z.array(legalSummarySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

const countRow = z.object({ key: z.string(), label: z.string(), count: z.number().int() });
export const legalAnalyticsSchema = z.object({
  count: z.number().int(),
  open: z.number().int(),
  byKind: z.array(countRow.extend({ avgDaysToClose: z.number().int().nullable() })),
  byMonth: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      HYGIENE: z.number().int(),
      TIAC: z.number().int(),
      CLAIM: z.number().int(),
    }),
  ),
  hygieneLevels: z.array(countRow),
  hygieneAuthorities: z.array(countRow),
  claimsByType: z.array(countRow.extend({ compensationCents: z.number().int() })),
  compensationCents: z.number().int(),
  /** Absent pour un profil qui ne voit pas les franchises. */
  deductibleCents: z.number().int().optional(),
});
export type LegalAnalytics = z.infer<typeof legalAnalyticsSchema>;

// ─── Commission de sécurité ─────────────────────────────────────────────────────────────────────

export const SAFETY_ACTION_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE'] as const;
export const safetyActionStatusSchema = z.enum(SAFETY_ACTION_STATUSES);
export type SafetyActionStatus = z.infer<typeof safetyActionStatusSchema>;
export const SAFETY_ACTION_STATUS_LABELS: Readonly<Record<SafetyActionStatus, string>> = {
  TODO: 'À faire',
  IN_PROGRESS: 'En cours',
  DONE: 'Réalisée',
};

export const safetyActionInputSchema = z.object({
  storeId: z.uuid(),
  commissionDate: isoDate,
  action: z.string().trim().min(3, 'Décrivez l’action.').max(1000),
  dueDate: isoDate,
});
export const safetyActionUpdateSchema = z.object({
  status: safetyActionStatusSchema,
  comment: optionalText(1000),
  declarant: declarantSchema.optional(),
});

export const safetyActionSchema = z.object({
  id: z.uuid(),
  store: storeRef,
  commissionDate: isoDate,
  action: z.string(),
  dueDate: isoDate,
  status: safetyActionStatusSchema,
  overdue: z.boolean(),
  lastComment: z.string().nullable(),
  updatedBy: z.string().nullable(),
  updatedAt: z.iso.datetime(),
});
export type SafetyActionDto = z.infer<typeof safetyActionSchema>;

export const legalSettingsSchema = z.object({
  /** Destinataires du service juridique, par entité. */
  recipients: z.array(z.object({ legalEntityId: z.uuid(), emails: z.array(z.email()).max(10) })),
});
export type LegalSettings = z.infer<typeof legalSettingsSchema>;
