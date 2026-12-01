import { describe, expect, it, vi } from 'vitest';
import { testConfig, testPrisma } from '../test/helpers.js';
import { AdapterNotAvailableError, createAdapters } from './index.js';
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

  it('refuse explicitement Graph et Blob tant qu’ils ne sont pas implémentés', () => {
    const graph = testConfig({
      MAIL_PROVIDER: 'graph',
      GRAPH_TENANT_ID: 'fictif',
      GRAPH_CLIENT_ID: 'fictif',
      GRAPH_CLIENT_SECRET: 'fictif',
    });
    expect(() => createAdapters(graph, logger(), testPrisma())).toThrow(AdapterNotAvailableError);
    const blob = testConfig({
      FILE_STORAGE: 'blob',
      BLOB_ACCOUNT_URL: 'https://fictif.example.test',
      BLOB_CONTAINER: 'fictif',
    });
    expect(() => createAdapters(blob, logger(), testPrisma())).toThrow(AdapterNotAvailableError);
  });

  it('avertit si les adaptateurs de développement tournent en production', () => {
    const log = logger();
    // Configuration construite à la main : loadConfig refuse déjà ces adaptateurs en production.
    createAdapters({ ...testConfig(), NODE_ENV: 'production' }, log, testPrisma());
    expect(log.warn).toHaveBeenCalledOnce();
  });
});
