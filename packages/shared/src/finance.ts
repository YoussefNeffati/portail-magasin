import { z } from 'zod';
import { declarantSchema } from './declarant.js';
import { ratioBasisPoints } from './money.js';
import { bannerSchema } from './referentials.js';

// ─── Montants ───────────────────────────────────────────────────────────────────────────────────

/** Centimes entiers, signés ou non. */
const MAX_CENTS = 100_000_000_00;
const positiveCents = z.number().int().min(1, 'Montant obligatoire.').max(MAX_CENTS);
const signedCents = z
  .number()
  .int()
  .min(-MAX_CENTS)
  .max(MAX_CENTS)
  .refine((value) => value !== 0, 'Le montant ne peut pas être nul.');
const isoDate = z.iso.date();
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

// ─── Écarts de caisse ───────────────────────────────────────────────────────────────────────────

export const DISCREPANCY_REASONS = [
  'CASH_JUSTIFIED',
  'CASH_TO_JUSTIFY',
  'SMART_SAFE_JUSTIFIED',
] as const;
export const discrepancyReasonSchema = z.enum(DISCREPANCY_REASONS);
export type DiscrepancyReason = z.infer<typeof discrepancyReasonSchema>;
export const DISCREPANCY_REASON_LABELS: Readonly<Record<DiscrepancyReason, string>> = {
  CASH_JUSTIFIED: 'Écart de caisse justifié',
  CASH_TO_JUSTIFY: 'Écart d’espèces à justifier',
  SMART_SAFE_JUSTIFIED: 'Écart coffre intelligent justifié',
};

/** Pièces jointes d'un écart : 2 au plus, 3 Mo chacune, PDF ou image (vérifié par le serveur). */
export const DISCREPANCY_MAX_ATTACHMENTS = 2;
export const DISCREPANCY_MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;

export const discrepancyFileSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  /** Contenu en base64 (le corps JSON reste borné par le serveur). */
  contentBase64: z
    .string()
    .max(
      Math.ceil((DISCREPANCY_MAX_ATTACHMENT_BYTES * 4) / 3) + 8,
      'Fichier trop volumineux (3 Mo au maximum).',
    ),
});

export const discrepancyCreateSchema = z.object({
  /** Obligatoire sauf pour un compte magasin (son magasin est imposé par le serveur). */
  storeId: z.uuid().optional(),
  date: isoDate,
  amountCents: signedCents,
  reason: discrepancyReasonSchema,
  comment: optionalText(2000),
  attachments: z
    .array(discrepancyFileSchema)
    .max(DISCREPANCY_MAX_ATTACHMENTS, 'Deux pièces jointes au maximum.')
    .default([]),
  declarant: declarantSchema.optional(),
});
export type DiscrepancyCreate = z.input<typeof discrepancyCreateSchema>;

export const discrepancySchema = z.object({
  id: z.uuid(),
  number: z.string(),
  store: storeRef,
  date: isoDate,
  amountCents: z.number().int(),
  reason: discrepancyReasonSchema,
  comment: z.string().nullable(),
  declarantName: z.string().nullable(),
  declarantRole: z.string().nullable(),
  viaSharedAccount: z.boolean(),
  recipients: z.array(z.string()),
  copies: z.array(z.string()),
  mailStatus: z.enum(['PENDING', 'SENDING', 'SENT', 'FAILED']),
  attachments: z.array(
    z.object({
      id: z.uuid(),
      fileName: z.string(),
      contentType: z.string(),
      size: z.number().int(),
    }),
  ),
  createdAt: z.iso.datetime(),
});
export type DiscrepancyDto = z.infer<typeof discrepancySchema>;

/** Réponse au magasin : un accusé de réception, pas de suivi (docs/04). */
export const discrepancyReceiptSchema = z.object({
  id: z.uuid(),
  number: z.string(),
  recipients: z.array(z.string()),
  copies: z.array(z.string()),
});

const csv = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value),
    z.array(item).max(500),
  );

