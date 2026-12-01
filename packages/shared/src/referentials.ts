import { z } from 'zod';

const text = (max: number) => z.string().trim().min(1, 'Champ obligatoire.').max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable()
    .optional();
const optionalEmail = z
  .union([z.literal(''), z.email('Adresse e-mail invalide.').max(254)])
  .transform((value) => (value === '' ? null : value.toLowerCase()))
  .nullable()
  .optional();

export const BANNERS = ['FRANPRIX', 'MONOP'] as const;
export const bannerSchema = z.enum(BANNERS);
export type Banner = z.infer<typeof bannerSchema>;
export const BANNER_LABELS: Readonly<Record<Banner, string>> = {
  FRANPRIX: 'Franprix',
  MONOP: 'Monop’',
};

export const PERSON_ROLES_ORG = [
  'REGIONAL_MANAGER',
  'REGIONAL_DIRECTOR',
  'HR_OFFICER',
  'HEADQUARTERS',
] as const;
export const personRoleSchema = z.enum(PERSON_ROLES_ORG);
export type PersonRole = z.infer<typeof personRoleSchema>;
export const PERSON_ROLE_LABELS: Readonly<Record<PersonRole, string>> = {
  REGIONAL_MANAGER: 'MR',
  REGIONAL_DIRECTOR: 'DR / directeur d’exploitation',
  HR_OFFICER: 'Chargé(e) RH',
  HEADQUARTERS: 'Siège',
};

export const PROVIDER_SERVICES = ['TECHNICAL', 'IT'] as const;
export const providerServiceSchema = z.enum(PROVIDER_SERVICES);
export type ProviderService = z.infer<typeof providerServiceSchema>;
export const PROVIDER_SERVICE_LABELS: Readonly<Record<ProviderService, string>> = {
  TECHNICAL: 'Technique',
  IT: 'Informatique',
};

export const EQUIPMENT_CONDITIONS = ['IN_SERVICE', 'FAULTY', 'OUT_OF_SERVICE', 'REMOVED'] as const;
export const equipmentConditionSchema = z.enum(EQUIPMENT_CONDITIONS);
export type EquipmentCondition = z.infer<typeof equipmentConditionSchema>;
export const EQUIPMENT_CONDITION_LABELS: Readonly<Record<EquipmentCondition, string>> = {
  IN_SERVICE: 'En service',
  FAULTY: 'En panne',
  OUT_OF_SERVICE: 'Hors service',
  REMOVED: 'Retiré',
};

const personRef = z
  .object({ id: z.uuid(), firstName: z.string(), lastName: z.string() })
  .nullable();

// ─── Magasins ───────────────────────────────────────────────────────────────────────────────────

export const storeInputSchema = z.object({
  gescode: z
    .string()
    .trim()
    .regex(/^\d{1,10}$/, 'Le Gescode est un code numérique.'),
  name: text(120),
  tradeName: optionalText(120),
  banner: bannerSchema,
  legalEntityId: z.uuid(),
  addressLine: optionalText(200),
  postalCode: optionalText(10),
  city: optionalText(100),
  phone: optionalText(30),
  email: optionalEmail,
  openingHours: optionalText(500),
  regionalManagerId: z.uuid().nullable().optional(),
  hrOfficerId: z.uuid().nullable().optional(),
  mutualInsuranceScheme: optionalText(120),
  collectiveAgreement: optionalText(120),
});
export type StoreInput = z.input<typeof storeInputSchema>;
export const storeUpdateSchema = storeInputSchema.partial().omit({ gescode: true });

export const storeDetailSchema = z.object({
  id: z.uuid(),
  gescode: z.string(),
  name: z.string(),
  tradeName: z.string().nullable(),
  banner: bannerSchema,
  legalEntityId: z.uuid(),
  addressLine: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  openingHours: z.string().nullable(),
  regionalManager: personRef,
  regionalDirector: personRef,
  hrOfficer: personRef,
  mutualInsuranceScheme: z.string().nullable(),
  collectiveAgreement: z.string().nullable(),
  isActive: z.boolean(),
  deactivatedAt: z.iso.datetime().nullable(),
  deactivationReason: z.string().nullable(),
});
export type StoreDetail = z.infer<typeof storeDetailSchema>;

export const storeListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  banner: bannerSchema.optional(),
  regionalManagerId: z.uuid().optional(),
  regionalDirectorId: z.uuid().optional(),
  legalEntityId: z.uuid().optional(),
  status: z.enum(['active', 'inactive', 'all']).default('all'),
  limit: z.coerce.number().int().min(1).max(500).default(500),
});
export type StoreListQuery = z.input<typeof storeListQuerySchema>;

export const storeDeactivationSchema = z.object({
  reason: text(300),
});

// ─── Organigramme ───────────────────────────────────────────────────────────────────────────────

export const personInputSchema = z.object({
  firstName: text(80),
  lastName: text(80),
  role: personRoleSchema,
  jobTitle: optionalText(120),
  email: optionalEmail,
  phone: optionalText(30),
  banner: bannerSchema.nullable().optional(),
  legalEntityId: z.uuid().nullable().optional(),
  managerId: z.uuid().nullable().optional(),
});
export type PersonInput = z.input<typeof personInputSchema>;
export const personUpdateSchema = personInputSchema.partial();

export const personSchema = z.object({
  id: z.uuid(),
  firstName: z.string(),
  lastName: z.string(),
  role: personRoleSchema,
  jobTitle: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  banner: bannerSchema.nullable(),
  legalEntityId: z.uuid().nullable(),
  manager: personRef,
  isActive: z.boolean(),
  /** Magasins suivis (MR) ou des MR suivis (DR), selon le rôle. */
  storeIds: z.array(z.uuid()),
  reportIds: z.array(z.uuid()),
  hasAccount: z.boolean(),
});
export type PersonDto = z.infer<typeof personSchema>;

