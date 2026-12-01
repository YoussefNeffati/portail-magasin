/**
 * Données de démonstration : uniquement fictives (CLAUDE.md, docs/05). Noms, adresses, e-mails
 * (domaine example.test) et téléphones sont inventés. Idempotent : ce qui existe déjà n'est pas
 * modifié. Aucun mot de passe en dur : SEED_DEMO_PASSWORD (12 caractères minimum) ou, à défaut,
 * un mot de passe aléatoire affiché une seule fois. Les codes des comptes magasin créés sont
 * affichés une seule fois.
 *
 * Sur l'environnement dev d'Azure (NODE_ENV=production, APP_ENVIRONMENT=dev, lancé par
 * scripts/demarrage.mjs) : rien de secret n'est écrit dans les journaux. SEED_DEMO_PASSWORD
 * (Key Vault) est obligatoire, les comptes magasin sont créés sans code utilisable (à générer
 * dans « Comptes ») et les fichiers vont dans le stockage Blob configuré.
 */
import { createHash } from 'node:crypto';
import {
  computeAuditScore,
  type AuditAnswers,
  type AuditSection,
  type Role,
  type SafeFundMovementType,
  type SanctionStatus,
} from '@portail/shared';
import { randomCode } from '../src/auth/crypto.js';
import { hashSecret, passwordPolicyIssues } from '../src/auth/passwords.js';
import { formatStoreAccessCode, generateStoreAccessCode } from '../src/auth/store-codes.js';
import { createPrismaClient } from '../src/db.js';
import { DiskFileStorage } from '../src/adapters/storage/disk-file-storage.js';
import { BlobFileStorage } from '../src/adapters/storage/blob-file-storage.js';
import { createAzureCredential, generateStorageKey } from '../src/adapters/index.js';
import { loadConfig } from '../src/config/env.js';
import { render } from '../src/documents/pdf.js';
import { buildDiscrepancySummaryPdf } from '../src/finance/pdf.js';
import { nextNumber } from '../src/finance/numbers.js';
import { DEFAULT_SPACES } from '../src/policy/defaults.js';

/** Environnement dev hébergé sur Azure : seul cas autorisé avec NODE_ENV=production. */
const hostedDev = process.env.NODE_ENV === 'production' && process.env.APP_ENVIRONMENT === 'dev';
if (process.env.NODE_ENV === 'production' && !hostedDev) {
  process.stderr.write(
    'seed:demo est interdit avec NODE_ENV=production, sauf sur l’environnement dev.\n',
  );
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  process.stderr.write('DATABASE_URL est obligatoire.\n');
  process.exit(1);
}

const out = (line = '') => process.stdout.write(`${line}\n`);
const prisma = createPrismaClient(databaseUrl);

const providedPassword = process.env.SEED_DEMO_PASSWORD;
if (providedPassword && passwordPolicyIssues(providedPassword).length > 0) {
  process.stderr.write(
    `SEED_DEMO_PASSWORD refusé : ${passwordPolicyIssues(providedPassword).join(' ')}\n`,
  );
  process.exit(1);
}
if (hostedDev && !providedPassword) {
  process.stderr.write('SEED_DEMO_PASSWORD (Key Vault) est obligatoire sur l’environnement dev.\n');
  process.exit(1);
}
const demoPassword = providedPassword ?? `demo-${randomCode(20).toLowerCase()}`;
const passwordHash = await hashSecret(demoPassword);

out('Données de démonstration (fictives)');

// ─── Entités ────────────────────────────────────────────────────────────────────────────────────
const entityA = await prisma.legalEntity.upsert({
  where: { code: 'DEMO-A' },
  create: { code: 'DEMO-A', name: 'Entité démo A' },
  update: {},
});
const entityB = await prisma.legalEntity.upsert({
  where: { code: 'DEMO-B' },
  create: { code: 'DEMO-B', name: 'Entité démo B' },
  update: {},
});

// ─── Organigramme : 1 DR (entité B), 3 MR, 2 chargés RH ─────────────────────────────────────────
async function person(data: {
  email: string;
  firstName: string;
  lastName: string;
  role: 'REGIONAL_MANAGER' | 'REGIONAL_DIRECTOR' | 'HR_OFFICER' | 'HEADQUARTERS';
  legalEntityId: string | null;
  banner?: 'FRANPRIX' | 'MONOP';
  managerId?: string;
  phone: string;
}) {
  return prisma.person.upsert({ where: { email: data.email }, create: data, update: {} });
}

const dr = await person({
  email: 'dr.est@example.test',
  firstName: 'Diane',
  lastName: 'Exemple',
  role: 'REGIONAL_DIRECTOR',
  legalEntityId: entityB.id,
  banner: 'MONOP',
  phone: '01 00 00 01 01',
});
const mrNord = await person({
  email: 'mr.nord@example.test',
  firstName: 'Marc',
  lastName: 'Fictif',
  role: 'REGIONAL_MANAGER',
  legalEntityId: entityA.id,
  banner: 'FRANPRIX',
  phone: '06 00 00 01 01',
});
const mrSud = await person({
  email: 'mr.sud@example.test',
  firstName: 'Myriam',
  lastName: 'Imaginaire',
  role: 'REGIONAL_MANAGER',
  legalEntityId: entityA.id,
  banner: 'FRANPRIX',
  phone: '06 00 00 01 02',
});
const mrEst = await person({
  email: 'mr.est@example.test',
  firstName: 'Mehdi',
  lastName: 'Inventé',
  role: 'REGIONAL_MANAGER',
  legalEntityId: entityB.id,
  banner: 'MONOP',
  managerId: dr.id,
  phone: '06 00 00 01 03',
});
const rhA = await person({
  email: 'rh.a@example.test',
  firstName: 'Rose',
  lastName: 'Démo',
  role: 'HR_OFFICER',
  legalEntityId: entityA.id,
  phone: '01 00 00 02 01',
});
const rhB = await person({
  email: 'rh.b@example.test',
  firstName: 'Romain',
  lastName: 'Démo',
  role: 'HR_OFFICER',
  legalEntityId: entityB.id,
  phone: '01 00 00 02 02',
});
out('  organigramme : 1 DR, 3 MR, 2 chargés RH');

