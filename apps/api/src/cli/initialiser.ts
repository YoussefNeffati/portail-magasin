/**
 * Initialisation d'un environnement vide : entités juridiques et premier administrateur.
 *
 * Sur Azure (console SSH de l'App Service, réglages de l'application déjà chargés) :
 *   node apps/api/dist/initialiser.js --email prenom.nom@entreprise.fr --prenom Prénom --nom Nom \
 *     --entite "CODE1=Raison sociale 1" --entite "CODE2=Raison sociale 2"
 * En local : pnpm --filter @portail/api initialiser -- (mêmes options)
 *
 * L'administrateur reçoit un lien d'activation par mail ; aucun mot de passe n'est saisi ni affiché.
 * Refusé si un administrateur a déjà activé son compte (voir users/initialisation.ts).
 */
import { parseArgs } from 'node:util';
import { createAdapters, createAzureCredential, postgresTokenProvider } from '../adapters/index.js';
import { ConfigError, loadConfig } from '../config/env.js';
import { createPrismaClient } from '../db.js';
import { AppError } from '../errors.js';
import { createLogger } from '../logger.js';
import { createServices } from '../services.js';
import { initialiserPortail } from '../users/initialisation.js';

const write = (text: string) => process.stdout.write(`${text}\n`);
const fail = (text: string, code = 1): never => {
  process.stderr.write(`${text}\n`);
  process.exit(code);
};

let args: ReturnType<typeof parseOptions>;
function parseOptions() {
  return parseArgs({
    options: {
      email: { type: 'string' },
      prenom: { type: 'string' },
      nom: { type: 'string' },
      entite: { type: 'string', multiple: true },
    },
    strict: true,
  }).values;
}
try {
  args = parseOptions();
} catch (error) {
  fail(`Option invalide : ${(error as Error).message}`, 2);
  throw error;
}

const entities = (args.entite ?? []).map((value) => {
  const separator = value.indexOf('=');
  if (separator <= 0) fail(`--entite attend « CODE=Raison sociale » (reçu « ${value} »).`, 2);
  return { code: value.slice(0, separator), name: value.slice(separator + 1) };
});
if (!args.email || !args.prenom || !args.nom || entities.length === 0)
  fail(
    'Usage : initialiser --email <adresse> --prenom <prénom> --nom <nom> --entite "CODE=Raison sociale" [--entite …]',
    2,
  );

let config: ReturnType<typeof loadConfig>;
try {
  config = loadConfig(process.env);
} catch (error) {
  if (error instanceof ConfigError) fail(error.message, 2);
  throw error;
}
const logger = createLogger(config);
const prisma = createPrismaClient(
  config.DATABASE_URL,
  config.DATABASE_AUTH === 'managed-identity'
    ? postgresTokenProvider(createAzureCredential(config))
    : undefined,
);
const services = createServices(config, prisma, createAdapters(config, logger, prisma), logger);

try {
  const result = await initialiserPortail(services, {
    entities,
    admin: { email: args.email ?? '', firstName: args.prenom ?? '', lastName: args.nom ?? '' },
  });
  if (result.outcome === 'resent') {
    write(
      `Le compte ${result.admin} n’a pas encore été activé : un nouveau lien lui a été envoyé.`,
    );
  } else {
    if (result.entitiesCreated.length > 0)
      write(`Entités créées : ${result.entitiesCreated.join(', ')}.`);
    if (result.entitiesKept.length > 0)
      write(`Entités déjà présentes, inchangées : ${result.entitiesKept.join(', ')}.`);
    write(`Administrateur ${result.admin} créé : lien d’activation envoyé par mail.`);
  }
  write(
    'Les autres comptes se créent ensuite dans « Comptes » (ou par import « Comptes utilisateurs »).',
  );
} catch (error) {
  if (error instanceof AppError) fail(`Refusé : ${error.message}`);
  if (error instanceof Error && error.name === 'ZodError')
    fail(`Données invalides : ${error.message}`, 2);
  throw error;
} finally {
  await prisma.$disconnect();
}
