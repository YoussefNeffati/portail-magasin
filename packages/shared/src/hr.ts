import { z } from 'zod';
import { declarantSchema } from './declarant.js';
import { bannerSchema } from './referentials.js';

const MAX_CENTS = 100_000_000_00;
const isoDate = z.iso.date();
const code = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{1,39}$/, 'Code : majuscules, chiffres et « _ ».');

const storeRef = z.object({
  id: z.uuid(),
  gescode: z.string(),
  name: z.string(),
  banner: bannerSchema,
});

// ─── Demandes de sanction : statuts et décisions (docs/04) ───────────────────────────────────────

export const SANCTION_STATUSES = [
  'NEW',
  'HR_ANALYSIS',
  'INFO_REQUESTED',
  'CONVOCATION_SENT',
  'INTERVIEW_DONE',
  'SANCTION_NOTIFIED',
  'CLOSED_NO_ACTION',
] as const;
export const sanctionStatusSchema = z.enum(SANCTION_STATUSES);
export type SanctionStatus = z.infer<typeof sanctionStatusSchema>;
export const SANCTION_STATUS_LABELS: Readonly<Record<SanctionStatus, string>> = {
  NEW: 'Nouvelle',
  HR_ANALYSIS: 'En analyse RH',
  INFO_REQUESTED: 'Compléments demandés',
  CONVOCATION_SENT: 'Convocation envoyée',
  INTERVIEW_DONE: 'Entretien réalisé',
  SANCTION_NOTIFIED: 'Sanction notifiée',
  CLOSED_NO_ACTION: 'Classée sans suite',
};
export const CLOSED_SANCTION_STATUSES: readonly SanctionStatus[] = [
  'SANCTION_NOTIFIED',
  'CLOSED_NO_ACTION',
];

export const SANCTION_DECISIONS = ['REMINDER', 'WARNING', 'SUSPENSION', 'OTHER'] as const;
export const sanctionDecisionSchema = z.enum(SANCTION_DECISIONS);
export type SanctionDecision = z.infer<typeof sanctionDecisionSchema>;
export const SANCTION_DECISION_LABELS: Readonly<Record<SanctionDecision, string>> = {
  REMINDER: 'Rappel à l’ordre',
  WARNING: 'Avertissement',
  SUSPENSION: 'Mise à pied',
  OTHER: 'Autre décision (préciser)',
};

/**
 * Étapes du traitement RH et stades d'origine permis (hypothèse « À trancher » E6 : circuit des
 * statuts). La convocation à entretien préalable est une étape, pas une décision.
 */
export const SANCTION_ACTIONS = [
  'START_ANALYSIS',
  'REQUEST_INFO',
  'SEND_CONVOCATION',
  'RECORD_INTERVIEW',
  'NOTIFY_DECISION',
  'CLOSE_NO_ACTION',
] as const;
export type SanctionAction = (typeof SANCTION_ACTIONS)[number];
export const SANCTION_ACTION_FROM: Readonly<Record<SanctionAction, readonly SanctionStatus[]>> = {
  START_ANALYSIS: ['NEW'],
  REQUEST_INFO: ['NEW', 'HR_ANALYSIS'],
  SEND_CONVOCATION: ['HR_ANALYSIS'],
  RECORD_INTERVIEW: ['CONVOCATION_SENT'],
  NOTIFY_DECISION: ['HR_ANALYSIS', 'INTERVIEW_DONE'],
  CLOSE_NO_ACTION: ['NEW', 'HR_ANALYSIS', 'INFO_REQUESTED', 'CONVOCATION_SENT', 'INTERVIEW_DONE'],
};
export const SANCTION_ACTION_TO: Readonly<Record<SanctionAction, SanctionStatus>> = {
  START_ANALYSIS: 'HR_ANALYSIS',
  REQUEST_INFO: 'INFO_REQUESTED',
  SEND_CONVOCATION: 'CONVOCATION_SENT',
  RECORD_INTERVIEW: 'INTERVIEW_DONE',
  NOTIFY_DECISION: 'SANCTION_NOTIFIED',
  CLOSE_NO_ACTION: 'CLOSED_NO_ACTION',
};
export const SANCTION_ACTION_LABELS: Readonly<Record<SanctionAction, string>> = {
  START_ANALYSIS: 'Commencer l’analyse',
  REQUEST_INFO: 'Demander des compléments',
  SEND_CONVOCATION: 'Enregistrer la convocation',
  RECORD_INTERVIEW: 'Saisir le compte rendu d’entretien',
  NOTIFY_DECISION: 'Enregistrer la décision notifiée',
  CLOSE_NO_ACTION: 'Classer sans suite',
};