// ─── 12 magasins : 7 Franprix (entité A, sans DR : question A7), 5 Monop' (entité B) ────────────
const storeSeeds = [
  ...Array.from({ length: 7 }, (_, index) => ({
    gescode: String(900001 + index),
    name: `Franprix démo ${String(index + 1)}`,
    banner: 'FRANPRIX' as const,
    legalEntityId: entityA.id,
    regionalManagerId: index < 4 ? mrNord.id : mrSud.id,
    hrOfficerId: rhA.id,
  })),
  ...Array.from({ length: 5 }, (_, index) => ({
    gescode: String(900101 + index),
    name: `Monop’ démo ${String(index + 1)}`,
    banner: 'MONOP' as const,
    legalEntityId: entityB.id,
    regionalManagerId: mrEst.id,
    hrOfficerId: rhB.id,
  })),
];
const stores = [];
for (const [index, seed] of storeSeeds.entries()) {
  stores.push(
    await prisma.store.upsert({
      where: { gescode: seed.gescode },
      create: {
        ...seed,
        addressLine: `${String(index + 1)} rue de l’Exemple`,
        postalCode: '75000',
        city: 'Ville fictive',
        phone: `01 00 00 10 ${String(index + 10)}`,
        email: `magasin.${seed.gescode}@example.test`,
        openingHours: 'Lundi au samedi 8 h – 21 h ; dimanche 9 h – 13 h',
        mutualInsuranceScheme: 'Régime fictif',
        collectiveAgreement: 'Convention fictive',
      },
      update: {},
    }),
  );
}
out(`  magasins : ${String(stores.length)} (deux enseignes)`);

// ─── 8 prestataires (B6 : propres à une entité, ou partagés) ────────────────────────────────────
const providerSeeds = [
  {
    name: 'Froid Démo Services',
    service: 'TECHNICAL' as const,
    specialties: ['Froid commercial'],
    legalEntityId: null,
  },
  {
    name: 'Électricité Fictive',
    service: 'TECHNICAL' as const,
    specialties: ['Électricité', 'Éclairage'],
    legalEntityId: entityA.id,
  },
  {
    name: 'Portes Exemple',
    service: 'TECHNICAL' as const,
    specialties: ['Porte automatique', 'Rideau'],
    legalEntityId: entityB.id,
  },
  {
    name: 'Plomberie Imaginaire',
    service: 'TECHNICAL' as const,
    specialties: ['Plomberie'],
    legalEntityId: null,
  },
  {
    name: 'Sécurité Démo',
    service: 'TECHNICAL' as const,
    specialties: ['Vidéosurveillance', 'Alarme'],
    legalEntityId: entityA.id,
  },
  {
    name: 'Caisses Fictives',
    service: 'IT' as const,
    specialties: ['Caisse', 'Encaissement'],
    legalEntityId: null,
  },
  {
    name: 'Réseau Exemple',
    service: 'IT' as const,
    specialties: ['Réseau', 'Wi-Fi'],
    legalEntityId: entityB.id,
  },
  {
    name: 'Postes Démo',
    service: 'IT' as const,
    specialties: ['Poste', 'Imprimante'],
    legalEntityId: entityA.id,
  },
];
for (const [index, seed] of providerSeeds.entries()) {
  if (await prisma.provider.findFirst({ where: { name: seed.name } })) continue;
  const slug = seed.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]+/g, '-');
  await prisma.provider.create({
    data: {
      ...seed,
      phone: `01 00 00 20 ${String(index + 10)}`,
      contacts: {
        create: [
          {
            name: `Contact ${seed.name}`,
            role: 'Responsable fictif',
            email: `contact@${slug}.example.test`,
            phone: `06 00 00 20 ${String(index + 10)}`,
          },
        ],
      },
      dispatchEmails: {
        create: [{ email: `bons@${slug}.example.test`, legalEntityId: seed.legalEntityId }],
      },
    },
  });
}
out(`  prestataires : ${String(providerSeeds.length)}`);

// ─── Inventaire : quelques matériels par magasin ────────────────────────────────────────────────
if (
  (await prisma.equipment.count({
    where: { storeId: { in: stores.map((store) => store.id) } },
  })) === 0
) {
  await prisma.equipment.createMany({
    data: stores.flatMap((store, index) => [
      {
        storeId: store.id,
        type: 'Meuble froid',
        brand: 'Marque fictive',
        serialNumber: `DEMO-F-${store.gescode}`,
        location: 'Surface de vente',
        installedAt: new Date('2023-03-01'),
      },
      {
        storeId: store.id,
        type: 'Caisse',
        brand: 'Marque fictive',
        serialNumber: `DEMO-C-${store.gescode}`,
        condition: index % 5 === 0 ? ('FAULTY' as const) : ('IN_SERVICE' as const),
        location: 'Ligne de caisses',
      },
    ]),
  });
  out(`  inventaire : ${String(stores.length * 2)} matériels`);
}

