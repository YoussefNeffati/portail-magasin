import { PERSON_ROLES, ROLE_LABELS, SPACE_LABELS, type Role, type Space } from '@portail/shared';
import { hashSecret } from '../auth/passwords.js';
import { generateStoreAccessCode } from '../auth/store-codes.js';
import { DEFAULT_SPACES, SINGLE_ENTITY_ROLES, SPACE_LIMITED_ROLES } from '../policy/defaults.js';
import {
  duplicateCheck,
  nonEmpty,
  RowReader,
  type AnalyzedRow,
  type ImportSpec,
} from '../referentials/import-specs.js';

export const USER_COLUMNS = {
  type: 'Type de compte',
  email: 'Adresse e-mail',
  firstName: 'Prénom',
  lastName: 'Nom',
  role: 'Profil',
  entities: 'Entités',
  person: 'Fiche organigramme (e-mail)',
  spaces: 'Espaces',
  gescode: 'Gescode',
} as const;

/** Adresse de la ligne d'exemple du modèle vierge. */
const EXAMPLE_EMAIL = 'prenom.nom@example.test';

const ACCOUNT_TYPES = { PERSON: 'Personne', STORE_ACCOUNT: 'Magasin' } as const;
type AccountType = keyof typeof ACCOUNT_TYPES;

const PERSON_ROLE_LABELS = Object.fromEntries(
  PERSON_ROLES.map((role) => [role, ROLE_LABELS[role]]),
) as Readonly<Record<Exclude<Role, 'STORE'>, string>>;

export type UserRowData =
  | {
      kind: 'PERSON';
      login: string;
      firstName: string;
      lastName: string;
      role: Exclude<Role, 'STORE'>;
      legalEntityIds: string[];
      personId: string | null;
      spaces: Space[];
    }
  | { kind: 'STORE_ACCOUNT'; storeId: string; gescode: string; legalEntityId: string };

/**
 * Import des comptes utilisateurs (comptes personnels et comptes magasin), réservé à
 * l'administration complète des comptes. Mêmes règles que l'écran « Comptes » (docs/03, règles
 * 9 à 11) ; un compte déjà existant est laissé tel quel. Après validation :
 * - chaque personne reçoit un **lien d'activation** (jamais de mot de passe dans le fichier) ;
 * - chaque compte magasin est créé **sans code utilisable** : le code se génère ensuite, magasin
 *   par magasin, au moment de la remise (écran « Comptes », affiché une seule fois).
 */
