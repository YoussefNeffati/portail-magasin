import {
  parseEurosToCents,
  BANNER_LABELS,
  EQUIPMENT_CONDITION_LABELS,
  PERSON_ROLE_LABELS,
  PROVIDER_SERVICE_LABELS,
  type Banner,
  type EquipmentCondition,
  type ImportKindKey,
  type Permission,
  type PersonRole,
  type ProviderService,
} from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import type { Prisma } from '../generated/prisma/client.js';
import { can, type Principal } from '../policy/policy.js';
import type { AppServices } from '../services.js';
import type { UserRowData } from '../users/user-import-spec.js';
import { storeLinkIssues } from './coherence.js';
import { normalizeHeader, type RawRow } from './excel.js';

// ─── Types communs ──────────────────────────────────────────────────────────────────────────────

export interface ColumnSpec {
  header: string;
  required?: boolean;
  example: string;
  rule: string;
  width?: number;
}

export interface RowError {
  column: string | null;
  message: string;
}

export interface AnalyzedRow<T> {
  line: number;
  label: string;
  action: 'create' | 'update' | null;
  errors: RowError[];
  /** Valeurs normalisées, prêtes à écrire (absentes si la ligne a des erreurs). */
  data?: T;
}

export interface AnalyzeContext {
  db: Prisma.TransactionClient;
  principal: Principal;
}

export interface ImportSpec<T> {
  kind: ImportKindKey;
  permission: Permission;
  sheetName: string;
  columns: readonly ColumnSpec[];
  analyze(rows: readonly RawRow[], context: AnalyzeContext): Promise<AnalyzedRow<T>[]>;
  /** Écrit les lignes validées dans la transaction et renvoie les identifiants touchés. */
  /**
   * Facultatif : suites après la validation de la transaction (mails…). Renvoie les messages à
   * afficher ; un échec ici n'annule jamais l'import.
   */
  afterCommit?(
    created: readonly { type: string; id: string; after: unknown }[],
    context: { services: AppServices; principal: Principal; request: FastifyRequest },
  ): Promise<string[]>;
  apply(
    rows: readonly AnalyzedRow<T>[],
    context: AnalyzeContext,
  ): Promise<{
    created: { type: string; id: string; after: unknown }[];
    updated: { type: string; id: string; after: unknown }[];
  }>;
}

// ─── Lecture des cellules ───────────────────────────────────────────────────────────────────────

export class RowReader {
  readonly errors: RowError[] = [];

  constructor(private readonly row: RawRow) {}

  raw(header: string): string {
    return this.row.cells[header] ?? '';
  }

  text(header: string, options: { required?: boolean; max?: number } = {}): string | null {
    const value = this.raw(header);
    if (!value) {
      if (options.required) this.errors.push({ column: header, message: 'Valeur obligatoire.' });
      return null;
    }
    if (value.length > (options.max ?? 200)) {
      this.errors.push({
        column: header,
        message: `${String(options.max ?? 200)} caractères au maximum.`,
      });
      return null;
    }
    return value;
  }

  email(header: string, required = false): string | null {
    const value = this.text(header, { required, max: 254 });
    if (value === null) return null;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      this.errors.push({ column: header, message: `Adresse e-mail invalide : « ${value} ».` });
      return null;
    }
    return value.toLowerCase();
  }

  emails(header: string): string[] {
    const value = this.raw(header);
    if (!value) return [];
    const list = value.split(/[;,\s]+/).filter(Boolean);
    const invalid = list.filter((item) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item));
    if (invalid.length > 0)
      this.errors.push({
        column: header,
        message: `Adresse(s) invalide(s) : ${invalid.join(', ')}.`,
      });
    return [...new Set(list.map((item) => item.toLowerCase()))];
  }

  /** Valeur parmi une liste de libellés (sans tenir compte des accents ni de la casse). */
  choice<T extends string>(
    header: string,
    labels: Readonly<Record<T, string>>,
    aliases: Record<string, T> = {},
    required = true,
  ): T | null {
    const value = this.raw(header);
    if (!value) {
      if (required) this.errors.push({ column: header, message: 'Valeur obligatoire.' });
      return null;
    }
    const wanted = normalizeHeader(value);
    for (const [key, label] of Object.entries(labels) as [T, string][]) {
      if (normalizeHeader(label) === wanted || normalizeHeader(key) === wanted) return key;
    }
    const alias = aliases[wanted];
    if (alias) return alias;
    this.errors.push({
      column: header,
      message: `Valeur « ${value} » inconnue. Valeurs acceptées : ${Object.values<string>(labels).join(', ')}.`,
    });
    return null;
  }

  date(header: string): string | null {
    const value = this.raw(header);
    if (!value) return null;
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
    const parts = iso
      ? [iso[1], iso[2], iso[3]]
      : french
        ? [french[3], french[2]?.padStart(2, '0'), french[1]?.padStart(2, '0')]
        : null;
    const candidate = parts ? `${parts[0] ?? ''}-${parts[1] ?? ''}-${parts[2] ?? ''}` : '';
    if (
      !parts ||
      Number.isNaN(Date.parse(`${candidate}T00:00:00Z`)) ||
      new Date(`${candidate}T00:00:00Z`).toISOString().slice(0, 10) !== candidate
    ) {
      this.errors.push({
        column: header,
        message: `Date invalide « ${value} » (format JJ/MM/AAAA).`,
      });
      return null;
    }
    return candidate;
  }

  list(header: string): string[] {
    return [
      ...new Set(
        this.raw(header)
          .split(';')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ];
  }
}

