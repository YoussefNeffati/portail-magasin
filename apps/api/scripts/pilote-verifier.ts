/**
 * Vérification **en lecture seule** avant le pilote (phase 8, tâche 9) : pour chaque magasin
 * pilote, tout ce qui doit être prêt avant le premier jour. Ne crée ni ne modifie rien : les
 * comptes se créent dans l'écran « Comptes » (lien d'activation par mail, action journalisée).
 * Usage : DATABASE_URL=… tsx scripts/pilote-verifier.ts 900001 900002 900101
 */
import { createPrismaClient } from '../src/db.js';

const gescodes = process.argv.slice(2);
const url = process.env.DATABASE_URL;
if (!url || gescodes.length === 0) {
  process.stderr.write(
    'Usage : DATABASE_URL=… tsx scripts/pilote-verifier.ts <gescode> [gescode…]\n',
  );
  process.exit(2);
}

const prisma = createPrismaClient(url);
const lines: string[] = [];
let problems = 0;
const ok = (label: string, condition: boolean, detail = '') => {
  if (!condition) problems += 1;
  lines.push(`  ${condition ? '✔' : '✘'} ${label}${detail ? ` (${detail})` : ''}`);
};

const mailboxes = new Set(
  (
    await prisma.setting.findMany({
      where: { key: { startsWith: 'mail.' } },
      select: { key: true, value: true },
    })
  )
    .filter((row) => typeof row.value === 'string' && row.value.length > 0)
    .map((row) => row.key),
);

for (const gescode of gescodes) {
  const store = await prisma.store.findUnique({
    where: { gescode },
    include: {
      regionalManager: { select: { isActive: true } },
      hrOfficer: { select: { isActive: true } },
    },
  });
  lines.push(`Magasin ${gescode}`);
  if (!store) {
    ok('magasin présent dans le référentiel', false);
    continue;
  }
  ok('magasin actif', store.isActive);
  ok('adresse e-mail du magasin renseignée (activation, mot de passe oublié)', !!store.email);
  ok('MR rattaché et actif', store.regionalManager?.isActive === true);
  ok('RRH rattaché et actif', store.hrOfficer?.isActive === true);
  const account = await prisma.user.findFirst({
    where: { kind: 'STORE_ACCOUNT', storeAccesses: { some: { storeId: store.id } } },
    select: { isActive: true, passwordHash: true, lastLoginAt: true },
  });
  ok('compte magasin créé et actif', account?.isActive === true);
  ok(
    'mot de passe choisi par le magasin (lien d’activation utilisé)',
    !!account?.passwordHash,
    account && !account.passwordHash ? 'en attente d’activation' : '',
  );
  for (const service of ['technical', 'it', 'legal', 'hr', 'finance'])
    ok(
      `boîte d'envoi « ${service} » de l'entité`,
      mailboxes.has(`mail.mailbox.${service}@${store.legalEntityId}`) ||
        mailboxes.has('mail.noReply'),
    );
}

const hq = await prisma.user.findMany({
  where: {
    kind: 'PERSON',
    isActive: true,
    role: { in: ['ADMIN', 'DIRECTION', 'HQ_TECH', 'HQ_IT', 'HQ_HR', 'HQ_LEGAL', 'HQ_FINANCE'] },
  },
  select: { role: true, passwordHash: true },
});
lines.push('Comptes du siège');
for (const role of ['ADMIN', 'HQ_TECH', 'HQ_IT', 'HQ_HR', 'HQ_LEGAL', 'HQ_FINANCE'] as const) {
  const accounts = hq.filter((user) => user.role === role);
  ok(`au moins un compte ${role}`, accounts.length > 0);
  // Double authentification facultative (décision de la DSI) : seule l'activation est vérifiée.
  ok(
    `comptes ${role} activés`,
    accounts.length > 0 && accounts.every((user) => user.passwordHash !== null),
    `${String(accounts.filter((user) => user.passwordHash).length)}/${String(accounts.length)}`,
  );
}

process.stdout.write(
  `${lines.join('\n')}\n\n${problems === 0 ? 'Prêt pour le pilote.' : `${String(problems)} point(s) à régler avant le pilote.`}\n`,
);
await prisma.$disconnect();
process.exit(problems === 0 ? 0 : 1);
