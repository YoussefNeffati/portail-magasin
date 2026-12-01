/**
 * Volume de données **fictives** pour le test de charge (phase 8, tâche 8) : 70 magasins sur deux
 * entités, un compte par magasin, des comptes du siège, et trois ans d'historique.
 * Usage : CHARGE_DATABASE_URL=…/portail_charge tsx scripts/charge-volume.ts <fichier_identifiants>
 * La base doit se terminer par « _charge » (jamais une base réelle). Les identifiants générés sont
 * écrits dans le fichier donné (hors dépôt), lu par scripts/charge/charge.ts.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createPrismaClient } from '../src/db.js';
import {
  createEntity,
  createPerson,
  createStoreAccount,
  TEST_PASSWORD,
} from '../src/test/fixtures.js';

const url = process.env.CHARGE_DATABASE_URL;
const output = process.argv[2];
if (!url || !/_charge(\?|$)/.test(url) || !output) {
  process.stderr.write(
    'Usage : CHARGE_DATABASE_URL=…_charge tsx scripts/charge-volume.ts <fichier>\n',
  );
  process.exit(2);
}

const STORES = 70;
const YEARS = 3;
const prisma = createPrismaClient(url);
const started = Date.now();
const day = (offset: number) => new Date(Date.now() - offset * 86_400_000);
const pick = <T>(items: readonly T[]): T => items[randomInt(items.length)] as T;

const entities = [await createEntity(prisma, 'Charge A'), await createEntity(prisma, 'Charge B')];
const stores = [];
for (let index = 0; index < STORES; index += 1) {
  const entity = entities[index < 45 ? 0 : 1];
  if (!entity) throw new Error('entité absente');
  stores.push(
    await prisma.store.create({
      data: {
        gescode: String(800_000 + index),
        name: `Magasin charge ${String(index + 1)}`,
        banner: index < 45 ? 'FRANPRIX' : 'MONOP',
        legalEntityId: entity.id,
      },
    }),
  );
}
const accounts = [];
for (const store of stores) accounts.push(await createStoreAccount(prisma, store));
const hq = [];
for (const role of [
  'ADMIN',
  'HQ_TECH',
  'HQ_IT',
  'HQ_FINANCE',
  'HQ_HR',
  'HQ_LEGAL',
  'DIRECTION',
] as const)
  hq.push({
    role,
    ...(await createPerson(prisma, {
      role,
      legalEntityIds: entities.map((entity) => entity.id),
      mfa: true,
    })),
  });
const author = hq[0]?.user.id ?? '';

// Historique : environ 8 demandes d'intervention et 4 écarts par magasin et par mois.
const months = YEARS * 12;
// Historique réaliste : tout est clôturé, sauf deux demandes récentes par magasin (le seuil de
// blocage, 5 demandes non clôturées, reste atteignable pendant le test).
const CLOSED = ['DONE_INVOICED', 'DONE_UNDER_CONTRACT', 'REFUSED', 'CANCELLED'] as const;
const OPEN = ['ACCEPTED', 'INTERVENTION_REQUESTED'] as const;
let sequence = 0;
for (const store of stores) {
  await prisma.interventionRequest.createMany({
    data: Array.from({ length: months * 8 }, (_, index) => {
      sequence += 1;
      const open = index < 2;
      return {
        number: `CH-${String(sequence).padStart(7, '0')}`,
        storeId: store.id,
        service: pick(['TECHNICAL', 'IT'] as const),
        breakdownType: pick(['Froid', 'Éclairage', 'Caisse', 'Réseau']),
        urgency: pick(['URGENT', 'STANDARD', 'VERY_URGENT'] as const),
        description: 'Demande fictive générée pour le test de charge.',
        status: open ? pick(OPEN) : pick(CLOSED),
        createdById: author,
        createdAt: day(open ? randomInt(20) : 30 + randomInt(months * 30 - 30)),
      };
    }),
  });
  await prisma.cashDiscrepancy.createMany({
    data: Array.from({ length: months * 4 }, () => {
      sequence += 1;
      return {
        number: `CHE-${String(sequence).padStart(7, '0')}`,
        storeId: store.id,
        date: day(randomInt(months * 30)),
        amountCents: (randomInt(2) === 0 ? -1 : 1) * randomInt(100, 20_000),
        reason: pick(['CASH_JUSTIFIED', 'CASH_TO_JUSTIFY', 'SMART_SAFE_JUSTIFIED'] as const),
        createdById: author,
        summaryKey: `charge/${randomUUID()}.pdf`,
        outboxId: randomUUID(),
      };
    }),
  });
  await prisma.legalCase.createMany({
    data: Array.from({ length: YEARS * 2 }, () => {
      sequence += 1;
      return {
        number: `CHL-${String(sequence).padStart(7, '0')}`,
        kind: pick(['HYGIENE', 'TIAC', 'CLAIM'] as const),
        storeId: store.id,
        eventDate: day(randomInt(months * 30)),
        createdById: author,
      };
    }),
  });
}
// Journal d'audit : environ 200 000 lignes (lectures et écritures de trois ans).
for (let batch = 0; batch < 20; batch += 1)
  await prisma.auditLog.createMany({
    data: Array.from({ length: 10_000 }, () => ({
      action: pick(['read', 'auth.login', 'intervention.create', 'finance.discrepancy.create']),
      outcome: 'SUCCESS' as const,
      actorUserId: author,
      occurredAt: day(randomInt(months * 30)),
    })),
  });

writeFileSync(
  output,
  JSON.stringify(
    {
      stores: accounts.map((account) => ({ login: account.gescode, secret: account.accessCode })),
      hq: hq.map((person) => ({
        role: person.role,
        login: person.email,
        password: TEST_PASSWORD,
        mfaSecret: person.mfaSecret,
      })),
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
process.stdout.write(
  `Volume créé en ${String(Math.round((Date.now() - started) / 1000))} s : ${String(STORES)} magasins, ${String(sequence)} dossiers, 200 000 lignes d'audit.\n`,
);
await prisma.$disconnect();