// ─── Comptes personnels ─────────────────────────────────────────────────────────────────────────
interface AccountSeed {
  email: string;
  firstName: string;
  role: Role;
  entities: string[];
  personId?: string;
  personal?: string[];
}
const accounts: AccountSeed[] = [
  {
    email: 'admin@example.test',
    firstName: 'Admin',
    role: 'ADMIN',
    entities: [entityA.id, entityB.id],
  },
  {
    email: 'drh@example.test',
    firstName: 'DRH',
    role: 'HQ_HR',
    entities: [entityA.id, entityB.id],
    personal: ['users.manage.limited'],
  },
  {
    email: 'technique@example.test',
    firstName: 'Technique',
    role: 'HQ_TECH',
    entities: [entityA.id, entityB.id],
  },
  {
    email: 'juridique@example.test',
    firstName: 'Juridique',
    role: 'HQ_LEGAL',
    entities: [entityA.id, entityB.id],
  },
  {
    email: 'finance@example.test',
    firstName: 'Finance',
    role: 'HQ_FINANCE',
    entities: [entityA.id, entityB.id],
  },
  {
    email: 'informatique@example.test',
    firstName: 'Informatique',
    role: 'HQ_IT',
    entities: [entityA.id, entityB.id],
  },
  {
    email: 'mr.nord@example.test',
    firstName: 'Marc',
    role: 'MRDR',
    entities: [entityA.id],
    personId: mrNord.id,
  },
  {
    email: 'dr.est@example.test',
    firstName: 'Diane',
    role: 'MRDR',
    entities: [entityB.id],
    personId: dr.id,
  },
];
for (const account of accounts) {
  if (await prisma.user.findUnique({ where: { login: account.email } })) {
    out(`  = ${account.email} (existe déjà, inchangé)`);
    continue;
  }
  await prisma.user.create({
    data: {
      kind: 'PERSON',
      login: account.email,
      firstName: account.firstName,
      lastName: 'Démo',
      role: account.role,
      personId: account.personId ?? null,
      passwordHash,
      passwordChangedAt: new Date(),
      entityAccesses: { create: account.entities.map((legalEntityId) => ({ legalEntityId })) },
      spaceAccesses: { create: (DEFAULT_SPACES[account.role] ?? []).map((space) => ({ space })) },
      permissionGrants: { create: (account.personal ?? []).map((permission) => ({ permission })) },
    },
  });
  out(`  + ${account.email} (${account.role})`);
}

// ─── Comptes magasin (trois, pour la démonstration) ─────────────────────────────────────────────
for (const store of [stores[0], stores[1], stores[7]]) {
  if (!store) continue;
  if (await prisma.user.findUnique({ where: { login: store.gescode } })) {
    out(`  = compte magasin ${store.gescode} (existe déjà, code inchangé)`);
    continue;
  }
  // Hébergé : code aléatoire jeté, jamais affiché ; l'administrateur le génère dans « Comptes ».
  const code = generateStoreAccessCode();
  await prisma.user.create({
    data: {
      kind: 'STORE_ACCOUNT',
      login: store.gescode,
      role: 'STORE',
      passwordHash: await hashSecret(code),
      secretRotatedAt: hostedDev ? null : new Date(),
      entityAccesses: { create: [{ legalEntityId: store.legalEntityId }] },
      storeAccesses: { create: [{ storeId: store.id }] },
    },
  });
  out(
    hostedDev
      ? `  + compte magasin ${store.gescode} : code à générer dans « Comptes »`
      : `  + compte magasin ${store.gescode} : code ${formatStoreAccessCode(code)} (affiché une seule fois)`,
  );
}