/** Entités par code, limitées au périmètre de l'utilisateur qui importe. */
async function entitiesByCode(context: AnalyzeContext): Promise<Map<string, string>> {
  const entities = await context.db.legalEntity.findMany({
    where: { id: { in: [...context.principal.legalEntityIds] } },
    select: { id: true, code: true },
  });
  return new Map(entities.map((entity) => [entity.code.toLowerCase(), entity.id]));
}

function resolveEntity(
  reader: RowReader,
  header: string,
  entities: Map<string, string>,
  required: boolean,
): string | null {
  const code = reader.text(header, { required, max: 50 });
  if (code === null) return null;
  const id = entities.get(code.toLowerCase());
  if (!id)
    reader.errors.push({
      column: header,
      message: `Entité « ${code} » inconnue ou hors de votre périmètre.`,
    });
  return id ?? null;
}

export const nonEmpty = (value: string | undefined): string | null =>
  value === undefined || value === '' ? null : value;

export function duplicateCheck(
  rows: AnalyzedRow<unknown>[],
  keyOf: (index: number) => string | null,
  column: string,
  label: string,
): void {
  const seen = new Map<string, number>();
  rows.forEach((row, index) => {
    const key = keyOf(index);
    if (!key) return;
    const first = seen.get(key);
    if (first === undefined) seen.set(key, row.line);
    else
      row.errors.push({
        column,
        message: `${label} en double dans le fichier (déjà ligne ${String(first)}).`,
      });
  });
}

// ─── Magasins ───────────────────────────────────────────────────────────────────────────────────

export const STORE_COLUMNS = {
  gescode: 'Gescode',
  name: 'Nom',
  tradeName: 'Nom commercial',
  banner: 'Enseigne',
  entity: 'Entité (code)',
  addressLine: 'Adresse',
  postalCode: 'Code postal',
  city: 'Ville',
  phone: 'Téléphone',
  email: 'E-mail du magasin',
  openingHours: 'Horaires',
  manager: 'MR (e-mail)',
  hrOfficer: 'Chargé(e) RH (e-mail)',
  mutual: 'Régime de mutuelle',
  agreement: 'Convention collective',
} as const;

export interface StoreRowData {
  existingId: string | null;
  values: Prisma.StoreUncheckedCreateInput;
}

const bannerAliases: Record<string, Banner> = {
  monop: 'MONOP',
  "monop'": 'MONOP',
  fp: 'FRANPRIX',
  mp: 'MONOP',
};