export const DISCREPANCY_SORTS = ['date', 'amount', 'store', 'createdAt'] as const;
export const discrepancyListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  storeIds: csv(z.uuid()).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
  reason: discrepancyReasonSchema.optional(),
  sign: z.enum(['positive', 'negative']).optional(),
  sort: z.enum(DISCREPANCY_SORTS).default('date'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type DiscrepancyListQuery = z.input<typeof discrepancyListQuerySchema>;

export const discrepancyListResponseSchema = z.object({
  items: z.array(discrepancySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  /** Somme signée des montants de toute la sélection (pas seulement de la page). */
  totalCents: z.number().int(),
});

const statRow = z.object({
  key: z.string(),
  label: z.string(),
  count: z.number().int(),
  totalCents: z.number().int(),
  positiveCents: z.number().int(),
  negativeCents: z.number().int(),
});
export type DiscrepancyStatRow = z.infer<typeof statRow>;

export const discrepancyStatsSchema = z.object({
  count: z.number().int(),
  totalCents: z.number().int(),
  positiveCents: z.number().int(),
  negativeCents: z.number().int(),
  byStore: z.array(statRow),
  byManager: z.array(statRow),
  byDirector: z.array(statRow),
  byReason: z.array(statRow),
  byMonth: z.array(statRow),
});
export type DiscrepancyStats = z.infer<typeof discrepancyStatsSchema>;

/**
 * Contrat de pré-remplissage d'une demande de sanction RH depuis un écart (phase 5 : le
 * formulaire RH consommera ce contenu ; rien n'est créé côté RH ici).
 */
export const sanctionPrefillSchema = z.object({
  source: z.object({ type: z.literal('CASH_DISCREPANCY'), id: z.uuid(), number: z.string() }),
  storeId: z.uuid(),
  factsDate: isoDate,
  category: z.literal('CASH_DISCREPANCY'),
  summary: z.string(),
  amountCents: z.number().int(),
});
export type SanctionPrefill = z.infer<typeof sanctionPrefillSchema>;

export const discrepancySettingsSchema = z.object({
  /** Par entité juridique (F2) : destinataires du service Flux financier et boîte d'envoi. */
  entities: z.array(
    z.object({
      legalEntityId: z.uuid(),
      recipients: z.array(z.email()).max(10),
      /** Boîte d'envoi ; vide : l'adresse sans réponse. */
      sender: z.email().nullable(),
    }),
  ),
  /** Copie au MR et au DR du magasin (adresses de l'organigramme). */
  copyRegionalManagers: z.boolean(),
});
export type DiscrepancySettings = z.infer<typeof discrepancySettingsSchema>;

// ─── Fonds de coffre ────────────────────────────────────────────────────────────────────────────

export const SAFE_FUND_MOVEMENT_TYPES = [
  'CHANGE_ORDER',
  'SCO_EMPTYING',
  'FDC_EMPTYING',
  'DISCREPANCY',
  'THEFT',
] as const;
export const safeFundMovementTypeSchema = z.enum(SAFE_FUND_MOVEMENT_TYPES);
export type SafeFundMovementType = z.infer<typeof safeFundMovementTypeSchema>;
export const SAFE_FUND_MOVEMENT_LABELS: Readonly<Record<SafeFundMovementType, string>> = {
  CHANGE_ORDER: 'Augmentation – commande de monnaie',
  SCO_EMPTYING: 'Diminution – vidage SCO',
  FDC_EMPTYING: 'Diminution – vidage FDC',
  DISCREPANCY: 'Diminution – écarts',
  THEFT: 'Diminution – vol',
};
/** Sens d'un mouvement : seule la commande de monnaie augmente le fonds. */
export const SAFE_FUND_MOVEMENT_SIGN: Readonly<Record<SafeFundMovementType, 1 | -1>> = {
  CHANGE_ORDER: 1,
  SCO_EMPTYING: -1,
  FDC_EMPTYING: -1,
  DISCREPANCY: -1,
  THEFT: -1,
};

export const safeFundReferenceInputSchema = z.object({
  storeId: z.uuid(),
  year: z.number().int().min(2000).max(2100),
  referenceCents: z.number().int().min(0).max(MAX_CENTS),
});

export const safeFundMovementInputSchema = z.object({
  date: isoDate,
  type: safeFundMovementTypeSchema,
  /** Toujours positif : le sens vient du type de mouvement. */
  amountCents: positiveCents,
  comment: optionalText(1000),
});

export const safeFundSummarySchema = z.object({
  id: z.uuid(),
  store: storeRef,
  year: z.number().int(),
  referenceCents: z.number().int(),
  /** Champs calculés par le serveur ; absents de la vue magasin (fonds de référence seulement). */
  currentCents: z.number().int().optional(),
  gapCents: z.number().int().optional(),
  movementCount: z.number().int().optional(),
  archivedAt: z.iso.datetime().nullable(),
});
export type SafeFundSummary = z.infer<typeof safeFundSummarySchema>;

export const safeFundDetailSchema = safeFundSummarySchema.extend({
  movements: z
    .array(
      z.object({
        id: z.uuid(),
        date: isoDate,
        type: safeFundMovementTypeSchema,
        amountCents: z.number().int(),
        signedCents: z.number().int(),
        comment: z.string().nullable(),
        author: z.string(),
        createdAt: z.iso.datetime(),
      }),
    )
    .optional(),
});
export type SafeFundDetail = z.infer<typeof safeFundDetailSchema>;

export const safeFundListQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  q: z.string().trim().max(100).optional(),
  storeIds: csv(z.uuid()).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
});