// ─── Demandes d'intervention : une cinquantaine, sur tous les statuts (fictives) ──────────────
const STATUSES = [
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
const CLOSED = ['DONE_UNDER_CONTRACT', 'DONE_INVOICED', 'CANCELLED', 'REFUSED'];
const URGENCY_CYCLE = [
  'STANDARD',
  'URGENT',
  'STANDARD',
  'VERY_URGENT',
  'EQUIPMENT_ORDER',
  'STANDARD',
  'BLOCKING',
] as const;
const TYPES = {
  TECHNICAL: [
    'Froid (meuble, chambre froide)',
    'Électricité',
    'Porte automatique / rideau',
    'Plomberie / fuite',
    'Éclairage',
  ],
  IT: ['Caisse / encaissement', 'Imprimante / étiqueteuse', 'Réseau / Wi-Fi'],
  LEGAL_COOWNERSHIP: ['Copropriété / bailleur'],
} as const;

if (
  (await prisma.interventionRequest.count({
    where: { storeId: { in: stores.map((store) => store.id) } },
  })) === 0
) {
  const tech = await prisma.user.findUniqueOrThrow({ where: { login: 'technique@example.test' } });
  const admin = await prisma.user.findUniqueOrThrow({ where: { login: 'admin@example.test' } });
  const providers = await prisma.provider.findMany();
  const openByStore = new Map<string, number>();
  let created = 0;
  for (let index = 0; created < 50 && index < 200; index += 1) {
    const store = stores[index % stores.length];
    if (!store) continue;
    const status = STATUSES[index % STATUSES.length] ?? 'NEW';
    const open = openByStore.get(store.id) ?? 0;
    // Le seed respecte le seuil de blocage (5 demandes non clôturées par magasin).
    if (!CLOSED.includes(status) && open >= 4) continue;
    if (!CLOSED.includes(status)) openByStore.set(store.id, open + 1);
    const service = index % 10 === 9 ? 'LEGAL_COOWNERSHIP' : index % 3 === 2 ? 'IT' : 'TECHNICAL';
    const types = TYPES[service];
    const breakdownType = types[index % types.length] ?? 'Autre';
    const urgency = URGENCY_CYCLE[index % URGENCY_CYCLE.length] ?? 'STANDARD';
    const createdAt = new Date(Date.now() - (index * 3 + 1) * 86_400_000);
    const treated = !['NEW', 'TO_CLARIFY', 'REFUSED'].includes(status);
    const provider = treated
      ? providers.find(
          (item) =>
            item.service === (service === 'IT' ? 'IT' : 'TECHNICAL') &&
            (item.legalEntityId === null || item.legalEntityId === store.legalEntityId),
        )
      : undefined;
    const [{ nextval }] = await prisma.$queryRaw<
      [{ nextval: bigint }]
    >`SELECT nextval('intervention_number_seq')`;
    const number = `${String(createdAt.getFullYear() % 100).padStart(2, '0')}${store.banner === 'FRANPRIX' ? 'FP' : 'MP'}${store.gescode.padStart(4, '0')}${String(nextval).padStart(5, '0')}`;
    const amount = treated && status !== 'CANCELLED' ? 15_000 + ((index * 7919) % 180_000) : null;
    const request = await prisma.interventionRequest.create({
      data: {
        number,
        storeId: store.id,
        service,
        breakdownType,
        urgency,
        description: `${breakdownType} : panne fictive n° ${String(index + 1)} pour la démonstration.`,
        status,
        statusReason:
          status === 'REFUSED'
            ? 'Doublon d’une demande en cours (fictif)'
            : status === 'TO_CLARIFY'
              ? 'Précisez l’emplacement (fictif)'
              : null,
        createdById: admin.id,
        declarantName: 'Prénom Démo',
        declarantRole: 'Adjoint',
        viaSharedAccount: true,
        providerId: provider?.id ?? null,
        amountExcludingTaxCents: amount,
        acceptedAt: treated ? new Date(createdAt.getTime() + 4 * 3_600_000) : null,
        closedAt: CLOSED.includes(status) ? new Date(createdAt.getTime() + 2 * 86_400_000) : null,
        createdAt,
      },
    });
    const events = [
      {
        type: 'CREATED',
        authorLabel: `Magasin ${store.gescode}`,
        declarantName: 'Prénom Démo',
        declarantRole: 'Adjoint',
        viaSharedAccount: true,
        text: request.description,
        visibleToStore: true,
        createdAt,
      },
      ...(status !== 'NEW'
        ? [
            {
              type: 'QUALIFIED',
              authorId: tech.id,
              authorLabel: 'Technique Démo',
              text: request.statusReason,
              data: { to: treated ? 'ACCEPTED' : status },
              visibleToStore: true,
              createdAt: new Date(createdAt.getTime() + 4 * 3_600_000),
            },
          ]
        : []),
      ...(treated && status !== 'ACCEPTED'
        ? [
            {
              type: 'STATUS_CHANGED',
              authorId: tech.id,
              authorLabel: 'Technique Démo',
              data: { to: status },
              visibleToStore: true,
              createdAt: new Date(createdAt.getTime() + 86_400_000),
            },
          ]
        : []),
      ...(treated
        ? [
            {
              type: 'COMMENT',
              authorId: tech.id,
              authorLabel: 'Technique Démo',
              text: 'Note interne fictive du siège.',
              visibleToStore: false,
              createdAt: new Date(createdAt.getTime() + 5 * 3_600_000),
            },
          ]
        : []),
    ];
    await prisma.interventionEvent.createMany({
      data: events.map((event) => ({ requestId: request.id, ...event })),
    });
    if (status === 'DONE_INVOICED' && amount) {
      await prisma.invoice.create({
        data: {
          requestId: request.id,
          reference: `FAC-DEMO-${String(index + 1)}`,
          amountCents: amount,
          invoiceDate: new Date(createdAt.getTime() + 2 * 86_400_000),
          createdById: tech.id,
        },
      });
    }
    created += 1;
  }
  out(`  demandes d’intervention : ${String(created)} (tous les statuts)`);
}

// ─── Flux financier : écarts, fonds de coffre, audits (fictifs) ────────────────────────────────
for (const entity of [entityA, entityB]) {
  for (const [key, value] of [
    [
      `finance.discrepancy.recipients@${entity.id}`,
      [`flux.${entity.code.toLowerCase()}@example.test`],
    ],
    [`mail.mailbox.finance@${entity.id}`, `finance.${entity.code.toLowerCase()}@example.test`],
  ] as const) {
    await prisma.setting.upsert({ where: { key }, create: { key, value }, update: {} });
  }
}
const financeUser = await prisma.user.findUniqueOrThrow({
  where: { login: 'finance@example.test' },
});
const mrUser = await prisma.user.findUniqueOrThrow({ where: { login: 'mr.nord@example.test' } });
const adminUser = await prisma.user.findUniqueOrThrow({ where: { login: 'admin@example.test' } });
const storage = (() => {
  if (process.env.FILE_STORAGE !== 'blob')
    return new DiskFileStorage(process.env.FILE_STORAGE_PATH ?? './storage');
  const config = loadConfig(process.env);
  return BlobFileStorage.fromAccount(
    config.BLOB_ACCOUNT_URL ?? '',
    config.BLOB_CONTAINER ?? '',
    createAzureCredential(config),
  );
})();
const REASONS = ['CASH_JUSTIFIED', 'CASH_TO_JUSTIFY', 'SMART_SAFE_JUSTIFIED'] as const;
const thisYear = new Date().getFullYear();

if (
  (await prisma.cashDiscrepancy.count({
    where: { storeId: { in: stores.map((store) => store.id) } },
  })) === 0
) {
  let count = 0;
  for (let index = 0; index < 30; index += 1) {
    const store = stores[index % stores.length];
    if (!store) continue;
    const entity = store.legalEntityId === entityA.id ? entityA : entityB;
    const date = new Date(Date.now() - (index * 5 + 1) * 86_400_000);
    const day = date.toISOString().slice(0, 10);
    // Écarts positifs (excédents) et négatifs (manques), en centimes exacts.
    const amountCents = (index % 3 === 0 ? 1 : -1) * (150 + ((index * 7_919) % 25_000));
    const reason = REASONS[index % REASONS.length] ?? 'CASH_JUSTIFIED';
    await prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, 'EC', Number(day.slice(0, 4)));
      const summaryKey = generateStorageKey('finance');
      const pdf = await buildDiscrepancySummaryPdf({
        number,
        store,
        entityName: entity.name,
        date: day,
        amountCents,
        reason,
        comment: 'Écart fictif pour la démonstration.',
        declarant: 'Prénom Démo (Adjoint)',
        attachments: [],
        createdAt: date,
      });
      await storage.put(summaryKey, pdf, 'application/pdf');
      const outbox = await tx.mailOutbox.create({
        data: {
          sender: 'finance',
          to: [`flux.${entity.code.toLowerCase()}@example.test`],
          cc: [],
          subject: `Écart de caisse ${number} – ${store.gescode} ${store.name}`,
          text: 'Mail fictif de démonstration (déjà envoyé).',
          status: 'SENT',
          sentAt: date,
          attempts: 1,
        },
      });
      await tx.cashDiscrepancy.create({
        data: {
          number,
          storeId: store.id,
          date: new Date(`${day}T00:00:00Z`),
          amountCents,
          reason,
          comment: 'Écart fictif pour la démonstration.',
          createdById: adminUser.id,
          declarantName: 'Prénom Démo',
          declarantRole: 'Adjoint',
          viaSharedAccount: true,
          recipients: [`flux.${entity.code.toLowerCase()}@example.test`],
          copies: [],
          summaryKey,
          outboxId: outbox.id,
          createdAt: date,
        },
      });
    });
    count += 1;
  }
  out(`  écarts de caisse : ${String(count)} (excédents et manques)`);
}