export const storeImportSpec: ImportSpec<StoreRowData> = {
  kind: 'stores',
  permission: 'admin',
  sheetName: 'Magasins',
  columns: [
    {
      header: STORE_COLUMNS.gescode,
      required: true,
      example: '900001',
      rule: 'Code numérique unique du magasin. Clé de mise à jour : un Gescode existant met à jour le magasin.',
      width: 12,
    },
    {
      header: STORE_COLUMNS.name,
      required: true,
      example: 'Magasin démo',
      rule: '120 caractères au maximum.',
      width: 28,
    },
    { header: STORE_COLUMNS.tradeName, example: '', rule: 'Facultatif.', width: 24 },
    {
      header: STORE_COLUMNS.banner,
      required: true,
      example: 'Franprix',
      rule: 'Franprix ou Monop’.',
      width: 12,
    },
    {
      header: STORE_COLUMNS.entity,
      required: true,
      example: 'DEMO-A',
      rule: 'Code de l’entité juridique, parmi celles de votre périmètre.',
      width: 14,
    },
    { header: STORE_COLUMNS.addressLine, example: '1 rue fictive', rule: 'Facultatif.', width: 30 },
    { header: STORE_COLUMNS.postalCode, example: '75000', rule: 'Facultatif.', width: 12 },
    { header: STORE_COLUMNS.city, example: 'Ville fictive', rule: 'Facultatif.', width: 18 },
    { header: STORE_COLUMNS.phone, example: '01 00 00 00 00', rule: 'Facultatif.', width: 16 },
    {
      header: STORE_COLUMNS.email,
      example: 'magasin@example.test',
      rule: 'Facultatif ; adresse valide.',
      width: 26,
    },
    {
      header: STORE_COLUMNS.openingHours,
      example: 'Lun-sam 8h-21h',
      rule: 'Facultatif.',
      width: 22,
    },
    {
      header: STORE_COLUMNS.manager,
      example: '',
      rule: 'E-mail d’un MR de l’organigramme, de la même entité que le magasin.',
      width: 26,
    },
    {
      header: STORE_COLUMNS.hrOfficer,
      example: '',
      rule: 'E-mail d’un(e) chargé(e) RH de l’organigramme.',
      width: 26,
    },
    { header: STORE_COLUMNS.mutual, example: '', rule: 'Facultatif.', width: 18 },
    { header: STORE_COLUMNS.agreement, example: '', rule: 'Facultatif.', width: 18 },
  ],

  async analyze(rows, context) {
    const entities = await entitiesByCode(context);
    const people = await context.db.person.findMany({
      where: { email: { not: null }, role: { in: ['REGIONAL_MANAGER', 'HR_OFFICER'] } },
      select: { id: true, email: true, role: true },
    });
    const personByEmail = new Map(
      people.map((person) => [`${person.role}:${person.email ?? ''}`, person.id]),
    );
    const gescodes = rows.map((row) => row.cells[STORE_COLUMNS.gescode]?.trim() ?? '');
    const existing = await context.db.store.findMany({
      where: { gescode: { in: gescodes } },
      select: { id: true, gescode: true, legalEntityId: true },
    });
    const existingByCode = new Map(existing.map((store) => [store.gescode, store]));

    const analyzed: AnalyzedRow<StoreRowData>[] = [];
    for (const row of rows) {
      const reader = new RowReader(row);
      const gescode = reader.text(STORE_COLUMNS.gescode, { required: true, max: 10 });
      if (gescode && !/^\d+$/.test(gescode))
        reader.errors.push({
          column: STORE_COLUMNS.gescode,
          message: 'Le Gescode est un code numérique.',
        });
      const name = reader.text(STORE_COLUMNS.name, { required: true, max: 120 });
      const banner = reader.choice(STORE_COLUMNS.banner, BANNER_LABELS, bannerAliases);
      const legalEntityId = resolveEntity(reader, STORE_COLUMNS.entity, entities, true);
      const managerEmail = reader.email(STORE_COLUMNS.manager);
      const hrEmail = reader.email(STORE_COLUMNS.hrOfficer);
      const regionalManagerId = managerEmail
        ? (personByEmail.get(`REGIONAL_MANAGER:${managerEmail}`) ?? null)
        : null;
      if (managerEmail && !regionalManagerId)
        reader.errors.push({
          column: STORE_COLUMNS.manager,
          message: `Aucun MR avec l’adresse ${managerEmail} dans l’organigramme.`,
        });
      const hrOfficerId = hrEmail ? (personByEmail.get(`HR_OFFICER:${hrEmail}`) ?? null) : null;
      if (hrEmail && !hrOfficerId)
        reader.errors.push({
          column: STORE_COLUMNS.hrOfficer,
          message: `Aucun(e) chargé(e) RH avec l’adresse ${hrEmail} dans l’organigramme.`,
        });

      const current = gescode ? existingByCode.get(gescode) : undefined;
      if (current && !context.principal.legalEntityIds.includes(current.legalEntityId)) {
        reader.errors.push({
          column: STORE_COLUMNS.gescode,
          message: 'Ce magasin existe dans une entité hors de votre périmètre.',
        });
      }
      if (legalEntityId && (regionalManagerId || hrOfficerId)) {
        for (const issue of await storeLinkIssues(context.db, {
          legalEntityId,
          regionalManagerId,
          hrOfficerId,
        })) {
          reader.errors.push({
            column:
              issue.field === 'regionalManagerId' ? STORE_COLUMNS.manager : STORE_COLUMNS.hrOfficer,
            message: issue.message,
          });
        }
      }

      const values: Prisma.StoreUncheckedCreateInput | null =
        gescode && name && banner && legalEntityId
          ? {
              gescode,
              name,
              tradeName: reader.text(STORE_COLUMNS.tradeName, { max: 120 }),
              banner,
              legalEntityId,
              addressLine: reader.text(STORE_COLUMNS.addressLine),
              postalCode: reader.text(STORE_COLUMNS.postalCode, { max: 10 }),
              city: reader.text(STORE_COLUMNS.city, { max: 100 }),
              phone: reader.text(STORE_COLUMNS.phone, { max: 30 }),
              email: reader.email(STORE_COLUMNS.email),
              openingHours: reader.text(STORE_COLUMNS.openingHours, { max: 500 }),
              regionalManagerId,
              hrOfficerId,
              mutualInsuranceScheme: reader.text(STORE_COLUMNS.mutual, { max: 120 }),
              collectiveAgreement: reader.text(STORE_COLUMNS.agreement, { max: 120 }),
            }
          : null;
      analyzed.push({
        line: row.line,
        label: [gescode, name].filter(Boolean).join(' – ') || `Ligne ${String(row.line)}`,
        action: current ? 'update' : 'create',
        errors: reader.errors,
        ...(values && reader.errors.length === 0
          ? { data: { existingId: current?.id ?? null, values } }
          : {}),
      });
    }
    duplicateCheck(
      analyzed,
      (index) => nonEmpty(gescodes[index]),
      STORE_COLUMNS.gescode,
      'Gescode',
    );
    return analyzed;
  },

  async apply(rows, { db }) {
    const created: { type: string; id: string; after: unknown }[] = [];
    const updated: { type: string; id: string; after: unknown }[] = [];
    for (const row of rows) {
      if (!row.data) continue;
      const { existingId, values } = row.data;
      if (existingId) {
        const { gescode: _gescode, ...changes } = values;
        const store = await db.store.update({ where: { id: existingId }, data: changes });
        updated.push({ type: 'store', id: store.id, after: store });
      } else {
        const store = await db.store.create({ data: values });
        created.push({ type: 'store', id: store.id, after: store });
      }
    }
    return { created, updated };
  },
};

// ─── Organigramme ───────────────────────────────────────────────────────────────────────────────

export const PEOPLE_COLUMNS = {
  firstName: 'Prénom',
  lastName: 'Nom',
  role: 'Rôle',
  jobTitle: 'Fonction',
  email: 'E-mail',
  phone: 'Téléphone',
  banner: 'Enseigne',
  entity: 'Entité (code)',
  manager: 'DR (e-mail)',
} as const;

export interface PersonRowData {
  existingId: string | null;
  email: string;
  managerEmail: string | null;
  values: Omit<Prisma.PersonUncheckedCreateInput, 'managerId'>;
}

const roleAliases: Record<string, PersonRole> = {
  mr: 'REGIONAL_MANAGER',
  dr: 'REGIONAL_DIRECTOR',
  de: 'REGIONAL_DIRECTOR',
  "directeur d'exploitation": 'REGIONAL_DIRECTOR',
  'charge rh': 'HR_OFFICER',
  'chargee rh': 'HR_OFFICER',
  crh: 'HR_OFFICER',
};