// ─── Audit de magasin ───────────────────────────────────────────────────────────────────────────

export const AUDIT_ITEM_TYPES = ['COMPLIANCE', 'YES_NO', 'CHOICE', 'AMOUNT', 'TEXT'] as const;
export const auditItemTypeSchema = z.enum(AUDIT_ITEM_TYPES);
export type AuditItemType = z.infer<typeof auditItemTypeSchema>;
export const AUDIT_ITEM_TYPE_LABELS: Readonly<Record<AuditItemType, string>> = {
  COMPLIANCE: 'Conforme / non conforme / N/A',
  YES_NO: 'Oui / non',
  CHOICE: 'Choix',
  AMOUNT: 'Montant',
  TEXT: 'Texte',
};

const itemKey = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9-]{0,59}$/, 'Identifiant : minuscules, chiffres et tirets.');

export const auditItemSchema = z
  .object({
    /** Identifiant stable d'une version à l'autre (statistiques des non-conformités). */
    key: itemKey,
    label: z.string().trim().min(1).max(300),
    type: auditItemTypeSchema,
    critical: z.boolean().default(false),
    /** Choix proposés (type CHOICE). */
    options: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    /**
     * Valeur attendue : « YES » ou « NO » (oui/non), une option (choix) ; un item sans valeur
     * attendue n'entre pas dans le score (sauf conforme / non conforme).
     */
    expected: z.string().trim().max(100).nullable().default(null),
    /** Montant attendu et tolérance, en centimes (type AMOUNT). */
    expectedCents: z.number().int().min(-MAX_CENTS).max(MAX_CENTS).nullable().default(null),
    toleranceCents: z.number().int().min(0).max(MAX_CENTS).default(0),
    help: z.string().trim().max(500).nullable().default(null),
  })
  .superRefine((item, context) => {
    if (item.type === 'CHOICE' && item.options.length < 2)
      context.addIssue({ code: 'custom', path: ['options'], message: 'Deux choix au moins.' });
    if (item.type === 'CHOICE' && item.expected && !item.options.includes(item.expected))
      context.addIssue({
        code: 'custom',
        path: ['expected'],
        message: 'Valeur attendue absente des choix.',
      });
    if (item.type === 'YES_NO' && item.expected && !['YES', 'NO'].includes(item.expected))
      context.addIssue({
        code: 'custom',
        path: ['expected'],
        message: 'Valeur attendue : YES ou NO.',
      });
    if (
      item.critical &&
      (item.type === 'TEXT' ||
        (item.type !== 'COMPLIANCE' && !item.expected && item.expectedCents === null))
    )
      context.addIssue({
        code: 'custom',
        path: ['critical'],
        message: 'Un item critique doit pouvoir être non conforme.',
      });
  });