// ─── Manquements (liste codée éditable) ──────────────────────────────────────────────────────────

export const misconductSchema = z.object({
  code,
  label: z.string().trim().min(1).max(120),
  /** Pièces demandées au déposant pour ce manquement (affichées dans le formulaire guidé). */
  documents: z.array(z.string().trim().min(1).max(200)).max(15),
  /** Un montant est demandé (vol, écart de caisse…). */
  withAmount: z.boolean(),
  isActive: z.boolean(),
});
export type Misconduct = z.infer<typeof misconductSchema>;

export const hrSettingsSchema = z.object({
  misconducts: z
    .array(misconductSchema)
    .min(1)
    .max(60)
    .refine((list) => new Set(list.map((item) => item.code)).size === list.length, {
      error: 'Code de manquement en double.',
    }),
});
export type HrSettings = z.infer<typeof hrSettingsSchema>;

// ─── Dépôt ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Salarié concerné : strict minimum (docs/05, question E1). Aucun autre champ d'identité
 * (date de naissance, adresse, numéro de sécurité sociale…) n'est demandé.
 */
export const employeeSchema = z.object({
  firstName: z.string().trim().min(1, 'Prénom obligatoire.').max(80),
  lastName: z.string().trim().min(1, 'Nom obligatoire.').max(80),
  jobTitle: z.string().trim().min(1, 'Fonction obligatoire.').max(80),
  employeeNumber: z
    .string()
    .trim()
    .max(30)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional(),
});
export type Employee = z.infer<typeof employeeSchema>;

export const sanctionCreateSchema = z
  .object({
    /** Obligatoire sauf pour un compte magasin (son magasin est imposé par le serveur). */
    storeId: z.uuid().optional(),
    employee: employeeSchema,
    misconductCodes: z.array(code).min(1, 'Choisissez au moins un manquement.').max(10),
    factsDate: isoDate,
    findingDate: isoDate,
    amountCents: z.number().int().min(0).max(MAX_CENTS).nullable().optional(),
    description: z
      .string()
      .trim()
      .min(10, 'Décrivez les faits (10 caractères au moins).')
      .max(4000),
    seriousMisconduct: z.boolean().default(false),
    /** Écart de caisse d'origine (pré-remplissage, phase 4). */
    sourceDiscrepancyId: z.uuid().optional(),
    declarant: declarantSchema.optional(),
  })
  .refine((value) => value.findingDate >= value.factsDate, {
    error: 'La date du constat ne peut pas précéder celle des faits.',
    path: ['findingDate'],
  });
export type SanctionCreate = z.input<typeof sanctionCreateSchema>;

export const sanctionReplySchema = z.object({
  text: z.string().trim().min(1, 'Message vide.').max(4000),
  declarant: declarantSchema.optional(),
});

/** Étape du traitement RH ; les champs utiles dépendent de l'action (vérifiés par le serveur). */
export const sanctionTransitionSchema = z.object({
  action: z.enum(SANCTION_ACTIONS),
  /** Question au déposant (compléments), motif (sans suite), note. */
  message: z.string().trim().max(4000).optional(),
  convocationDate: isoDate.optional(),
  interviewDate: isoDate.optional(),
  interviewCompanion: z.string().trim().max(120).optional(),
  interviewSummary: z.string().trim().max(8000).optional(),
  proposedSanction: z.string().trim().max(300).optional(),
  decision: sanctionDecisionSchema.optional(),
  decisionDetail: z.string().trim().max(1000).optional(),
  notifiedAt: isoDate.optional(),
});
export type SanctionTransition = z.input<typeof sanctionTransitionSchema>;

export const sanctionNoteSchema = z.object({ text: z.string().trim().min(1).max(4000) });

// ─── Réponses ───────────────────────────────────────────────────────────────────────────────────

