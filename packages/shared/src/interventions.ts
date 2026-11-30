import { z } from 'zod';
import { declarantSchema } from './declarant.js';
import { bannerSchema } from './referentials.js';
import type { Space } from './roles.js';

// ─── Énumérations (docs/04) ─────────────────────────────────────────────────────────────────────

export const INTERVENTION_SERVICES = ['TECHNICAL', 'IT', 'LEGAL_COOWNERSHIP'] as const;
export const interventionServiceSchema = z.enum(INTERVENTION_SERVICES);
export type InterventionService = z.infer<typeof interventionServiceSchema>;
export const INTERVENTION_SERVICE_LABELS: Readonly<Record<InterventionService, string>> = {
  TECHNICAL: 'Technique',
  IT: 'Informatique',
  LEGAL_COOWNERSHIP: 'Juridique – Copropriété',
};
/** Espace du siège qui traite chaque service (C6 : la copropriété relève du siège juridique). */
export const SERVICE_SPACE: Readonly<Record<InterventionService, Space>> = {
  TECHNICAL: 'TECHNICAL',
  IT: 'IT',
  LEGAL_COOWNERSHIP: 'LEGAL',
};

export const URGENCIES = [
  'BLOCKING',
  'VERY_URGENT',
  'URGENT',
  'STANDARD',
  'EQUIPMENT_ORDER',
] as const;
export const urgencySchema = z.enum(URGENCIES);
export type Urgency = z.infer<typeof urgencySchema>;
export const URGENCY_LABELS: Readonly<Record<Urgency, string>> = {
  BLOCKING: 'Bloquant',
  VERY_URGENT: 'Très urgent',
  URGENT: 'Urgent',
  STANDARD: 'Standard',
  EQUIPMENT_ORDER: 'Commande matériel',
};
export const URGENCY_HINTS: Readonly<Partial<Record<Urgency, string>>> = {
  BLOCKING:
    'Sécurité des personnes, magasin qui ne peut pas ouvrir, perte de froid : alerte immédiate du service.',
};

export const INTERVENTION_STATUSES = [
  'NEW',
  'ACCEPTED',
  'TO_CLARIFY',
  'REFUSED',
  'INTERVENTION_REQUESTED',
  'AWAITING_QUOTE',
  'QUOTE_APPROVED_INTERVENTION',
  'DONE_AWAITING_INVOICE',
  'DONE_UNDER_CONTRACT',
  'DONE_INVOICED',
  'CANCELLED',
  'STANDBY',
] as const;
export const interventionStatusSchema = z.enum(INTERVENTION_STATUSES);
export type InterventionStatus = z.infer<typeof interventionStatusSchema>;
export const INTERVENTION_STATUS_LABELS: Readonly<Record<InterventionStatus, string>> = {
  NEW: 'Nouvelle demande',
  ACCEPTED: 'Acceptée',
  TO_CLARIFY: 'À préciser',
  REFUSED: 'Refusée',
  INTERVENTION_REQUESTED: 'Intervention demandée',
  AWAITING_QUOTE: 'En attente de devis',
  QUOTE_APPROVED_INTERVENTION: 'Intervention sur devis validé',
  DONE_AWAITING_INVOICE: 'Terminée en attente de facture',
  DONE_UNDER_CONTRACT: 'Terminée sous contrat',
  DONE_INVOICED: 'Terminée facturée',
  CANCELLED: 'Annulée',
  STANDBY: 'Standby',
};

/** Pré-demandes : le siège n'a pas encore accepté la demande (glossaire). */
export const PRE_REQUEST_STATUSES: readonly InterventionStatus[] = ['NEW', 'TO_CLARIFY', 'REFUSED'];
/** Demandes clôturées : ne comptent plus dans le seuil de blocage (docs/04). */
export const CLOSED_STATUSES: readonly InterventionStatus[] = [
  'DONE_UNDER_CONTRACT',
  'DONE_INVOICED',
  'CANCELLED',
  'REFUSED',
];
export const DONE_STATUSES: readonly InterventionStatus[] = [
  'DONE_AWAITING_INVOICE',
  'DONE_UNDER_CONTRACT',
  'DONE_INVOICED',
];
/** Stades de traitement choisis par le siège après acceptation (hypothèse « circuit des statuts »). */
export const TREATMENT_STATUSES: readonly InterventionStatus[] = [
  'ACCEPTED',
  'INTERVENTION_REQUESTED',
  'AWAITING_QUOTE',
  'QUOTE_APPROVED_INTERVENTION',
  'DONE_AWAITING_INVOICE',
  'DONE_UNDER_CONTRACT',
  'DONE_INVOICED',
  'CANCELLED',
  'STANDBY',
];

export const BANNER_NUMBER_CODES = { FRANPRIX: 'FP', MONOP: 'MP' } as const;

/** Montants en centimes d'euro (entiers) : jamais de virgule flottante pour de l'argent. */
const cents = z.number().int().min(0).max(100_000_000_00);
const isoDate = z.iso.date();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();

// ─── Requêtes ───────────────────────────────────────────────────────────────────────────────────