export type AuditItem = z.output<typeof auditItemSchema>;

export const auditSectionSchema = z.object({
  key: itemKey,
  title: z.string().trim().min(1).max(200),
  items: z.array(auditItemSchema).min(1).max(100),
});
export type AuditSection = z.output<typeof auditSectionSchema>;

export const auditModelInputSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    sections: z.array(auditSectionSchema).min(1).max(30),
  })
  .superRefine((model, context) => {
    const keys = new Set<string>();
    model.sections.forEach((section, sectionIndex) => {
      section.items.forEach((item, itemIndex) => {
        if (keys.has(item.key))
          context.addIssue({
            code: 'custom',
            path: ['sections', sectionIndex, 'items', itemIndex, 'key'],
            message: 'Identifiant d’item en double.',
          });
        keys.add(item.key);
      });
    });
  });
export type AuditModelInput = z.input<typeof auditModelInputSchema>;
export type AuditModelContent = z.output<typeof auditModelInputSchema>;

export const auditModelSchema = z.object({
  id: z.uuid(),
  version: z.number().int(),
  name: z.string(),
  sections: z.array(auditSectionSchema),
  createdAt: z.iso.datetime(),
  createdBy: z.string(),
  isCurrent: z.boolean(),
});
export type AuditModelDto = z.infer<typeof auditModelSchema>;

export const AUDIT_LEVELS = ['SATISFACTORY', 'TO_IMPROVE', 'UNSATISFACTORY'] as const;
export const auditLevelSchema = z.enum(AUDIT_LEVELS);
export type AuditLevel = z.infer<typeof auditLevelSchema>;
export const AUDIT_LEVEL_LABELS: Readonly<Record<AuditLevel, string>> = {
  SATISFACTORY: 'Satisfaisant',
  TO_IMPROVE: 'À améliorer',
  UNSATISFACTORY: 'Non satisfaisant',
};

/** Seuils en points de base (90 % = 9 000) : « Satisfaisant » à partir de satisfactoryMin. */
export const auditThresholdsSchema = z
  .object({
    satisfactoryMinBp: z.number().int().min(0).max(10_000),
    toImproveMinBp: z.number().int().min(0).max(10_000),
  })
  .refine((value) => value.toImproveMinBp <= value.satisfactoryMinBp, {
    error: 'Le seuil « À améliorer » doit être inférieur au seuil « Satisfaisant ».',
    path: ['toImproveMinBp'],
  });
export type AuditThresholds = z.infer<typeof auditThresholdsSchema>;

/** Réponse à un item : selon le type, une valeur texte ou un montant en centimes. */
export const auditAnswerSchema = z.object({
  /** COMPLIANT | NON_COMPLIANT | NA ; YES | NO ; une option ; texte libre. */
  value: z.string().trim().max(2000).nullable().default(null),
  amountCents: z.number().int().min(-MAX_CENTS).max(MAX_CENTS).nullable().default(null),
  comment: z.string().trim().max(1000).nullable().default(null),
});
export type AuditAnswer = z.output<typeof auditAnswerSchema>;
export const auditAnswersSchema = z.record(itemKey, auditAnswerSchema);
export type AuditAnswers = z.output<typeof auditAnswersSchema>;

export type ItemOutcome = 'COMPLIANT' | 'NON_COMPLIANT' | 'NOT_SCORED' | 'MISSING';

/** Résultat d'un item, selon son type et la valeur attendue (calcul partagé front / serveur). */
export function itemOutcome(item: AuditItem, answer: AuditAnswer | undefined): ItemOutcome {
  if (item.type === 'TEXT') return 'NOT_SCORED';
  if (item.type === 'AMOUNT') {
    if (answer?.amountCents === null || answer?.amountCents === undefined) return 'MISSING';
    if (item.expectedCents === null) return 'NOT_SCORED';
    return Math.abs(answer.amountCents - item.expectedCents) <= item.toleranceCents
      ? 'COMPLIANT'
      : 'NON_COMPLIANT';
  }
  const value = answer?.value ?? null;
  if (value === null || value === '') return 'MISSING';
  if (item.type === 'COMPLIANCE') {
    if (value === 'NA') return 'NOT_SCORED';
    return value === 'COMPLIANT' ? 'COMPLIANT' : 'NON_COMPLIANT';
  }
  if (!item.expected) return 'NOT_SCORED';
  return value === item.expected ? 'COMPLIANT' : 'NON_COMPLIANT';
}