/** Statut seulement (compte magasin, docs/06 A8) : aucune donnée sur le salarié ni sur les faits. */
export const sanctionStatusItemSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  store: storeRef,
  status: sanctionStatusSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** Le magasin doit répondre (compléments demandés). */
  awaitingReply: z.boolean(),
});
export type SanctionStatusItem = z.infer<typeof sanctionStatusItemSchema>;

export const sanctionSummarySchema = sanctionStatusItemSchema.extend({
  employeeName: z.string(),
  misconductCodes: z.array(z.string()),
  factsDate: isoDate,
  seriousMisconduct: z.boolean(),
  decision: sanctionDecisionSchema.nullable(),
  anonymized: z.boolean(),
});
export type SanctionSummary = z.infer<typeof sanctionSummarySchema>;

export const sanctionDetailSchema = sanctionSummarySchema.extend({
  employee: employeeSchema.extend({ employeeNumber: z.string().nullable() }),
  findingDate: isoDate,
  amountCents: z.number().int().nullable(),
  description: z.string().nullable(),
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  viaSharedAccount: z.boolean(),
  sourceDiscrepancyId: z.uuid().nullable(),
  convocationDate: isoDate.nullable(),
  interviewDate: isoDate.nullable(),
  interviewCompanion: z.string().nullable(),
  interviewSummary: z.string().nullable(),
  proposedSanction: z.string().nullable(),
  decisionDetail: z.string().nullable(),
  notifiedAt: isoDate.nullable(),
  closureReason: z.string().nullable(),
  attachments: z.array(
    z.object({
      id: z.uuid(),
      fileName: z.string(),
      contentType: z.string(),
      size: z.number().int(),
      createdAt: z.iso.datetime(),
    }),
  ),
  /** Actions permises à l'utilisateur sur ce dossier (calculées par le serveur). */
  allowedActions: z.array(z.enum(SANCTION_ACTIONS)),
  canReply: z.boolean(),
  canUpload: z.boolean(),
});
export type SanctionDetail = z.infer<typeof sanctionDetailSchema>;

export const sanctionEventSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  createdAt: z.iso.datetime(),
  authorLabel: z.string(),
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  text: z.string().nullable(),
  status: sanctionStatusSchema.nullable(),
});
export type SanctionEvent = z.infer<typeof sanctionEventSchema>;
/** Deux routes distinctes : événements visibles du magasin, événements internes RH. */
export const sanctionEventsResponseSchema = z.object({
  scope: z.enum(['store', 'internal']),
  items: z.array(sanctionEventSchema),
});

const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
    z.array(item).max(500),
  );

export const sanctionListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  storeIds: csv(z.uuid()).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
  statuses: csv(sanctionStatusSchema).optional(),
  misconduct: code.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type SanctionListQuery = z.input<typeof sanctionListQuerySchema>;

export const sanctionListResponseSchema = z.object({
  items: z.array(sanctionSummarySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

/** Agrégats sans donnée nominative. */
export const sanctionStatsSchema = z.object({
  count: z.number().int(),
  open: z.number().int(),
  closed: z.number().int(),
  seriousMisconduct: z.number().int(),
  avgDaysToClose: z.number().int().nullable(),
  avgDaysFindingToFiling: z.number().int().nullable(),
  byStatus: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byMisconduct: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byOutcome: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byMonth: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
});
export type SanctionStats = z.infer<typeof sanctionStatsSchema>;

// ─── Alertes de délai (règles en configuration, question E2) ─────────────────────────────────────

export const ALERT_BASE_DATES = ['FACTS', 'FINDING', 'FILING', 'CONVOCATION', 'INTERVIEW'] as const;
export const alertBaseDateSchema = z.enum(ALERT_BASE_DATES);
export type AlertBaseDate = z.infer<typeof alertBaseDateSchema>;
export const ALERT_BASE_DATE_LABELS: Readonly<Record<AlertBaseDate, string>> = {
  FACTS: 'Date des faits',
  FINDING: 'Date du constat',
  FILING: 'Date du dépôt',
  CONVOCATION: 'Date de la convocation',
  INTERVIEW: 'Date de l’entretien',
};

/**
 * Règle d'alerte : « N jours après telle date, si le dossier est encore à tel stade ». Aucune
 * règle n'est livrée : elles sont saisies une fois validées par la RH et le juridique (E2).
 */
export const alertRuleSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{2,40}$/, 'Identifiant : minuscules, chiffres et tirets.'),
  label: z.string().trim().min(1).max(200),
  baseDate: alertBaseDateSchema,
  days: z.number().int().min(0).max(3650),
  whileStatuses: z.array(sanctionStatusSchema).min(1),
  /** Source de la règle (texte, validation), pour la traçabilité. */
  source: z.string().trim().min(1, 'Indiquez qui a validé la règle.').max(300),
  isActive: z.boolean(),
});
export type AlertRule = z.infer<typeof alertRuleSchema>;

