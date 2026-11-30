import { resetTestDatabase } from './reset-database.js';

/** Base des tests d'intégration, recréée à chaque exécution (voir reset-database.ts). */
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    if (process.env.CI) throw new Error('TEST_DATABASE_URL est obligatoire en CI.');
    process.stdout.write('TEST_DATABASE_URL absent : tests d’intégration base ignorés.\n');
    return;
  }
  await resetTestDatabase(url);
}