export const peopleImportSpec: ImportSpec<PersonRowData> = {
  kind: 'people',
  permission: 'org.edit',
  sheetName: 'Organigramme',
  columns: [
    {
      header: PEOPLE_COLUMNS.firstName,
      required: true,
      example: 'Prénom',
      rule: '80 caractères au maximum.',
      width: 16,
    },
    {
      header: PEOPLE_COLUMNS.lastName,
      required: true,
      example: 'Fictif',
      rule: '80 caractères au maximum.',
      width: 16,
    },
    {
      header: PEOPLE_COLUMNS.role,
      required: true,
      example: 'MR',
      rule: 'MR, DR (ou directeur d’exploitation), Chargé(e) RH ou Siège.',
      width: 14,
    },
    { header: PEOPLE_COLUMNS.jobTitle, example: '', rule: 'Facultatif.', width: 20 },
    {
      header: PEOPLE_COLUMNS.email,
      required: true,
      example: 'mr@example.test',
      rule: 'Adresse unique ; clé de mise à jour.',
      width: 26,
    },
    { header: PEOPLE_COLUMNS.phone, example: '06 00 00 00 00', rule: 'Facultatif.', width: 16 },
    {
      header: PEOPLE_COLUMNS.banner,
      example: 'Franprix',
      rule: 'Facultatif : Franprix ou Monop’.',
      width: 12,
    },
    {
      header: PEOPLE_COLUMNS.entity,
      example: 'DEMO-A',
      rule: 'Obligatoire pour un MR ou un DR ; vide = siège commun aux entités.',
      width: 14,
    },
    {
      header: PEOPLE_COLUMNS.manager,
      example: 'dr@example.test',
      rule: 'Pour un MR : e-mail de son DR (organigramme ou même fichier), de la même entité.',
      width: 26,
    },
  ],

  async analyze(rows, context) {
    const entities = await entitiesByCode(context);
    const totalEntities = await context.db.legalEntity.count();
    const emails = rows.map((row) => row.cells[PEOPLE_COLUMNS.email]?.trim().toLowerCase() ?? '');
    const existing = await context.db.person.findMany({
      where: { email: { in: emails.filter(Boolean) } },
      select: {
        id: true,
        email: true,
        legalEntityId: true,
        role: true,
        user: { select: { id: true } },
      },
    });
    const existingByEmail = new Map(existing.map((person) => [person.email ?? '', person]));
    const directors = await context.db.person.findMany({
      where: { role: 'REGIONAL_DIRECTOR', isActive: true, email: { not: null } },
      select: { email: true, legalEntityId: true },
    });
    const directorEntity = new Map(
      directors.map((director) => [director.email ?? '', director.legalEntityId]),
    );

    const analyzed: AnalyzedRow<PersonRowData>[] = [];
    const readers: {
      reader: RowReader;
      role: PersonRole | null;
      entity: string | null;
      email: string | null;
    }[] = [];
    for (const row of rows) {
      const reader = new RowReader(row);
      const role = reader.choice(PEOPLE_COLUMNS.role, PERSON_ROLE_LABELS, roleAliases);
      const email = reader.email(PEOPLE_COLUMNS.email, true);
      const entity = resolveEntity(reader, PEOPLE_COLUMNS.entity, entities, false);
      if (role === 'REGIONAL_DIRECTOR' && email && entity) directorEntity.set(email, entity);
      readers.push({ reader, role, entity, email });
    }
    rows.forEach((row, index) => {
      const { reader, role, entity, email } = readers[index] ?? {
        reader: new RowReader(row),
        role: null,
        entity: null,
        email: null,
      };
      const firstName = reader.text(PEOPLE_COLUMNS.firstName, { required: true, max: 80 });
      const lastName = reader.text(PEOPLE_COLUMNS.lastName, { required: true, max: 80 });
      const banner = reader.choice(PEOPLE_COLUMNS.banner, BANNER_LABELS, bannerAliases, false);
      const managerEmail = reader.email(PEOPLE_COLUMNS.manager);
      const managerRole = role === 'REGIONAL_MANAGER' || role === 'REGIONAL_DIRECTOR';
      if (managerRole && !reader.raw(PEOPLE_COLUMNS.entity)) {
        reader.errors.push({
          column: PEOPLE_COLUMNS.entity,
          message: 'Un MR ou un DR appartient à une entité.',
        });
      }
      if (
        !entity &&
        !reader.raw(PEOPLE_COLUMNS.entity) &&
        context.principal.legalEntityIds.length < totalEntities
      ) {
        reader.errors.push({
          column: PEOPLE_COLUMNS.entity,
          message: 'Une fiche commune à toutes les entités demande un accès à toutes les entités.',
        });
      }
      if (managerEmail) {
        if (role !== 'REGIONAL_MANAGER') {
          reader.errors.push({
            column: PEOPLE_COLUMNS.manager,
            message: 'Seul un MR est rattaché à un DR.',
          });
        } else if (!directorEntity.has(managerEmail)) {
          reader.errors.push({
            column: PEOPLE_COLUMNS.manager,
            message: `Aucun DR avec l’adresse ${managerEmail} (organigramme ou fichier).`,
          });
        } else if (directorEntity.get(managerEmail) !== entity) {
          reader.errors.push({
            column: PEOPLE_COLUMNS.manager,
            message: 'Le DR appartient à une autre entité que ce MR.',
          });
        }
      }
      const current = email ? existingByEmail.get(email) : undefined;
      if (current) {
        if (
          current.legalEntityId &&
          !context.principal.legalEntityIds.includes(current.legalEntityId)
        ) {
          reader.errors.push({
            column: PEOPLE_COLUMNS.email,
            message: 'Cette fiche existe dans une entité hors de votre périmètre.',
          });
        } else if (current.user && (current.role !== role || current.legalEntityId !== entity)) {
          reader.errors.push({
            column: PEOPLE_COLUMNS.role,
            message:
              'Fiche reliée à un compte : son rôle et son entité se modifient depuis le compte.',
          });
        }
      }
      analyzed.push({
        line: row.line,
        label: [firstName, lastName].filter(Boolean).join(' ') || `Ligne ${String(row.line)}`,
        action: current ? 'update' : 'create',
        errors: reader.errors,
        ...(reader.errors.length === 0 && firstName && lastName && role && email
          ? {
              data: {
                existingId: current?.id ?? null,
                email,
                managerEmail,
                values: {
                  firstName,
                  lastName,
                  role,
                  email,
                  jobTitle: reader.text(PEOPLE_COLUMNS.jobTitle, { max: 120 }),
                  phone: reader.text(PEOPLE_COLUMNS.phone, { max: 30 }),
                  banner,
                  legalEntityId: entity,
                },
              },
            }
          : {}),
      });
    });
    duplicateCheck(analyzed, (index) => nonEmpty(emails[index]), PEOPLE_COLUMNS.email, 'Adresse');
    return analyzed;
  },

  async apply(rows, { db }) {
    const created: { type: string; id: string; after: unknown }[] = [];
    const updated: { type: string; id: string; after: unknown }[] = [];
    const ids = new Map<string, string>();
    // Les DR d'abord, pour que les MR du même fichier puissent s'y rattacher.
    const ordered = [...rows].sort(
      (a, b) =>
        Number(b.data?.values.role === 'REGIONAL_DIRECTOR') -
        Number(a.data?.values.role === 'REGIONAL_DIRECTOR'),
    );
    for (const row of ordered) {
      if (!row.data) continue;
      const { existingId, values } = row.data;
      const person = existingId
        ? await db.person.update({ where: { id: existingId }, data: values })
        : await db.person.create({ data: values });
      ids.set(row.data.email, person.id);
      (existingId ? updated : created).push({ type: 'person', id: person.id, after: person });
    }
    for (const row of ordered) {
      if (!row.data?.managerEmail) continue;
      const managerId =
        ids.get(row.data.managerEmail) ??
        (
          await db.person.findUnique({
            where: { email: row.data.managerEmail },
            select: { id: true },
          })
        )?.id;
      const id = ids.get(row.data.email);
      if (managerId && id) await db.person.update({ where: { id }, data: { managerId } });
    }
    return { created, updated };
  },
};