if (
  (await prisma.safeFundReference.count({
    where: { storeId: { in: stores.map((store) => store.id) } },
  })) === 0
) {
  for (const [index, store] of stores.entries()) {
    const previous = await prisma.safeFundReference.create({
      data: {
        storeId: store.id,
        year: thisYear - 1,
        referenceCents: 120_000 + index * 5_000,
        archivedAt: new Date(`${String(thisYear)}-01-02T08:00:00Z`),
        updatedById: financeUser.id,
      },
    });
    const current = await prisma.safeFundReference.create({
      data: {
        storeId: store.id,
        year: thisYear,
        referenceCents: 150_000 + index * 5_000,
        updatedById: financeUser.id,
      },
    });
    const movements: { type: SafeFundMovementType; amountCents: number }[] = [
      { type: 'CHANGE_ORDER', amountCents: 20_000 },
      { type: 'SCO_EMPTYING', amountCents: 8_500 + index * 100 },
      { type: 'FDC_EMPTYING', amountCents: 4_250 },
      ...(index % 4 === 0 ? [{ type: 'THEFT' as const, amountCents: 3_000 }] : []),
      ...(index % 3 === 0 ? [{ type: 'DISCREPANCY' as const, amountCents: 1_234 }] : []),
    ];
    await prisma.safeFundMovement.createMany({
      data: [
        ...movements.map((movement, position) => ({
          referenceId: current.id,
          date: new Date(
            `${String(thisYear)}-01-${String(10 + position).padStart(2, '0')}T00:00:00Z`,
          ),
          type: movement.type,
          amountCents: movement.amountCents,
          comment: 'Mouvement fictif',
          createdById: financeUser.id,
          createdBy: 'Finance Démo',
        })),
        {
          referenceId: previous.id,
          date: new Date(`${String(thisYear - 1)}-06-15T00:00:00Z`),
          type: 'CHANGE_ORDER' as const,
          amountCents: 10_000,
          comment: 'Mouvement fictif (archivé)',
          createdById: financeUser.id,
          createdBy: 'Finance Démo',
        },
      ],
    });
  }
  out(
    `  fonds de coffre : ${String(stores.length * 2)} références (année en cours et année archivée)`,
  );
}

if (
  (await prisma.financeAudit.count({
    where: { storeId: { in: stores.map((store) => store.id) } },
  })) === 0
) {
  const model = await prisma.financeAuditModel.findFirst({ orderBy: { version: 'desc' } });
  if (model) {
    const sections = model.sections as unknown as AuditSection[];
    const items = sections.flatMap((section) => section.items);
    const thresholds = { satisfactoryMinBp: 9_000, toImproveMinBp: 7_000 };
    // Profils de réponses : tout conforme, quelques écarts, critique non conforme, très dégradé.
    const profiles = [0, 1, 2, 3, 0, 1, 3, 2];
    for (const [index, profile] of profiles.entries()) {
      const store = stores[index % stores.length];
      if (!store) continue;
      const answers: AuditAnswers = {};
      items.forEach((item, position) => {
        const fail =
          profile === 3
            ? position % 2 === 0
            : profile === 2
              ? item.critical && position === 0
              : profile === 1
                ? position === 2
                : false;
        const value =
          item.type === 'COMPLIANCE'
            ? fail
              ? 'NON_COMPLIANT'
              : 'COMPLIANT'
            : item.type === 'YES_NO'
              ? fail
                ? item.expected === 'YES'
                  ? 'NO'
                  : 'YES'
                : (item.expected ?? 'YES')
              : item.type === 'CHOICE'
                ? fail
                  ? (item.options.find((option) => option !== item.expected) ?? null)
                  : (item.expected ?? item.options[0] ?? null)
                : item.type === 'TEXT'
                  ? 'Observation fictive.'
                  : null;
        answers[item.key] = {
          value,
          amountCents: item.type === 'AMOUNT' ? (fail ? 2_500 : (item.expectedCents ?? 0)) : null,
          comment: fail ? 'Constat fictif.' : null,
        };
      });
      const score = computeAuditScore(sections, answers, thresholds);
      const auditDate = new Date(Date.now() - (index * 20 + 3) * 86_400_000);
      const day = auditDate.toISOString().slice(0, 10);
      await prisma.$transaction(async (tx) => {
        const number = await nextNumber(tx, 'AUD', Number(day.slice(0, 4)), 4);
        const audit = await tx.financeAudit.create({
          data: {
            number,
            storeId: store.id,
            modelId: model.id,
            modelSnapshot: { name: model.name, version: model.version, sections: model.sections },
            auditDate: new Date(`${day}T00:00:00Z`),
            auditorId: index % 2 === 0 ? financeUser.id : mrUser.id,
            auditorName: index % 2 === 0 ? 'Finance Démo' : 'Marc Démo',
            status: index === profiles.length - 1 ? 'DRAFT' : 'VALIDATED',
            answers: answers,
            thresholds,
            ...(index === profiles.length - 1
              ? {}
              : {
                  scoreBp: score.scoreBp,
                  level: score.level,
                  compliantCount: score.compliant,
                  nonCompliantCount: score.nonCompliant,
                  criticalItems: score.criticalFailures,
                  validatedAt: auditDate,
                }),
          },
        });
        if (profile > 0) {
          await tx.auditActionPlan.createMany({
            data: [
              {
                auditId: audit.id,
                action: 'Action corrective fictive : former l’équipe à la procédure.',
                priority: profile === 3 ? 'HIGH' : 'MEDIUM',
                // Une échéance passée pour montrer les plans en retard.
                dueDate: new Date(auditDate.getTime() + 10 * 86_400_000),
                owner: 'Directeur du magasin (fictif)',
                status: index % 3 === 0 ? 'DONE' : 'TODO',
                createdById: financeUser.id,
              },
              {
                auditId: audit.id,
                action: 'Contrôle de suivi fictif.',
                priority: 'LOW',
                dueDate: new Date(Date.now() + 30 * 86_400_000),
                owner: 'MR (fictif)',
                status: 'IN_PROGRESS',
                createdById: financeUser.id,
              },
            ],
          });
        }
      });
    }
    out(`  audits de magasin : ${String(profiles.length)} (tous niveaux, un brouillon)`);
  }
}

