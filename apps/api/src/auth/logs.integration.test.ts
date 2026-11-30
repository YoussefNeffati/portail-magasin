import { Writable } from 'node:stream';
import { pino } from 'pino';
import { expect, it } from 'vitest';
import { REDACTED_PATHS } from '../logger.js';
import {
  createEntity,
  createPerson,
  createStore,
  createStoreAccount,
  nextTotp,
  TEST_PASSWORD,
  TestClient,
} from '../test/fixtures.js';
import { describeDb, MemoryMailbox, testApp, testPrisma } from '../test/helpers.js';

const prisma = testPrisma();

describeDb('journaux applicatifs', () => {
  it('ne contiennent ni mot de passe, ni code, ni jeton, ni empreinte', async () => {
    let output = '';
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        output += chunk.toString();
        callback();
      },
    });
    const logger = pino(
      { level: 'trace', redact: { paths: REDACTED_PATHS, censor: '[masqué]' } },
      sink,
    );
    const mailbox = new MemoryMailbox();
    const app = await testApp({ logger, mailbox });

    const entity = await createEntity(prisma);
    const person = await createPerson(prisma, { role: 'HQ_TECH', legalEntityIds: [entity.id] });
    const client = new TestClient(app);
    await client.login(person.email, 'mauvais mot de passe fictif');
    await client.login(person.email, TEST_PASSWORD);
    const { manualKey } = (await client.post('/auth/mfa/enrollment')).json<{ manualKey: string }>();
    const { backupCodes } = (
      await client.post('/auth/mfa/enrollment/confirm', { code: nextTotp(manualKey, 0) })
    ).json<{
      backupCodes: string[];
    }>();
    await app.inject({
      method: 'POST',
      url: '/auth/password-reset/request',
      payload: { email: person.email },
    });
    const resetToken = mailbox.linkTokenTo(person.email) ?? 'absent';
    const store = await createStore(prisma, entity.id);
    const account = await createStoreAccount(prisma, store);
    await new TestClient(app).login(account.gescode, account.accessCode);
    await app.close();

    expect(output.length).toBeGreaterThan(0);
    for (const secret of [
      TEST_PASSWORD,
      'mauvais mot de passe fictif',
      manualKey,
      resetToken,
      account.accessCode,
      ...backupCodes,
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).not.toContain('$argon2');
    expect(output).not.toContain(client.cookie?.split('=')[1] ?? 'absent');
  });
});
