import { describe, expect, it, vi } from 'vitest';
import { testConfig, testPrisma } from '../test/helpers.js';
import { createAdapters } from './index.js';
import { ConsoleMailProvider } from './mail/console-mail-provider.js';

const logger = () => ({ info: vi.fn(), warn: vi.fn() });

describe('ConsoleMailProvider', () => {
  it('écrit le mail dans les logs au lieu de l’envoyer', async () => {
    const log = logger();
    await new ConsoleMailProvider(log).send({
      sender: 'noreply',
      to: ['destinataire@example.test'],
      subject: 'Sujet fictif',
      text: 'Corps fictif',
    });
    expect(log.info).toHaveBeenCalledOnce();
    expect(log.info.mock.calls[0]?.[0]).toMatchObject({
      mail: { to: ['destinataire@example.test'], subject: 'Sujet fictif' },
    });
  });
});

describe('createAdapters', () => {
  it('écrit les mails dans un dossier avec MAIL_PROVIDER=file', () => {
    const adapters = createAdapters(testConfig({ MAIL_PROVIDER: 'file' }), logger(), testPrisma());
    expect(adapters.mail.name).toBe('file');
  });

  it('choisit les implémentations locales par défaut', () => {
    const adapters = createAdapters(testConfig(), logger(), testPrisma());
    expect(adapters.mail.name).toBe('console');
    expect(adapters.storage.name).toBe('disk');
    expect(adapters.auth.name).toBe('local');
  });

  it('choisit Graph et Blob par configuration (identité managée, aucun secret)', () => {
    const azure = testConfig({
      MAIL_PROVIDER: 'graph',
      GRAPH_DEFAULT_SENDER: 'portail@example.test',
      GRAPH_ALLOWED_SENDERS: 'portail@example.test',
      FILE_STORAGE: 'blob',
      BLOB_ACCOUNT_URL: 'https://fictif.blob.core.windows.net',
      BLOB_CONTAINER: 'fichiers',
    });
    const adapters = createAdapters(azure, logger(), testPrisma());
    expect(adapters.mail.name).toBe('graph');
    expect(adapters.storage.name).toBe('blob');
  });

  it('avertit si les adaptateurs de développement tournent en production', () => {
    const log = logger();
    // Configuration construite à la main : loadConfig refuse déjà ces adaptateurs en production.
    createAdapters({ ...testConfig(), NODE_ENV: 'production' }, log, testPrisma());
    expect(log.warn).toHaveBeenCalledOnce();
  });
});