export const interventionCreateSchema = z.object({
  /** Obligatoire sauf pour un compte magasin (son magasin est imposé par le serveur). */
  storeId: z.uuid().optional(),
  service: interventionServiceSchema,
  breakdownType: z.string().trim().min(1, 'Choisissez un type de panne.').max(120),
  urgency: urgencySchema,
  description: z.string().trim().min(5, 'Décrivez la panne (5 caractères au moins).').max(4000),
  comment: optionalText(2000),
  /** Obligatoire depuis un compte magasin (vérifié par le serveur). */
  declarant: declarantSchema.optional(),
});
export type InterventionCreate = z.input<typeof interventionCreateSchema>;

export const qualificationSchema = z
  .object({
    decision: z.enum(['ACCEPT', 'REFUSE', 'CLARIFY']),
    /** Motif (refus) ou question posée au magasin (précisions). */
    message: optionalText(2000),
  })
  .refine((value) => value.decision === 'ACCEPT' || Boolean(value.message), {
    error: 'Le motif est obligatoire.',
    path: ['message'],
  });

export const commentCreateSchema = z.object({
  text: z.string().trim().min(1, 'Message vide.').max(4000),
  /** Siège : visible du magasin ou interne (défaut : interne). Ignoré pour un magasin. */
  visibleToStore: z.boolean().default(false),
  declarant: declarantSchema.optional(),
});

export const treatmentUpdateSchema = z.object({
  providerId: z.uuid().nullable().optional(),
  deadline: isoDate.nullable().optional(),
  activity: optionalText(200),
  amountExcludingTaxCents: cents.nullable().optional(),
  startDate: isoDate.nullable().optional(),
  endDate: isoDate.nullable().optional(),
  arrivalAt: z.iso.datetime({ offset: true }).nullable().optional(),
  departureAt: z.iso.datetime({ offset: true }).nullable().optional(),
  qualityRating: z.number().int().min(1).max(5).nullable().optional(),
  hqComment: optionalText(4000),
});
export type TreatmentUpdate = z.input<typeof treatmentUpdateSchema>;

export const statusChangeSchema = z.object({
  status: interventionStatusSchema,
  note: optionalText(2000),
  visibleToStore: z.boolean().default(true),
});

export const reassignSchema = z.object({
  service: interventionServiceSchema,
  breakdownType: z.string().trim().min(1).max(120),
  note: optionalText(2000),
});

export const quoteCreateSchema = z.object({
  reference: z.string().trim().min(1).max(80),
  amountCents: cents,
  receivedAt: isoDate,
  attachmentId: z.uuid().optional(),
});
export const quoteDecisionSchema = z.object({ decision: z.enum(['APPROVED', 'REJECTED']) });

export const invoiceCreateSchema = z.object({
  reference: z.string().trim().min(1).max(80),
  amountCents: cents,
  invoiceDate: isoDate,
  attachmentId: z.uuid().optional(),
});

export const paymentValidationSchema = z.object({ step: z.union([z.literal(1), z.literal(2)]) });

export const reminderCreateSchema = z.object({
  dueAt: z.iso.datetime({ offset: true }),
  note: z.string().trim().min(1).max(1000),
});

export const workOrderSendSchema = z.object({
  /** Message ajouté au bon (facultatif). */
  message: optionalText(2000),
});

export const INTERVENTION_SORTS = ['createdAt', 'number', 'urgency', 'status', 'store'] as const;

/** Les tableaux arrivent en « a,b,c » dans l'URL. */
const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
    z.array(item).max(500),
  );

export const interventionListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  storeIds: csv(z.uuid()).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
  statuses: csv(interventionStatusSchema).optional(),
  urgency: urgencySchema.optional(),
  service: interventionServiceSchema.optional(),
  providerId: z.uuid().optional(),
  sort: z.enum(INTERVENTION_SORTS).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type InterventionListQuery = z.input<typeof interventionListQuerySchema>;

// ─── Réponses ───────────────────────────────────────────────────────────────────────────────────

const storeRef = z.object({
  id: z.uuid(),
  gescode: z.string(),
  name: z.string(),
  banner: bannerSchema,
});

/** Vue « stade uniquement » (permission track, docs/03). */
export const interventionTrackSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  store: storeRef,
  service: interventionServiceSchema,
  urgency: urgencySchema,
  status: interventionStatusSchema,
  createdAt: z.iso.datetime(),
});

export const interventionSummarySchema = interventionTrackSchema.extend({
  breakdownType: z.string(),
  description: z.string(),
  provider: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  updatedAt: z.iso.datetime(),
  /** Absent pour un magasin (donnée interne au siège). */
  amountExcludingTaxCents: z.number().int().nullable().optional(),
});
export type InterventionSummary = z.infer<typeof interventionSummarySchema>;

export const interventionEventSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  createdAt: z.iso.datetime(),
  authorLabel: z.string(),
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  viaSharedAccount: z.boolean(),
  text: z.string().nullable(),
  data: z.unknown(),
  visibleToStore: z.boolean(),
});
export type InterventionEventDto = z.infer<typeof interventionEventSchema>;