export const hrComplianceSettingsSchema = z.object({
  alertRules: z
    .array(alertRuleSchema)
    .max(30)
    .refine((list) => new Set(list.map((rule) => rule.id)).size === list.length, {
      error: 'Identifiant de règle en double.',
    }),
  /** Heure (Paris) à partir de laquelle la vérification quotidienne s'exécute. */
  alertHour: z.number().int().min(0).max(23),
  /** Conservation après clôture, en mois ; null : aucune purge tant que la durée n'est pas fixée (E1). */
  sanctionRetentionMonths: z.number().int().min(1).max(600).nullable(),
  inspectionRetentionMonths: z.number().int().min(1).max(600).nullable(),
  /** Destinataires des mails (sans donnée sensible : numéro et lien). */
  notify: z.object({
    hrService: z.boolean(),
    hrOfficer: z.boolean(),
    store: z.boolean(),
    regionalManager: z.boolean(),
    regionalDirector: z.boolean(),
  }),
  /** Boîtes du service RH par entité. */
  hrMailboxes: z.array(
    z.object({ legalEntityId: z.uuid(), recipients: z.array(z.email()).max(10) }),
  ),
});
export type HrComplianceSettings = z.infer<typeof hrComplianceSettingsSchema>;

// ─── Inspection du travail ───────────────────────────────────────────────────────────────────────

export const INSPECTION_STATUSES = ['DECLARED', 'IN_FOLLOW_UP', 'CLOSED'] as const;
export const inspectionStatusSchema = z.enum(INSPECTION_STATUSES);
export type InspectionStatus = z.infer<typeof inspectionStatusSchema>;
export const INSPECTION_STATUS_LABELS: Readonly<Record<InspectionStatus, string>> = {
  DECLARED: 'Déclarée',
  IN_FOLLOW_UP: 'En suivi RH',
  CLOSED: 'Close',
};

export const inspectionCreateSchema = z.object({
  storeId: z.uuid().optional(),
  visitDate: isoDate,
  visitTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure au format HH:MM.'),
  inspectorName: z.string().trim().min(1, 'Nom de l’inspecteur obligatoire.').max(120),
  comment: z.string().trim().min(5, 'Le commentaire est obligatoire.').max(4000),
  declarant: declarantSchema.optional(),
});

export const inspectionFollowUpSchema = z.object({
  status: z.enum(['IN_FOLLOW_UP', 'CLOSED']),
  text: z.string().trim().min(1, 'Décrivez la suite donnée.').max(4000),
});

export const inspectionSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  store: storeRef,
  visitDate: isoDate,
  visitTime: z.string(),
  inspectorName: z.string(),
  comment: z.string(),
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  viaSharedAccount: z.boolean(),
  status: inspectionStatusSchema,
  followUps: z.array(
    z.object({
      id: z.uuid(),
      status: inspectionStatusSchema,
      text: z.string(),
      author: z.string(),
      createdAt: z.iso.datetime(),
    }),
  ),
  createdAt: z.iso.datetime(),
});
export type InspectionDto = z.infer<typeof inspectionSchema>;

export const receiptSchema = z.object({ id: z.uuid(), number: z.string() });

/** Paramètres RH (administrateur) : manquements, règles d'alerte, conservation, destinataires. */
export const hrAdminSettingsSchema = z.object({
  misconducts: hrSettingsSchema.shape.misconducts,
  compliance: hrComplianceSettingsSchema,
});
export type HrAdminSettings = z.infer<typeof hrAdminSettingsSchema>;

/** Exercice des droits : identification d'un salarié cité dans des dossiers. */
export const personCriteriaSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  employeeNumber: z.string().trim().max(30).nullable().optional(),
});