export const personListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: personRoleSchema.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active'),
});

export const managedStoresSchema = z.object({ storeIds: z.array(z.uuid()).max(500) });

// ─── Prestataires ───────────────────────────────────────────────────────────────────────────────

export const providerContactInputSchema = z.object({
  name: text(120),
  role: optionalText(120),
  email: optionalEmail,
  phone: optionalText(30),
  legalEntityId: z.uuid().nullable().optional(),
});

export const providerDispatchEmailInputSchema = z.object({
  email: z
    .email('Adresse e-mail invalide.')
    .max(254)
    .transform((value) => value.toLowerCase()),
  legalEntityId: z.uuid().nullable().optional(),
});

export const providerInputSchema = z.object({
  name: text(160),
  service: providerServiceSchema,
  specialties: z.array(z.string().trim().min(1).max(80)).max(30).default([]),
  phone: optionalText(30),
  notes: optionalText(2000),
  /** Vide = partagé entre les entités (hypothèse B6). */
  legalEntityId: z.uuid().nullable().optional(),
  contacts: z.array(providerContactInputSchema).max(50).default([]),
  dispatchEmails: z.array(providerDispatchEmailInputSchema).max(20).default([]),
});
export type ProviderInput = z.input<typeof providerInputSchema>;

export const providerSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  service: providerServiceSchema,
  specialties: z.array(z.string()),
  phone: z.string().nullable(),
  notes: z.string().nullable(),
  legalEntityId: z.uuid().nullable(),
  isActive: z.boolean(),
  contacts: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      role: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      legalEntityId: z.uuid().nullable(),
    }),
  ),
  dispatchEmails: z.array(
    z.object({ id: z.uuid(), email: z.string(), legalEntityId: z.uuid().nullable() }),
  ),
});
export type ProviderDto = z.infer<typeof providerSchema>;

export const PROVIDER_SORTS = ['name', 'service', 'specialties', 'status'] as const;
export const providerListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  service: providerServiceSchema.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('active'),
  sort: z.enum(PROVIDER_SORTS).default('name'),
  order: z.enum(['asc', 'desc']).default('asc'),
});

// ─── Inventaire ─────────────────────────────────────────────────────────────────────────────────

const optionalDate = z
  .union([z.literal(''), z.iso.date()])
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

export const equipmentInputSchema = z.object({
  storeId: z.uuid(),
  type: text(80),
  brand: optionalText(80),
  model: optionalText(80),
  serialNumber: optionalText(80),
  condition: equipmentConditionSchema.default('IN_SERVICE'),
  location: optionalText(120),
  installedAt: optionalDate,
  warrantyEndsAt: optionalDate,
  notes: optionalText(2000),
});
export type EquipmentInput = z.input<typeof equipmentInputSchema>;
export const equipmentUpdateSchema = equipmentInputSchema.partial().omit({ storeId: true });

export const equipmentSchema = z.object({
  id: z.uuid(),
  storeId: z.uuid(),
  storeGescode: z.string(),
  storeName: z.string(),
  type: z.string(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  serialNumber: z.string().nullable(),
  condition: equipmentConditionSchema,
  location: z.string().nullable(),
  installedAt: z.iso.date().nullable(),
  warrantyEndsAt: z.iso.date().nullable(),
  notes: z.string().nullable(),
});
export type EquipmentDto = z.infer<typeof equipmentSchema>;

export const equipmentListQuerySchema = z.object({
  storeId: z.uuid().optional(),
  condition: equipmentConditionSchema.optional(),
  q: z.string().trim().max(100).optional(),
});

// ─── Import / export ────────────────────────────────────────────────────────────────────────────

export const IMPORT_KINDS = [
  'stores',
  'people',
  'providers',
  'equipment',
  'safe-funds',
  'users',
] as const;
export const importKindSchema = z.enum(IMPORT_KINDS);
export type ImportKindKey = z.infer<typeof importKindSchema>;
export const IMPORT_KIND_LABELS: Readonly<Record<ImportKindKey, string>> = {
  stores: 'Magasins',
  people: 'Organigramme',
  providers: 'Prestataires',
  equipment: 'Inventaire du matériel',
  'safe-funds': 'Fonds de coffre (montants de référence)',
  users: 'Comptes utilisateurs',
};

export const importRowSchema = z.object({
  line: z.number().int(),
  action: z.enum(['create', 'update']).nullable(),
  label: z.string(),
  errors: z.array(z.object({ column: z.string().nullable(), message: z.string() })),
});
export type ImportRow = z.infer<typeof importRowSchema>;

export const importPreviewSchema = z.object({
  id: z.uuid(),
  kind: importKindSchema,
  fileName: z.string(),
  status: z.enum(['PREVIEWED', 'APPLIED']),
  /** Erreurs qui portent sur le fichier entier (en-têtes manquants, fichier vide…). */
  fileErrors: z.array(z.string()),
  total: z.number().int(),
  errorCount: z.number().int(),
  rows: z.array(importRowSchema),
});
export type ImportPreview = z.infer<typeof importPreviewSchema>;

export const importResultSchema = z.object({
  created: z.number().int(),
  updated: z.number().int(),
  /** Suites à donner après l'import (liens d'activation non envoyés, codes magasin à générer). */
  notices: z.array(z.string()).optional(),
});

export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
