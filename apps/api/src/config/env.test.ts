import { describe, expect, it } from 'vitest';
import { TEST_ENV } from '../test/helpers.js';
import { ConfigError, loadConfig } from './env.js';

describe('loadConfig', () => {
  it('applique les valeurs par défaut', () => {
    const config = loadConfig(TEST_ENV);
    expect(config.PORT).toBe(3000);
    expect(config.HOST).toBe('127.0.0.1');
    expect(config.MAIL_PROVIDER).toBe('console');
    expect(config.FILE_STORAGE).toBe('disk');
  });

  it('échoue avec un message clair si une variable obligatoire manque', () => {
    const { DATABASE_URL: _omitted, ...env } = TEST_ENV;
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(/DATABASE_URL : variable obligatoire absente/);
  });

  it('traite une valeur vide comme absente', () => {
    expect(() => loadConfig({ ...TEST_ENV, APP_BASE_URL: '' })).toThrow(
      /APP_BASE_URL : variable obligatoire absente/,
    );
  });

  it('signale une valeur invalide sans la recopier', () => {
    try {
      loadConfig({ ...TEST_ENV, DATABASE_URL: 'mysql://secret-value' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).toMatch(/DATABASE_URL : valeur invalide/);
      expect((error as Error).message).not.toContain('secret-value');
    }
  });

  it('exige les identifiants Graph quand MAIL_PROVIDER=graph', () => {
    expect(() => loadConfig({ ...TEST_ENV, MAIL_PROVIDER: 'graph' })).toThrow(
      /GRAPH_CLIENT_SECRET : obligatoire quand MAIL_PROVIDER=graph/,
    );
  });

  it('exige le compte Blob quand FILE_STORAGE=blob', () => {
    expect(() => loadConfig({ ...TEST_ENV, FILE_STORAGE: 'blob' })).toThrow(
      /BLOB_CONTAINER : obligatoire quand FILE_STORAGE=blob/,
    );
  });

  it('refuse un port hors limites', () => {
    expect(() => loadConfig({ ...TEST_ENV, PORT: '70000' })).toThrow(/PORT : valeur invalide/);
  });
});