// ─── RH : demandes de sanction et visites d'inspection, toutes marquées « DÉMO » ──────────────
for (const entity of [entityA, entityB]) {
  const key = `hr.recipients@${entity.id}`;
  await prisma.setting.upsert({
    where: { key },
    create: { key, value: [`rh.${entity.code.toLowerCase()}@example.test`] },
    update: {},
  });
}
if (
  (await prisma.disciplinaryRequest.count({
    where: { storeId: { in: stores.map((store) => store.id) } },
  })) === 0
) {
  const drh = await prisma.user.findUniqueOrThrow({ where: { login: 'drh@example.test' } });
  const steps = [
    ['NEW'],
    ['NEW', 'HR_ANALYSIS'],
    ['NEW', 'HR_ANALYSIS', 'INFO_REQUESTED'],
    ['NEW', 'HR_ANALYSIS', 'CONVOCATION_SENT'],
    ['NEW', 'HR_ANALYSIS', 'CONVOCATION_SENT', 'INTERVIEW_DONE'],
    ['NEW', 'HR_ANALYSIS', 'CONVOCATION_SENT', 'INTERVIEW_DONE', 'SANCTION_NOTIFIED'],
    ['NEW', 'HR_ANALYSIS', 'SANCTION_NOTIFIED'],
    ['NEW', 'HR_ANALYSIS', 'CLOSED_NO_ACTION'],
  ] as const;
  const codes = ['ABSENCE', 'BEHAVIOUR', 'CASH_DISCREPANCY', 'HYGIENE', 'SHELF', 'THEFT'] as const;
  for (let index = 0; index < 12; index += 1) {
    const store = stores[index % stores.length];
    const path: readonly SanctionStatus[] | undefined = steps[index % steps.length];
    if (!store || !path) continue;
    const status = path[path.length - 1] ?? 'NEW';
    const created = new Date(Date.now() - (index * 9 + 2) * 86_400_000);
    const day = (offset: number) =>
      new Date(
        `${new Date(created.getTime() + offset * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`,
      );
    const code = codes[index % codes.length] ?? 'ABSENCE';
    const closed = status === 'SANCTION_NOTIFIED' || status === 'CLOSED_NO_ACTION';
    await prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, 'DS', created.getUTCFullYear());
      const request = await tx.disciplinaryRequest.create({
        data: {
          number,
          storeId: store.id,
          createdById: adminUser.id,
          declarantName: 'Prénom DÉMO',
          declarantRole: 'Directeur (DÉMO)',
          viaSharedAccount: true,
          employeeFirstName: 'DÉMO',
          employeeLastName: `Salarié fictif ${String(index + 1)}`,
          employeeJobTitle: 'Employé (DÉMO)',
          misconductCodes: [code],
          factsDate: day(-3),
          findingDate: day(-2),
          amountCents: code === 'CASH_DISCREPANCY' || code === 'THEFT' ? 2_500 + index * 100 : null,
          description: `[DÉMO] Faits fictifs n° ${String(index + 1)} pour la démonstration.`,
          seriousMisconduct: index % 5 === 0,
          status,
          ...(path.includes('CONVOCATION_SENT') ? { convocationDate: day(3) } : {}),
          ...(path.includes('INTERVIEW_DONE')
            ? {
                interviewDate: day(8),
                interviewSummary: '[DÉMO] Compte rendu fictif.',
                proposedSanction: 'Avertissement (DÉMO)',
              }
            : {}),
          ...(status === 'SANCTION_NOTIFIED'
            ? { decision: index % 2 ? 'WARNING' : 'REMINDER', notifiedAt: day(12) }
            : {}),
          ...(status === 'CLOSED_NO_ACTION' ? { closureReason: '[DÉMO] Motif fictif.' } : {}),
          ...(closed ? { closedAt: day(12) } : {}),
          createdAt: created,
        },
      });
      await tx.disciplinaryEvent.createMany({
        data: path.map((step, position) => ({
          requestId: request.id,
          type:
            position === 0 ? 'CREATED' : step === 'INFO_REQUESTED' ? 'INFO_REQUESTED' : 'STATUS',
          status: step,
          authorId: position === 0 ? null : drh.id,
          authorLabel: position === 0 ? `Magasin ${store.gescode}` : 'DRH DÉMO',
          text: step === 'INFO_REQUESTED' ? '[DÉMO] Merci de joindre le planning fictif.' : null,
          visibleToStore: true,
          createdAt: new Date(created.getTime() + position * 86_400_000),
        })),
      });
      if (path.length > 1)
        await tx.disciplinaryEvent.create({
          data: {
            requestId: request.id,
            type: 'HR_NOTE',
            authorId: drh.id,
            authorLabel: 'DRH DÉMO',
            text: '[DÉMO] Note interne RH fictive.',
            visibleToStore: false,
            createdAt: new Date(created.getTime() + 86_400_000),
          },
        });
    });
  }
  for (let index = 0; index < 3; index += 1) {
    const store = stores[index];
    if (!store) continue;
    const visitDate = new Date(Date.now() - (index * 20 + 4) * 86_400_000);
    await prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, 'IT', visitDate.getUTCFullYear(), 4);
      const visit = await tx.laborInspectionVisit.create({
        data: {
          number,
          storeId: store.id,
          visitDate: new Date(`${visitDate.toISOString().slice(0, 10)}T00:00:00Z`),
          visitTime: '10:00',
          inspectorName: 'Inspecteur DÉMO',
          comment: '[DÉMO] Contrôle fictif des affichages obligatoires.',
          createdById: adminUser.id,
          declarantName: 'Prénom DÉMO',
          declarantRole: 'Directeur (DÉMO)',
          viaSharedAccount: true,
          status: index === 0 ? 'DECLARED' : index === 1 ? 'IN_FOLLOW_UP' : 'CLOSED',
          ...(index === 2 ? { closedAt: visitDate } : {}),
        },
      });
      if (index > 0)
        await tx.inspectionFollowUp.create({
          data: {
            visitId: visit.id,
            status: index === 1 ? 'IN_FOLLOW_UP' : 'CLOSED',
            text: '[DÉMO] Suite fictive donnée par la RH.',
            authorId: drh.id,
            author: 'DRH DÉMO',
          },
        });
    });
  }
  out('  RH : 12 demandes de sanction et 3 visites d’inspection (DÉMO, fictives)');
}