export const attachmentSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['PHOTO', 'QUOTE', 'INVOICE', 'WORK_ORDER', 'OTHER']),
  fileName: z.string(),
  contentType: z.string(),
  size: z.number().int(),
  scanStatus: z.enum(['PENDING', 'CLEAN', 'INFECTED']),
  visibleToStore: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type AttachmentDto = z.infer<typeof attachmentSchema>;

export const interventionDetailSchema = interventionSummarySchema.extend({
  comment: z.string().nullable(),
  statusReason: z.string().nullable(),
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  viaSharedAccount: z.boolean(),
  deadline: isoDate.nullable(),
  activity: z.string().nullable(),
  startDate: isoDate.nullable(),
  endDate: isoDate.nullable(),
  arrivalAt: z.iso.datetime().nullable(),
  departureAt: z.iso.datetime().nullable(),
  qualityRating: z.number().int().nullable(),
  /** Champs réservés au siège : absents d'une réponse destinée à un magasin. */
  hqComment: z.string().nullable().optional(),
  events: z.array(interventionEventSchema),
  attachments: z.array(attachmentSchema),
  quotes: z
    .array(
      z.object({
        id: z.uuid(),
        reference: z.string(),
        amountCents: z.number().int(),
        receivedAt: isoDate,
        status: z.enum(['PENDING', 'APPROVED', 'REJECTED']),
        attachmentId: z.uuid().nullable(),
      }),
    )
    .optional(),
  invoices: z
    .array(
      z.object({
        id: z.uuid(),
        reference: z.string(),
        amountCents: z.number().int(),
        invoiceDate: isoDate,
        attachmentId: z.uuid().nullable(),
        validations: z.array(
          z.object({
            step: z.number().int(),
            validatedBy: z.string(),
            validatedAt: z.iso.datetime(),
          }),
        ),
        /** Étapes de validation exigées par les seuils (C1). */
        requiredSteps: z.array(z.number().int()),
      }),
    )
    .optional(),
  workOrders: z
    .array(
      z.object({
        id: z.uuid(),
        provider: z.string(),
        recipients: z.array(z.string()),
        status: z.enum(['QUEUED', 'SENT', 'FAILED']),
        attempts: z.number().int(),
        lastError: z.string().nullable(),
        sentAt: z.iso.datetime().nullable(),
        createdAt: z.iso.datetime(),
      }),
    )
    .optional(),
  reminders: z
    .array(
      z.object({
        id: z.uuid(),
        dueAt: z.iso.datetime(),
        note: z.string(),
        doneAt: z.iso.datetime().nullable(),
        overdue: z.boolean(),
      }),
    )
    .optional(),
});
export type InterventionDetail = z.infer<typeof interventionDetailSchema>;

export const interventionListResponseSchema = z.object({
  /** « full » : liste détaillée ; « track » : stade uniquement. */
  view: z.enum(['full', 'track']),
  items: z.array(interventionSummarySchema.partial().extend(interventionTrackSchema.shape)),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** Nombre de demandes par stade, avec les mêmes filtres (hors statut) : stades cliquables. */
  statusCounts: z.record(z.string(), z.number().int()),
});

export const interventionStatsSchema = z.object({
  total: z.number().int(),
  open: z.number().int(),
  closed: z.number().int(),
  /** Délais moyens en heures (création → acceptation, création → clôture). */
  avgHoursToAccept: z.number().nullable(),
  avgHoursToClose: z.number().nullable(),
  byStatus: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byService: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byUrgency: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byBreakdownType: z.array(
    z.object({ key: z.string(), label: z.string(), count: z.number().int() }),
  ),
  byProvider: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      count: z.number().int(),
      amountCents: z.number().int(),
    }),
  ),
  byStore: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byMonth: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      count: z.number().int(),
      amountCents: z.number().int(),
    }),
  ),
  amountCents: z.number().int(),
});
export type InterventionStats = z.infer<typeof interventionStatsSchema>;

export const interventionSettingsSchema = z.object({
  blockThreshold: z.number().int().min(1).max(100),
  /** Au-delà (en centimes), l'étape 2 est exigée ; null : toujours exigée (C1, choix prudent). */
  paymentStep2ThresholdCents: cents.nullable(),
  photoMaxBytes: z.number().int().min(200_000).max(10_000_000),
  breakdownTypes: z.record(
    interventionServiceSchema,
    z.array(z.string().trim().min(1).max(120)).min(1).max(60),
  ),
});
export type InterventionSettings = z.infer<typeof interventionSettingsSchema>;

export const mailboxSettingsSchema = z.object({
  /** Boîte d'envoi par service et par entité (F2) ; vide : adresse sans réponse. */
  mailboxes: z.array(
    z.object({
      legalEntityId: z.uuid(),
      service: interventionServiceSchema,
      email: z.email().nullable(),
    }),
  ),
  noReply: z.email().nullable(),
});

export const notificationSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  link: z.string().nullable(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type NotificationDto = z.infer<typeof notificationSchema>;

export function formatEuros(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '—';
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}
