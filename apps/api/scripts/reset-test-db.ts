// Recrée une base de test (nom en « _test » obligatoire) : utilisé par les tests de bout en bout.
import { resetTestDatabase } from '../src/test/reset-database.js';

const url = process.argv[2];
if (!url) {
  process.stderr.write('Usage : tsx scripts/reset-test-db.ts <url postgresql …_test>\n');
  process.exit(1);
}
await resetTestDatabase(url);