// ─── Prestataires ───────────────────────────────────────────────────────────────────────────────

export const PROVIDER_COLUMNS = {
  name: 'Nom',
  service: 'Service',
  specialties: 'Spécialités',
  phone: 'Téléphone',
  entity: 'Entité (code)',
  dispatch: 'E-mails d’envoi des bons',
  contactName: 'Contact',
  contactEmail: 'Contact e-mail',
  contactPhone: 'Contact téléphone',
  notes: 'Notes',
} as const;

export interface ProviderRowData {
  existingId: string | null;
  values: {
    name: string;
    service: ProviderService;
    specialties: string[];
    phone: string | null;
    notes: string | null;
    legalEntityId: string | null;
  };
  dispatchEmails: string[];
  contact: { name: string; email: string | null; phone: string | null } | null;
}

export const providerImportSpec: ImportSpec<ProviderRowData> = {
  kind: 'providers',
  permission: 'presta.edit',
  sheetName: 'Prestataires',
  columns: [
    {
      header: PROVIDER_COLUMNS.name,
      required: true,
      example: 'Prestataire fictif',
      rule: 'Clé de mise à jour avec le service et l’entité.',
      width: 28,
    },
    {
      header: PROVIDER_COLUMNS.service,
      required: true,
      example: 'Technique',
      rule: 'Technique ou Informatique.',
      width: 14,
    },
    {
      header: PROVIDER_COLUMNS.specialties,
      example: 'Froid; Électricité',
      rule: 'Séparées par des points-virgules.',
      width: 26,
    },
    { header: PROVIDER_COLUMNS.phone, example: '01 00 00 00 00', rule: 'Facultatif.', width: 16 },
    {
      header: PROVIDER_COLUMNS.entity,
      example: 'DEMO-A',
      rule: 'Vide = partagé entre les entités (accès à toutes les entités requis).',
      width: 14,
    },
    {
      header: PROVIDER_COLUMNS.dispatch,
      example: 'bons@example.test',
      rule: 'Adresses d’envoi des bons d’intervention, séparées par des points-virgules.',
      width: 30,
    },
    {
      header: PROVIDER_COLUMNS.contactName,
      example: 'Contact fictif',
      rule: 'Facultatif : un contact principal.',
      width: 20,
    },
    {
      header: PROVIDER_COLUMNS.contactEmail,
      example: 'contact@example.test',
      rule: 'Facultatif.',
      width: 26,
    },
    {
      header: PROVIDER_COLUMNS.contactPhone,
      example: '06 00 00 00 00',
      rule: 'Facultatif.',
      width: 16,
    },
    { header: PROVIDER_COLUMNS.notes, example: '', rule: 'Facultatif.', width: 30 },
  ],

  async analyze(rows, context) {
    const entities = await entitiesByCode(context);
    const totalEntities = await context.db.legalEntity.count();
    const analyzed: AnalyzedRow<ProviderRowData>[] = [];
    const keys: (string | null)[] = [];
    for (const row of rows) {
      const reader = new RowReader(row);
      const name = reader.text(PROVIDER_COLUMNS.name, { required: true, max: 160 });
      const service = reader.choice(PROVIDER_COLUMNS.service, PROVIDER_SERVICE_LABELS, {
        info: 'IT',
        it: 'IT',
      });
      const legalEntityId = resolveEntity(reader, PROVIDER_COLUMNS.entity, entities, false);
      if (
        !reader.raw(PROVIDER_COLUMNS.entity) &&
        context.principal.legalEntityIds.length < totalEntities
      ) {
        reader.errors.push({
          column: PROVIDER_COLUMNS.entity,
          message:
            'Un prestataire partagé demande un accès à toutes les entités : indiquez votre entité.',
        });
      }
      const dispatchEmails = reader.emails(PROVIDER_COLUMNS.dispatch);
      const contactName = reader.text(PROVIDER_COLUMNS.contactName, { max: 120 });
      const contactEmail = reader.email(PROVIDER_COLUMNS.contactEmail);
      const contactPhone = reader.text(PROVIDER_COLUMNS.contactPhone, { max: 30 });
      if (!contactName && (contactEmail || contactPhone)) {
        reader.errors.push({
          column: PROVIDER_COLUMNS.contactName,
          message: 'Indiquez le nom du contact.',
        });
      }
      const existing =
        name && service
          ? await context.db.provider.findFirst({
              where: { name: { equals: name, mode: 'insensitive' }, service, legalEntityId },
              select: { id: true },
            })
          : null;
      keys.push(name && service ? `${name.toLowerCase()}|${service}|${legalEntityId ?? ''}` : null);
      analyzed.push({
        line: row.line,
        label: name ?? `Ligne ${String(row.line)}`,
        action: existing ? 'update' : 'create',
        errors: reader.errors,
        ...(reader.errors.length === 0 && name && service
          ? {
              data: {
                existingId: existing?.id ?? null,
                values: {
                  name,
                  service,
                  specialties: reader.list(PROVIDER_COLUMNS.specialties),
                  phone: reader.text(PROVIDER_COLUMNS.phone, { max: 30 }),
                  notes: reader.text(PROVIDER_COLUMNS.notes, { max: 2000 }),
                  legalEntityId,
                },
                dispatchEmails,
                contact: contactName
                  ? { name: contactName, email: contactEmail, phone: contactPhone }
                  : null,
              },
            }
          : {}),
      });
    }
    duplicateCheck(analyzed, (index) => keys[index] ?? null, PROVIDER_COLUMNS.name, 'Prestataire');
    return analyzed;
  },

  async apply(rows, { db, principal }) {
    const created: { type: string; id: string; after: unknown }[] = [];
    const updated: { type: string; id: string; after: unknown }[] = [];
    const visible = {
      OR: [{ legalEntityId: null }, { legalEntityId: { in: [...principal.legalEntityIds] } }],
    };
    for (const row of rows) {
      if (!row.data) continue;
      const { existingId, values, dispatchEmails, contact } = row.data;
      const children = {
        dispatchEmails: {
          create: dispatchEmails.map((email) => ({ email, legalEntityId: values.legalEntityId })),
        },
        contacts: { create: contact ? [{ ...contact, legalEntityId: values.legalEntityId }] : [] },
      };
      if (existingId) {
        await db.providerDispatchEmail.deleteMany({
          where: { AND: [{ providerId: existingId }, visible] },
        });
        if (contact)
          await db.providerContact.deleteMany({
            where: { AND: [{ providerId: existingId }, { name: contact.name }, visible] },
          });
        const provider = await db.provider.update({
          where: { id: existingId },
          data: { ...values, ...children },
        });
        updated.push({ type: 'provider', id: provider.id, after: { ...provider, dispatchEmails } });
      } else {
        const provider = await db.provider.create({ data: { ...values, ...children } });
        created.push({ type: 'provider', id: provider.id, after: { ...provider, dispatchEmails } });
      }
    }
    return { created, updated };
  },
};