export interface AuditScore {
  compliant: number;
  nonCompliant: number;
  missing: number;
  scoreBp: number | null;
  criticalFailures: string[];
  level: AuditLevel | null;
}

/**
 * Score = conformes / (conformes + non conformes), en points de base, arrondi entier ; niveau
 * selon les seuils ; un item critique non conforme interdit « Satisfaisant » (docs/04).
 */
export function computeAuditScore(
  sections: readonly AuditSection[],
  answers: AuditAnswers,
  thresholds: AuditThresholds,
): AuditScore {
  let compliant = 0;
  let nonCompliant = 0;
  let missing = 0;
  const criticalFailures: string[] = [];
  for (const item of sections.flatMap((section) => section.items)) {
    const outcome = itemOutcome(item, answers[item.key]);
    if (outcome === 'COMPLIANT') compliant += 1;
    if (outcome === 'MISSING') missing += 1;
    if (outcome === 'NON_COMPLIANT') {
      nonCompliant += 1;
      if (item.critical) criticalFailures.push(item.key);
    }
  }
  const total = compliant + nonCompliant;
  const scoreBp = ratioBasisPoints(compliant, total);
  let level: AuditLevel | null = null;
  if (scoreBp !== null) {
    level =
      scoreBp >= thresholds.satisfactoryMinBp
        ? 'SATISFACTORY'
        : scoreBp >= thresholds.toImproveMinBp
          ? 'TO_IMPROVE'
          : 'UNSATISFACTORY';
    if (level === 'SATISFACTORY' && criticalFailures.length > 0) level = 'TO_IMPROVE';
  }
  return { compliant, nonCompliant, missing, scoreBp, criticalFailures, level };
}

export const ACTION_PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const actionPrioritySchema = z.enum(ACTION_PRIORITIES);
export type ActionPriority = z.infer<typeof actionPrioritySchema>;
export const ACTION_PRIORITY_LABELS: Readonly<Record<ActionPriority, string>> = {
  HIGH: 'Haute',
  MEDIUM: 'Moyenne',
  LOW: 'Basse',
};

export const ACTION_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE', 'ABANDONED'] as const;
export const actionStatusSchema = z.enum(ACTION_STATUSES);
export type ActionStatus = z.infer<typeof actionStatusSchema>;
export const ACTION_STATUS_LABELS: Readonly<Record<ActionStatus, string>> = {
  TODO: 'À faire',
  IN_PROGRESS: 'En cours',
  DONE: 'Réalisée',
  ABANDONED: 'Abandonnée',
};
export const OPEN_ACTION_STATUSES: readonly ActionStatus[] = ['TODO', 'IN_PROGRESS'];

/** Retard : échéance dépassée (strictement avant aujourd'hui) et action encore ouverte. */
export function isActionOverdue(dueDate: string, status: ActionStatus, today: string): boolean {
  return OPEN_ACTION_STATUSES.includes(status) && dueDate < today;
}

export const actionPlanInputSchema = z.object({
  action: z.string().trim().min(1, 'Décrivez l’action.').max(1000),
  itemKey: itemKey.nullable().default(null),
  priority: actionPrioritySchema,
  dueDate: isoDate,
  owner: z.string().trim().min(1, 'Indiquez le responsable.').max(200),
});
export const actionPlanUpdateSchema = z.object({
  status: actionStatusSchema.optional(),
  priority: actionPrioritySchema.optional(),
  dueDate: isoDate.optional(),
  owner: z.string().trim().min(1).max(200).optional(),
  action: z.string().trim().min(1).max(1000).optional(),
});

