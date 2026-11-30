/**
 * Données de démonstration : uniquement fictives (CLAUDE.md, docs/05). Idempotent : un compte
 * existant n'est pas modifié. Aucun mot de passe en dur : SEED_DEMO_PASSWORD (12 caractères
 * minimum) ou, à défaut, un mot de passe aléatoire affiché une seule fois. Les codes des comptes
 * magasin créés sont affichés une seule fois.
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

const entities = await Promise.all(
  [
    { code: 'DEMO-A', name: 'Entité démo A' },
    { code: 'DEMO-B', name: 'Entité démo B' },
  ].map((entity) =>
    prisma.legalEntity.upsert({ where: { code: entity.code }, create: entity, update: {} }),
  ),
);
const [entityA, entityB] = entities as [(typeof entities)[number], (typeof entities)[number]];

const storeSeeds = [
  {
    gescode: '900001',
    name: 'Magasin démo 1',
    banner: 'FRANPRIX' as const,
    legalEntityId: entityA.id,
  },
  {
    gescode: '900002',
    name: 'Magasin démo 2',
    banner: 'FRANPRIX' as const,
    legalEntityId: entityA.id,
  },
  {
    gescode: '900101',
    name: 'Magasin démo 3',
    banner: 'MONOP' as const,
    legalEntityId: entityB.id,
  },
];
const stores = await Promise.all(
  storeSeeds.map((store) =>
    prisma.store.upsert({ where: { gescode: store.gescode }, create: store, update: {} }),
  ),
);

interface PersonSeed {
  email: string;
  firstName: string;
  role: Role;
  entities: string[];
  stores?: string[];
  personal?: string[];
}
const people: PersonSeed[] = [
  {
    email: 'admin@demo.example',
    firstName: 'Admin',
    role: 'ADMIN',
    entities: [entityA.id, entityB.id],
  },
  {
    email: 'drh@demo.example',
    firstName: 'DRH',
    role: 'HQ_HR',
    entities: [entityA.id, entityB.id],
    personal: ['users.manage.limited'],
  },
  {
    email: 'technique@demo.example',
    firstName: 'Technique',
    role: 'HQ_TECH',
    entities: [entityA.id, entityB.id],
  },
  {
    email: 'mr@demo.example',
    firstName: 'MR',
    role: 'MRDR',
    entities: [entityA.id],
    stores: [stores[0]?.id ?? '', stores[1]?.id ?? ''],
  },
];

out('Données de démonstration (fictives)');
for (const person of people) {
  const existing = await prisma.user.findUnique({ where: { login: person.email } });
  if (existing) {
    out(`  = ${person.email} (existe déjà, inchangé)`);
    continue;
  }
  await prisma.user.create({
    data: {
      kind: 'PERSON',
      login: person.email,
      firstName: person.firstName,
      lastName: 'Démo',
      role: person.role,
      passwordHash,
      passwordChangedAt: new Date(),
      entityAccesses: { create: person.entities.map((legalEntityId) => ({ legalEntityId })) },
      storeAccesses: { create: (person.stores ?? []).map((storeId) => ({ storeId })) },
      spaceAccesses: { create: (DEFAULT_SPACES[person.role] ?? []).map((space) => ({ space })) },
      permissionGrants: { create: (person.personal ?? []).map((permission) => ({ permission })) },
    },
  });
  out(`  + ${person.email} (${person.role})`);
}

for (const store of stores) {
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

out();
out(
  providedPassword
    ? 'Mot de passe des comptes personnels créés : celui de SEED_DEMO_PASSWORD.'
    : `Mot de passe des comptes personnels créés (affiché une seule fois) : ${demoPassword}`,
);
out('La double authentification sera demandée à la première connexion des profils concernés.');
await prisma.$disconnect();