// ─── Inventaire ─────────────────────────────────────────────────────────────────────────────────

export const EQUIPMENT_COLUMNS = {
  gescode: 'Gescode',
  type: 'Type',
  brand: 'Marque',
  model: 'Modèle',
  serial: 'N° de série',
  condition: 'État',
  location: 'Emplacement',
  installedAt: 'Mise en service',
  warrantyEndsAt: 'Fin de garantie',
  notes: 'Notes',
} as const;

export interface EquipmentRowData {
  existingId: string | null;
  values: {
    storeId: string;
    type: string;
    brand: string | null;
    model: string | null;
    serialNumber: string | null;
    condition: EquipmentCondition;
    location: string | null;
    installedAt: Date | null;
    warrantyEndsAt: Date | null;
    notes: string | null;
  };
}

const toDate = (value: string | null) => (value ? new Date(`${value}T00:00:00Z`) : null);

export const equipmentImportSpec: ImportSpec<EquipmentRowData> = {
  kind: 'equipment',
  permission: 'inv.edit',
  sheetName: 'Inventaire',
  columns: [
    {
      header: EQUIPMENT_COLUMNS.gescode,
      required: true,
      example: '900001',
      rule: 'Gescode d’un magasin de votre périmètre.',
      width: 12,
    },
    {
      header: EQUIPMENT_COLUMNS.type,
      required: true,
      example: 'Meuble froid',
      rule: '80 caractères au maximum.',
      width: 20,
    },
    { header: EQUIPMENT_COLUMNS.brand, example: '', rule: 'Facultatif.', width: 16 },
    { header: EQUIPMENT_COLUMNS.model, example: '', rule: 'Facultatif.', width: 16 },
    {
      header: EQUIPMENT_COLUMNS.serial,
      example: 'SN-0001',
      rule: 'Facultatif ; avec le Gescode, clé de mise à jour.',
      width: 16,
    },
    {
      header: EQUIPMENT_COLUMNS.condition,
      example: 'En service',
      rule: 'En service, En panne, Hors service ou Retiré (défaut : En service).',
      width: 14,
    },
    { header: EQUIPMENT_COLUMNS.location, example: 'Réserve', rule: 'Facultatif.', width: 16 },
    {
      header: EQUIPMENT_COLUMNS.installedAt,
      example: '15/01/2024',
      rule: 'Date JJ/MM/AAAA, facultative.',
      width: 16,
    },
    {
      header: EQUIPMENT_COLUMNS.warrantyEndsAt,
      example: '15/01/2027',
      rule: 'Date JJ/MM/AAAA, facultative.',
      width: 16,
    },
    { header: EQUIPMENT_COLUMNS.notes, example: '', rule: 'Facultatif.', width: 30 },
  ],

  async analyze(rows, context) {
    const { principal } = context;
    const gescodes = rows.map((row) => row.cells[EQUIPMENT_COLUMNS.gescode]?.trim() ?? '');
    const stores = await context.db.store.findMany({
      where: {
        gescode: { in: gescodes },
        legalEntityId: { in: [...principal.legalEntityIds] },
        ...(principal.storeIds === 'ALL' ? {} : { id: { in: [...principal.storeIds] } }),
      },
      select: { id: true, gescode: true, legalEntityId: true },
    });
    const storeByCode = new Map(stores.map((store) => [store.gescode, store]));
    const analyzed: AnalyzedRow<EquipmentRowData>[] = [];
    const keys: (string | null)[] = [];
    for (const row of rows) {
      const reader = new RowReader(row);
      const gescode = reader.text(EQUIPMENT_COLUMNS.gescode, { required: true, max: 10 });
      const store = gescode ? storeByCode.get(gescode) : undefined;
      if (
        gescode &&
        (!store ||
          !can(principal, 'inv.edit', { storeId: store.id, legalEntityId: store.legalEntityId }))
      ) {
        reader.errors.push({
          column: EQUIPMENT_COLUMNS.gescode,
          message: `Magasin ${gescode} inconnu ou hors de votre périmètre.`,
        });
      }
      const type = reader.text(EQUIPMENT_COLUMNS.type, { required: true, max: 80 });
      const serialNumber = reader.text(EQUIPMENT_COLUMNS.serial, { max: 80 });
      const condition =
        reader.choice(EQUIPMENT_COLUMNS.condition, EQUIPMENT_CONDITION_LABELS, {}, false) ??
        'IN_SERVICE';
      const installedAt = reader.date(EQUIPMENT_COLUMNS.installedAt);
      const warrantyEndsAt = reader.date(EQUIPMENT_COLUMNS.warrantyEndsAt);
      const existing =
        store && serialNumber
          ? await context.db.equipment.findFirst({
              where: { storeId: store.id, serialNumber },
              select: { id: true },
            })
          : null;
      keys.push(store && serialNumber ? `${store.id}|${serialNumber}` : null);
      analyzed.push({
        line: row.line,
        label:
          [gescode, type, serialNumber].filter(Boolean).join(' – ') || `Ligne ${String(row.line)}`,
        action: existing ? 'update' : 'create',
        errors: reader.errors,
        ...(reader.errors.length === 0 && store && type
          ? {
              data: {
                existingId: existing?.id ?? null,
                values: {
                  storeId: store.id,
                  type,
                  brand: reader.text(EQUIPMENT_COLUMNS.brand, { max: 80 }),
                  model: reader.text(EQUIPMENT_COLUMNS.model, { max: 80 }),
                  serialNumber,
                  condition,
                  location: reader.text(EQUIPMENT_COLUMNS.location, { max: 120 }),
                  installedAt: toDate(installedAt),
                  warrantyEndsAt: toDate(warrantyEndsAt),
                  notes: reader.text(EQUIPMENT_COLUMNS.notes, { max: 2000 }),
                },
              },
            }
          : {}),
      });
    }
    duplicateCheck(
      analyzed,
      (index) => keys[index] ?? null,
      EQUIPMENT_COLUMNS.serial,
      'Numéro de série',
    );
    return analyzed;
  },

  async apply(rows, { db }) {
    const created: { type: string; id: string; after: unknown }[] = [];
    const updated: { type: string; id: string; after: unknown }[] = [];
    for (const row of rows) {
      if (!row.data) continue;
      const { existingId, values } = row.data;
      const item = existingId
        ? await db.equipment.update({ where: { id: existingId }, data: values })
        : await db.equipment.create({ data: values });
      (existingId ? updated : created).push({ type: 'equipment', id: item.id, after: item });
    }
    return { created, updated };
  },
};