// ─── Juridique : contrôles, TIAC, sinistres et commission de sécurité (DÉMO) ──────────────────
for (const entity of [entityA, entityB]) {
  const key = `legal.recipients@${entity.id}`;
  await prisma.setting.upsert({
    where: { key },
    create: { key, value: [`juridique.${entity.code.toLowerCase()}@example.test`] },
    update: {},
  });
}
if (
  (await prisma.legalCase.count({
    where: { storeId: { in: stores.map((store) => store.id) } },
  })) === 0
) {
  const cases = [
    { kind: 'HYGIENE', status: 'DECLARED' },
    { kind: 'HYGIENE', status: 'FORMAL_NOTICE' },
    { kind: 'HYGIENE', status: 'CLOSED' },
    { kind: 'TIAC', status: 'ANALYSIS' },
    { kind: 'TIAC', status: 'CLOSED' },
    { kind: 'CLAIM', status: 'DECLARED', claimType: 'WATER_DAMAGE' },
    { kind: 'CLAIM', status: 'SENT_TO_INSURER', claimType: 'THEFT' },
    { kind: 'CLAIM', status: 'COMPENSATED', claimType: 'COLD' },
    { kind: 'CLAIM', status: 'DEDUCTIBLE_NO_ACTION', claimType: 'GLASS' },
    { kind: 'CLAIM', status: 'CLOSED', claimType: 'BODILY_INJURY' },
  ] as const;
  const prefixes = { HYGIENE: 'DDPP', TIAC: 'TIAC', CLAIM: 'SIN' } as const;
  for (const [index, item] of cases.entries()) {
    const store = stores[index % stores.length];
    if (!store) continue;
    const date = new Date(Date.now() - (index * 11 + 3) * 86_400_000);
    const day = new Date(`${date.toISOString().slice(0, 10)}T00:00:00Z`);
    const claimType = 'claimType' in item ? item.claimType : 'OTHER';
    await prisma.$transaction(async (tx) => {
      const number = await nextNumber(tx, prefixes[item.kind], date.getUTCFullYear(), 4);
      const created = await tx.legalCase.create({
        data: {
          number,
          kind: item.kind,
          storeId: store.id,
          status: item.status,
          eventDate: day,
          createdById: adminUser.id,
          declarantName: 'Prénom DÉMO',
          declarantRole: 'Directeur (DÉMO)',
          viaSharedAccount: true,
          ...(item.status === 'COMPENSATED' || item.status === 'CLOSED'
            ? { compensationCents: item.kind === 'CLAIM' ? 85_000 + index * 1000 : null }
            : {}),
          ...(item.kind === 'CLAIM' ? { deductibleCents: 30_000 } : {}),
          ...(item.status === 'DEDUCTIBLE_NO_ACTION'
            ? { closureReason: '[DÉMO] Montant sous la franchise.' }
            : {}),
          ...(item.status === 'CLOSED'
            ? { closedAt: new Date(date.getTime() + 20 * 86_400_000) }
            : {}),
          createdAt: date,
          ...(item.kind === 'HYGIENE'
            ? {
                hygiene: {
                  create: {
                    authority: index % 2 ? 'DGCCRF' : 'DDPP',
                    inspectorName: 'Inspecteur DÉMO',
                    controlTypes: ['HYGIENE', 'CONSUMER_DATES'],
                    productsWithdrawn: '[DÉMO] Produits fictifs retirés.',
                    documentsReceived:
                      item.status === 'FORMAL_NOTICE' ? ['FORMAL_NOTICE'] : ['REPORT'],
                    announcedLevel: ['GOOD', 'TO_IMPROVE', 'VERY_GOOD'][index % 3] ?? 'GOOD',
                  },
                },
              }
            : item.kind === 'TIAC'
              ? {
                  tiac: {
                    create: {
                      affectedCount: 2 + index,
                      suspectedProducts: '[DÉMO] Plat préparé fictif.',
                      productsSetAside: true,
                      description: '[DÉMO] Situation fictive.',
                    },
                  },
                }
              : {
                  claim: {
                    create: {
                      claimType,
                      circumstances: '[DÉMO] Circonstances fictives.',
                      estimatedAmountCents: 120_000,
                      ...(claimType === 'BODILY_INJURY'
                        ? {
                            victimCategory: 'CUSTOMER',
                            injuryNature: '[DÉMO] Chute fictive.',
                            emergencyServicesCalled: false,
                            witnessesPresent: true,
                          }
                        : {}),
                    },
                  },
                }),
        },
      });
      await tx.legalEvent.createMany({
        data: [
          {
            caseId: created.id,
            type: 'DECLARED',
            status: 'DECLARED',
            authorLabel: `Magasin ${store.gescode}`,
            visibleToStore: true,
            createdAt: date,
          },
          ...(item.status === 'DECLARED'
            ? []
            : [
                {
                  caseId: created.id,
                  type: 'STATUS',
                  status: item.status,
                  authorLabel: 'Juridique DÉMO',
                  visibleToStore: true,
                  createdAt: new Date(date.getTime() + 86_400_000),
                },
                {
                  caseId: created.id,
                  type: 'NOTE',
                  text: '[DÉMO] Note interne fictive.',
                  authorLabel: 'Juridique DÉMO',
                  visibleToStore: false,
                  createdAt: new Date(date.getTime() + 86_400_000),
                },
              ]),
        ],
      });
    });
  }
  for (const [index, store] of stores.slice(0, 3).entries()) {
    await prisma.safetyCommissionAction.create({
      data: {
        storeId: store.id,
        commissionDate: new Date(Date.now() - 60 * 86_400_000),
        action: `[DÉMO] Action fictive n° ${String(index + 1)} : vérifier les issues de secours.`,
        dueDate: new Date(Date.now() + (index - 1) * 20 * 86_400_000),
        status: index === 2 ? 'DONE' : 'TODO',
        createdById: adminUser.id,
      },
    });
  }
  out('  juridique : 10 déclarations et 3 actions de commission de sécurité (DÉMO, fictives)');
}