export const actionPlanSchema = z.object({
  id: z.uuid(),
  action: z.string(),
  itemKey: z.string().nullable(),
  priority: actionPrioritySchema,
  dueDate: isoDate,
  owner: z.string(),
  status: actionStatusSchema,
  overdue: z.boolean(),
  updatedAt: z.iso.datetime(),
});
export type ActionPlanDto = z.infer<typeof actionPlanSchema>;

export const financeAuditCreateSchema = z.object({
  storeId: z.uuid(),
  auditDate: isoDate,
});
export const financeAuditDraftSchema = z.object({
  answers: auditAnswersSchema,
  generalComment: z.string().trim().max(4000).nullable().optional(),
});

export const FINANCE_AUDIT_STATUSES = ['DRAFT', 'VALIDATED'] as const;
export const financeAuditStatusSchema = z.enum(FINANCE_AUDIT_STATUSES);

export const financeAuditSummarySchema = z.object({
  id: z.uuid(),
  number: z.string(),
  store: storeRef,
  auditDate: isoDate,
  auditor: z.string(),
  status: financeAuditStatusSchema,
  modelName: z.string(),
  modelVersion: z.number().int(),
  scoreBp: z.number().int().nullable(),
  level: auditLevelSchema.nullable(),
  criticalFailures: z.number().int(),
  openActions: z.number().int().optional(),
  overdueActions: z.number().int().optional(),
  validatedAt: z.iso.datetime().nullable(),
});
export type FinanceAuditSummary = z.infer<typeof financeAuditSummarySchema>;

export const financeAuditDetailSchema = financeAuditSummarySchema.extend({
  /** Copie du modèle au moment de l'audit : les modifications ultérieures ne la changent pas. */
  sections: z.array(auditSectionSchema),
  answers: auditAnswersSchema,
  thresholds: auditThresholdsSchema,
  generalComment: z.string().nullable(),
  compliant: z.number().int(),
  nonCompliant: z.number().int(),
  criticalItems: z.array(z.string()),
  /** Absent pour un magasin quand la configuration réserve les plans d'action au siège. */
  actionPlans: z.array(actionPlanSchema).optional(),
  canEdit: z.boolean(),
});
export type FinanceAuditDetail = z.infer<typeof financeAuditDetailSchema>;

export const financeAuditListQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  storeIds: csv(z.uuid()).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
  status: financeAuditStatusSchema.optional(),
  level: auditLevelSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type FinanceAuditListQuery = z.input<typeof financeAuditListQuerySchema>;

export const financeAuditListResponseSchema = z.object({
  items: z.array(financeAuditSummarySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});

export const financeAuditStatsSchema = z.object({
  count: z.number().int(),
  averageScoreBp: z.number().int().nullable(),
  byLevel: z.array(z.object({ key: z.string(), label: z.string(), count: z.number().int() })),
  byGroup: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      count: z.number().int(),
      averageScoreBp: z.number().int().nullable(),
    }),
  ),
  topNonCompliant: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      count: z.number().int(),
      critical: z.boolean(),
    }),
  ),
  overdueActions: z.array(
    z.object({
      id: z.uuid(),
      auditId: z.uuid(),
      auditNumber: z.string(),
      store: z.string(),
      action: z.string(),
      owner: z.string(),
      priority: actionPrioritySchema,
      dueDate: isoDate,
    }),
  ),
});
export type FinanceAuditStats = z.infer<typeof financeAuditStatsSchema>;

export const auditSettingsSchema = z.object({
  thresholds: auditThresholdsSchema,
  /** Le magasin voit-il les plans d'action de ses audits ? (défaut prudent : non). */
  storeSeesActionPlans: z.boolean(),
});
export type AuditSettings = z.infer<typeof auditSettingsSchema>;

/** Paramètres du flux financier (administrateur). */
export const financeSettingsSchema = z.object({
  discrepancy: discrepancySettingsSchema,
  audit: auditSettingsSchema,
});
export type FinanceSettings = z.infer<typeof financeSettingsSchema>;