// ─── Fonds de coffre : montants de référence (phase 4) ──────────────────────────────────────────

export const SAFE_FUND_COLUMNS = {
  gescode: 'Gescode',
  year: 'Année',
  reference: 'Montant de référence (€)',
} as const;

interface SafeFundRowData {
  existingId: string | null;
  values: { storeId: string; year: number; referenceCents: number };
}

export const safeFundImportSpec: ImportSpec<SafeFundRowData> = {
  kind: 'safe-funds',
  permission: 'finance.safefund.edit',
  sheetName: 'Fonds de coffre',
  columns: [
    {
      header: SAFE_FUND_COLUMNS.gescode,
      required: true,
      example: '900001',
      rule: 'Gescode d’un magasin de votre périmètre.',
      width: 12,
    },
    {
      header: SAFE_FUND_COLUMNS.year,
      required: true,
      example: '2026',
      rule: 'Année sur 4 chiffres ; une année archivée ne peut plus être modifiée.',
      width: 10,
    },
    {
      header: SAFE_FUND_COLUMNS.reference,
      required: true,
      example: '1500,00',
      rule: 'Montant positif en euros, deux décimales au plus (jamais arrondi en silence).',
      width: 22,
    },
  ],

  async analyze(rows, context) {
    const { principal } = context;
    const gescodes = rows.map((row) => row.cells[SAFE_FUND_COLUMNS.gescode]?.trim() ?? '');
    const stores = await context.db.store.findMany({
      where: {
        gescode: { in: gescodes },
        legalEntityId: { in: [...principal.legalEntityIds] },
        ...(principal.storeIds === 'ALL' ? {} : { id: { in: [...principal.storeIds] } }),
      },
      select: { id: true, gescode: true, legalEntityId: true },
    });
    const storeByCode = new Map(stores.map((store) => [store.gescode, store]));
    const analyzed: AnalyzedRow<SafeFundRowData>[] = [];
    const keys: (string | null)[] = [];
    for (const row of rows) {
      const reader = new RowReader(row);
      const gescode = reader.text(SAFE_FUND_COLUMNS.gescode, { required: true, max: 10 });
      const store = gescode ? storeByCode.get(gescode) : undefined;
      if (
        gescode &&
        (!store ||
          !can(principal, 'finance.safefund.edit', {
            storeId: store.id,
            legalEntityId: store.legalEntityId,
            space: 'FINANCE',
          }))
      ) {
        reader.errors.push({
          column: SAFE_FUND_COLUMNS.gescode,
          message: `Magasin ${gescode} inconnu ou hors de votre périmètre.`,
        });
      }
      const yearText = reader.text(SAFE_FUND_COLUMNS.year, { required: true, max: 4 });
      const year = yearText && /^\d{4}$/.test(yearText) ? Number(yearText) : null;
      if (yearText && (year === null || year < 2000 || year > 2100))
        reader.errors.push({
          column: SAFE_FUND_COLUMNS.year,
          message: `Année invalide « ${yearText} ».`,
        });
      const amountText = reader.text(SAFE_FUND_COLUMNS.reference, { required: true, max: 20 });
      const cents = amountText === null ? null : parseEurosToCents(amountText);
      if (amountText !== null && (cents === undefined || cents === null || cents < 0))
        reader.errors.push({
          column: SAFE_FUND_COLUMNS.reference,
          message: `Montant invalide « ${amountText} » (positif, deux décimales au plus).`,
        });
      const existing =
        store && year
          ? await context.db.safeFundReference.findUnique({
              where: { storeId_year: { storeId: store.id, year } },
              select: { id: true, archivedAt: true },
            })
          : null;
      if (existing?.archivedAt)
        reader.errors.push({
          column: SAFE_FUND_COLUMNS.year,
          message: `L’année ${String(year)} est archivée pour ce magasin.`,
        });
      keys.push(store && year ? `${store.id}|${String(year)}` : null);
      analyzed.push({
        line: row.line,
        label: [gescode, yearText].filter(Boolean).join(' – ') || `Ligne ${String(row.line)}`,
        action: existing ? 'update' : 'create',
        errors: reader.errors,
        ...(reader.errors.length === 0 && store && year && typeof cents === 'number'
          ? {
              data: {
                existingId: existing?.id ?? null,
                values: { storeId: store.id, year, referenceCents: cents },
              },
            }
          : {}),
      });
    }
    duplicateCheck(
      analyzed,
      (index) => keys[index] ?? null,
      SAFE_FUND_COLUMNS.year,
      'Magasin et année',
    );
    return analyzed;
  },

  async apply(rows, { db, principal }) {
    const created: { type: string; id: string; after: unknown }[] = [];
    const updated: { type: string; id: string; after: unknown }[] = [];
    for (const row of rows) {
      if (!row.data) continue;
      const { existingId, values } = row.data;
      const item = existingId
        ? await db.safeFundReference.update({
            where: { id: existingId },
            data: { referenceCents: values.referenceCents, updatedById: principal.userId },
          })
        : await db.safeFundReference.create({ data: { ...values, updatedById: principal.userId } });
      (existingId ? updated : created).push({ type: 'safe-fund', id: item.id, after: values });
    }
    return { created, updated };
  },
};

export type AnyImportSpec =
  | ImportSpec<StoreRowData>
  | ImportSpec<PersonRowData>
  | ImportSpec<ProviderRowData>
  | ImportSpec<EquipmentRowData>
  | ImportSpec<SafeFundRowData>
  | ImportSpec<UserRowData>;

/** Référentiels ; les comptes utilisateurs sont ajoutés par le service d'import (imports.ts). */
export const IMPORT_SPECS: Readonly<Record<Exclude<ImportKindKey, 'users'>, AnyImportSpec>> = {
  stores: storeImportSpec,
  people: peopleImportSpec,
  providers: providerImportSpec,
  equipment: equipmentImportSpec,
  'safe-funds': safeFundImportSpec,
};