export const userImportSpec: ImportSpec<UserRowData> = {
  kind: 'users',
  permission: 'users.manage',
  sheetName: 'Comptes',
  columns: [
    {
      header: USER_COLUMNS.type,
      required: true,
      example: 'Personne',
      rule: '« Personne » (compte nominatif) ou « Magasin » (compte partagé du magasin).',
      width: 14,
    },
    {
      header: USER_COLUMNS.email,
      example: EXAMPLE_EMAIL,
      rule: 'Personne : adresse professionnelle, unique ; le lien d’activation y est envoyé.',
      width: 30,
    },
    { header: USER_COLUMNS.firstName, example: 'Prénom', rule: 'Personne : obligatoire.' },
    { header: USER_COLUMNS.lastName, example: 'Fictif', rule: 'Personne : obligatoire.' },
    {
      header: USER_COLUMNS.role,
      example: ROLE_LABELS.HQ_TECH,
      rule: `Personne : ${Object.values(PERSON_ROLE_LABELS).join(', ')}.`,
      width: 24,
    },
    {
      header: USER_COLUMNS.entities,
      example: 'ENT-A',
      rule: 'Personne : codes des entités séparés par « ; ». Une seule pour MR / DR et Consultation.',
    },
    {
      header: USER_COLUMNS.person,
      example: '',
      rule: 'MR / DR uniquement : adresse de sa fiche dans l’organigramme (même entité), qui donne son périmètre.',
      width: 30,
    },
    {
      header: USER_COLUMNS.spaces,
      example: '',
      rule: `Profils du siège : espaces séparés par « ; » (${Object.values(SPACE_LABELS).join(', ')}). Vide : espaces par défaut du profil.`,
    },
    {
      header: USER_COLUMNS.gescode,
      example: '',
      rule: 'Magasin : Gescode du magasin (déjà dans le référentiel). Le code d’accès est généré plus tard, dans « Comptes ».',
      width: 12,
    },
  ],

  async analyze(rows, { db, principal }) {
    const entities = await db.legalEntity.findMany({
      where: { id: { in: [...principal.legalEntityIds] } },
      select: { id: true, code: true },
    });
    const entityByCode = new Map(entities.map((entity) => [entity.code.toLowerCase(), entity.id]));
    const logins = rows.flatMap((row) => [
      (row.cells[USER_COLUMNS.email] ?? '').toLowerCase(),
      row.cells[USER_COLUMNS.gescode] ?? '',
    ]);
    const existing = new Set(
      (
        await db.user.findMany({
          where: { login: { in: logins.filter(Boolean) } },
          select: { login: true },
        })
      ).map((user) => user.login),
    );
    const analyzed: AnalyzedRow<UserRowData>[] = [];
    const keys: (string | null)[] = [];

    for (const row of rows) {
      const reader = new RowReader(row);
      const type = reader.choice<AccountType>(USER_COLUMNS.type, ACCOUNT_TYPES);
      let data: UserRowData | undefined;
      let label = `Ligne ${String(row.line)}`;
      let action: 'create' | null = 'create';

      if (type === 'STORE_ACCOUNT') {
        const gescode = reader.text(USER_COLUMNS.gescode, { required: true, max: 20 });
        keys.push(gescode ? `magasin:${gescode}` : null);
        if (gescode) {
          label = `Magasin ${gescode}`;
          const store = await db.store.findUnique({
            where: { gescode },
            select: { id: true, legalEntityId: true, isActive: true },
          });
          if (!store || !principal.legalEntityIds.includes(store.legalEntityId))
            reader.errors.push({
              column: USER_COLUMNS.gescode,
              message: `Magasin « ${gescode} » inconnu ou hors de votre périmètre.`,
            });
          else if (!store.isActive)
            reader.errors.push({ column: USER_COLUMNS.gescode, message: 'Magasin fermé.' });
          else if (existing.has(gescode)) action = null;
          else
            data = {
              kind: 'STORE_ACCOUNT',
              storeId: store.id,
              gescode,
              legalEntityId: store.legalEntityId,
            };
        }
      } else if (type === 'PERSON') {
        const login = reader.email(USER_COLUMNS.email, true);
        // La ligne d'exemple du modèle ne doit jamais devenir un vrai compte.
        if (login === EXAMPLE_EMAIL)
          reader.errors.push({
            column: USER_COLUMNS.email,
            message: 'Ligne d’exemple du modèle : supprimez-la avant l’import.',
          });
        keys.push(login ? `personne:${login}` : null);
        const firstName = reader.text(USER_COLUMNS.firstName, { required: true, max: 100 });
        const lastName = reader.text(USER_COLUMNS.lastName, { required: true, max: 100 });
        const role = reader.choice(USER_COLUMNS.role, PERSON_ROLE_LABELS);
        const codes = reader.list(USER_COLUMNS.entities);
        const legalEntityIds: string[] = [];
        if (codes.length === 0)
          reader.errors.push({ column: USER_COLUMNS.entities, message: 'Valeur obligatoire.' });
        for (const code of codes) {
          const id = entityByCode.get(code.toLowerCase());
          if (id) legalEntityIds.push(id);
          else
            reader.errors.push({
              column: USER_COLUMNS.entities,
              message: `Entité « ${code} » inconnue ou hors de votre périmètre.`,
            });
        }
        if (role && SINGLE_ENTITY_ROLES.includes(role) && codes.length !== 1)
          reader.errors.push({
            column: USER_COLUMNS.entities,
            message: 'Ce profil est rattaché à une seule entité.',
          });

        // MR / DR : fiche de l'organigramme de la même entité, pas encore reliée à un compte.
        const personEmail = reader.email(USER_COLUMNS.person);
        let personId: string | null = null;
        if (role === 'MRDR') {
          if (!personEmail)
            reader.errors.push({
              column: USER_COLUMNS.person,
              message: 'Fiche obligatoire pour un MR / DR.',
            });
          else {
            const person = await db.person.findFirst({
              where: { email: personEmail },
              select: {
                id: true,
                role: true,
                isActive: true,
                legalEntityId: true,
                user: { select: { id: true } },
              },
            });
            if (
              !person?.isActive ||
              (person.role !== 'REGIONAL_MANAGER' && person.role !== 'REGIONAL_DIRECTOR')
            )
              reader.errors.push({
                column: USER_COLUMNS.person,
                message: 'Fiche MR ou DR introuvable ou inactive.',
              });
            else if (person.legalEntityId !== legalEntityIds[0])
              reader.errors.push({
                column: USER_COLUMNS.person,
                message: 'La fiche appartient à une autre entité.',
              });
            else if (person.user)
              reader.errors.push({
                column: USER_COLUMNS.person,
                message: 'Cette fiche est déjà reliée à un compte.',
              });
            else personId = person.id;
          }
        } else if (personEmail)
          reader.errors.push({
            column: USER_COLUMNS.person,
            message: 'Seul un MR / DR est relié à l’organigramme.',
          });

        const spaceLabels = reader.list(USER_COLUMNS.spaces);
        const spaces: Space[] = [];
        for (const value of spaceLabels) {
          const space = (Object.entries(SPACE_LABELS) as [Space, string][]).find(
            ([key, text]) =>
              key.toLowerCase() === value.toLowerCase() ||
              text.toLowerCase() === value.toLowerCase(),
          )?.[0];
          if (space) spaces.push(space);
          else
            reader.errors.push({
              column: USER_COLUMNS.spaces,
              message: `Espace « ${value} » inconnu.`,
            });
        }
        if (role && !SPACE_LIMITED_ROLES.includes(role) && spaces.length > 0)
          reader.errors.push({
            column: USER_COLUMNS.spaces,
            message: 'Ce profil n’est pas limité à des espaces : laissez la colonne vide.',
          });

        if (login) {
          label = login;
          if (existing.has(login)) action = null;
        }
        if (login && firstName && lastName && role && action === 'create')
          data = {
            kind: 'PERSON',
            login,
            firstName,
            lastName,
            role,
            legalEntityIds,
            personId,
            spaces: SPACE_LIMITED_ROLES.includes(role)
              ? spaces.length > 0
                ? [...new Set(spaces)]
                : [...(DEFAULT_SPACES[role] ?? [])]
              : [],
          };
      } else {
        keys.push(null);
      }

      analyzed.push({
        line: row.line,
        label: action === null ? `${label} (compte existant, inchangé)` : label,
        action: reader.errors.length > 0 ? null : action,
        errors: reader.errors,
        ...(reader.errors.length === 0 && data ? { data } : {}),
      });
    }
    duplicateCheck(
      analyzed,
      (index) => nonEmpty(keys[index] ?? undefined),
      USER_COLUMNS.email,
      'Compte',
    );
    return analyzed;
  },

  async apply(rows, { db, principal }) {
    const created: { type: string; id: string; after: unknown }[] = [];
    for (const row of rows) {
      const data = row.data;
      if (!data) continue;
      if (data.kind === 'PERSON') {
        const user = await db.user.create({
          data: {
            kind: 'PERSON',
            login: data.login,
            firstName: data.firstName,
            lastName: data.lastName,
            role: data.role,
            createdById: principal.userId,
            personId: data.personId,
            entityAccesses: {
              create: data.legalEntityIds.map((legalEntityId) => ({ legalEntityId })),
            },
            spaceAccesses: { create: data.spaces.map((space) => ({ space })) },
          },
        });
        created.push({
          type: 'user',
          id: user.id,
          after: { kind: 'PERSON', login: data.login, role: data.role, spaces: data.spaces },
        });
      } else {
        // Code aléatoire jamais montré ni conservé : le compte reste inutilisable tant que
        // l'administrateur n'a pas généré le code à remettre au magasin.
        const user = await db.user.create({
          data: {
            kind: 'STORE_ACCOUNT',
            login: data.gescode,
            role: 'STORE',
            passwordHash: await hashSecret(generateStoreAccessCode()),
            secretRotatedAt: null,
            createdById: principal.userId,
            entityAccesses: { create: [{ legalEntityId: data.legalEntityId }] },
            storeAccesses: { create: [{ storeId: data.storeId }] },
          },
        });
        created.push({
          type: 'user',
          id: user.id,
          after: { kind: 'STORE_ACCOUNT', login: data.gescode, codeGenerated: false },
        });
      }
    }
    return { created, updated: [] };
  },

  /** Après validation : liens d'activation des personnes (un échec n'annule pas l'import). */
  async afterCommit(created, { services, principal, request }) {
    const notices: string[] = [];
    let failed = 0;
    for (const item of created) {
      const after = item.after as { kind: string; login: string };
      if (after.kind !== 'PERSON') continue;
      try {
        await services.auth.sendActivation(item.id, request, {
          userId: principal.userId,
          login: principal.login,
        });
      } catch {
        failed += 1;
      }
    }
    const stores = created.filter(
      (item) => (item.after as { kind: string }).kind === 'STORE_ACCOUNT',
    ).length;
    if (failed > 0)
      notices.push(
        `${String(failed)} lien(s) d’activation non envoyé(s) : utilisez « Renvoyer le lien d’activation » dans « Comptes ».`,
      );
    if (stores > 0)
      notices.push(
        `${String(stores)} compte(s) magasin créé(s) sans code : générez chaque code dans « Comptes » au moment de le remettre au magasin.`,
      );
    return notices;
  },
};
