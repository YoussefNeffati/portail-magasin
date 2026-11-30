/**
 * Données de démonstration : uniquement fictives (CLAUDE.md, docs/05). Noms, adresses, e-mails
 * (domaine example.test) et téléphones sont inventés. Idempotent : ce qui existe déjà n'est pas
 * modifié. Aucun mot de passe en dur : SEED_DEMO_PASSWORD (12 caractères minimum) ou, à défaut,
 * un mot de passe aléatoire affiché une seule fois. Les codes des comptes magasin créés sont
 * affichés une seule fois.
 */
import type { Role } from '@portail/shared';
import { randomCode } from '../src/auth/crypto.js';
import { hashSecret, passwordPolicyIssues } from '../src/auth/passwords.js';
import { formatStoreAccessCode, generateStoreAccessCode } from '../src/auth/store-codes.js';
import { createPrismaClient } from '../src/db.js';
import { DEFAULT_SPACES } from '../src/policy/defaults.js';

if (process.env.NODE_ENV === 'production') {
  process.stderr.write('seed:demo est interdit avec NODE_ENV=production.\n');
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
  const code = generateStoreAccessCode();
  await prisma.user.create({
    data: {
      kind: 'STORE_ACCOUNT',
      login: store.gescode,
      role: 'STORE',
      passwordHash: await hashSecret(code),
      secretRotatedAt: new Date(),
      entityAccesses: { create: [{ legalEntityId: store.legalEntityId }] },
      storeAccesses: { create: [{ storeId: store.id }] },
    },
  });
  out(
    `  + compte magasin ${store.gescode} : code ${formatStoreAccessCode(code)} (affiché une seule fois)`,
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

out();
out(
  providedPassword
    ? 'Mot de passe des comptes personnels créés : celui de SEED_DEMO_PASSWORD.'
    : `Mot de passe des comptes personnels créés (affiché une seule fois) : ${demoPassword}`,
);
out('La double authentification sera demandée à la première connexion des profils concernés.');
await prisma.$disconnect();