// ─── Contenus, documents, contacts (phase 7) : exemples fictifs ; les textes réels sont fournis
// par les services. ───────────────────────────────────────────────────────────────────────────
if ((await prisma.contentPage.count({ where: { slug: { startsWith: 'demo-' } } })) === 0) {
  const pages = [
    {
      space: 'GENERAL',
      slug: 'demo-bienvenue',
      title: '[DÉMO] Bienvenue sur le portail',
      kind: 'PAGE',
      status: 'VALIDATED',
      body: '# Bienvenue\n\nPage **fictive** de démonstration.\n\n- Les procédures sont rangées par espace.\n- Les contacts utiles sont dans [Contacts](/contacts-utiles).\n',
    },
    {
      space: 'HR',
      slug: 'demo-procedure-embauche',
      title: '[DÉMO] Procédure d’embauche',
      kind: 'PROCEDURE',
      status: 'PENDING',
      body: '# Étapes (exemple fictif)\n\n1. Préparer le poste.\n2. Accueillir la personne.\n3. Remettre le livret d’accueil.\n',
    },
    {
      space: 'TECHNICAL',
      slug: 'demo-fiche-froid',
      title: '[DÉMO] Fiche réflexe : panne de froid',
      kind: 'SHEET',
      status: 'VALIDATED',
      body: '## En cas de panne (exemple fictif)\n\n- Relever la température.\n- Déclarer une demande d’intervention « bloquante ».\n',
    },
    {
      space: 'HR',
      slug: 'affichages-obligatoires',
      title: '[DÉMO] Affichages obligatoires',
      kind: 'PAGE',
      status: 'PENDING',
      body: '## Textes à afficher (liste fictive)\n\n- Horaires collectifs\n- Consignes de sécurité\n- Coordonnées de l’inspection du travail (à compléter par les RH)\n',
    },
  ] as const;
  for (const page of pages) {
    const created = await prisma.contentPage.create({
      data: { ...page, updatedBy: 'Démo' },
    });
    await prisma.contentVersion.create({
      data: {
        pageId: created.id,
        version: 1,
        title: page.title,
        status: page.status,
        body: page.body,
        note: 'Version fictive de démonstration',
        createdBy: 'Démo',
      },
    });
  }
  const pdf = (title: string) =>
    render((doc) => {
      doc
        .fontSize(18)
        .text(title)
        .moveDown()
        .fontSize(11)
        .text('Document fictif de démonstration.');
    }, title);
  const documents = [
    { type: 'WELCOME_BOOKLET', title: '[DÉMO] Livret d’accueil', storeId: null },
    { type: 'TECHNICAL_BOOKLET', title: '[DÉMO] Livret technique', storeId: null },
    { type: 'DUERP', title: '[DÉMO] DUERP', storeId: stores[0]?.id ?? null },
  ];
  for (const item of documents) {
    const content = await pdf(item.title);
    const storageKey = generateStorageKey('documents');
    await storage.put(storageKey, content, 'application/pdf');
    await prisma.document.create({
      data: {
        ...item,
        documentDate: new Date(`${String(thisYear)}-01-15T00:00:00Z`),
        storageKey,
        fileName: 'document-demo.pdf',
        contentType: 'application/pdf',
        size: content.length,
        sha256: createHash('sha256').update(content).digest('hex'),
        uploadedById: adminUser.id,
      },
    });
  }
  await prisma.contact.createMany({
    data: [
      {
        category: 'SUPPORT',
        name: '[DÉMO] Support du portail',
        role: 'Assistance aux utilisateurs',
        phone: '01 00 00 00 00',
        email: 'support@example.test',
        order: 1,
      },
      {
        category: 'HEADQUARTERS',
        name: '[DÉMO] Service RH',
        email: 'rh@example.test',
        order: 1,
      },
      {
        category: 'PROVIDER',
        name: '[DÉMO] Dépannage froid Franprix',
        phone: '01 00 00 00 01',
        banner: 'FRANPRIX',
        order: 1,
      },
      {
        category: 'PROVIDER',
        name: '[DÉMO] Dépannage froid Monop’',
        phone: '01 00 00 00 02',
        banner: 'MONOP',
        order: 2,
      },
    ],
  });
  out('  contenus : 4 pages, 3 documents et 4 contacts (DÉMO, fictifs)');
}

out();
out(
  providedPassword
    ? 'Mot de passe des comptes personnels créés : celui de SEED_DEMO_PASSWORD.'
    : `Mot de passe des comptes personnels créés (affiché une seule fois) : ${demoPassword}`,
);
out('La double authentification sera demandée à la première connexion des profils concernés.');
await prisma.$disconnect();
