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
      /GRAPH_DEFAULT_SENDER : obligatoire quand MAIL_PROVIDER=graph/,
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

  describe('production (revue de sécurité 2026-12)', () => {
    const production = {
      ...TEST_ENV,
      NODE_ENV: 'production',
      APP_BASE_URL: 'https://portail.example.test',
      MAIL_PROVIDER: 'graph',
      GRAPH_DEFAULT_SENDER: 'portail@example.test',
      GRAPH_ALLOWED_SENDERS: 'portail@example.test',
      ALLOW_SIMULATED_MALWARE_SCANNER: 'true',
    };

    it('accepte une configuration de production complète', () => {
      expect(loadConfig(production).NODE_ENV).toBe('production');
    });

    it('refuse les mails simulés, qui écriraient les jetons dans les journaux', () => {
      for (const provider of ['console', 'file'])
        expect(() => loadConfig({ ...production, MAIL_PROVIDER: provider })).toThrow(
          /MAIL_PROVIDER : seul graph est autorisé en production/,
        );
    });

    it('refuse une adresse en http (cookies sans Secure)', () => {
      expect(() =>
        loadConfig({ ...production, APP_BASE_URL: 'http://portail.example.test' }),
      ).toThrow(/APP_BASE_URL : doit être en https/);
    });

    it('exige d’accepter explicitement l’antivirus simulé', () => {
      expect(() =>
        loadConfig({ ...production, ALLOW_SIMULATED_MALWARE_SCANNER: undefined }),
      ).toThrow(/ALLOW_SIMULATED_MALWARE_SCANNER/);
    });

    it('accepte Defender for Storage sans dérogation, avec un compte de stockage', () => {
      const defender = {
        ...production,
        ALLOW_SIMULATED_MALWARE_SCANNER: undefined,
        MALWARE_SCANNER: 'defender',
        BLOB_ACCOUNT_URL: 'https://compte.blob.core.windows.net/',
        BLOB_CONTAINER: 'fichiers',
      };
      const config = loadConfig(defender);
      expect(config.MALWARE_SCANNER).toBe('defender');
      expect(config.DEFENDER_SCAN_CONTAINER).toBe('analyse');
      expect(() => loadConfig({ ...defender, BLOB_ACCOUNT_URL: undefined })).toThrow(
        /BLOB_ACCOUNT_URL/,
      );
    });

    it('ne fait confiance à aucun mandataire par défaut', () => {
      expect(loadConfig(production).TRUST_PROXY_HOPS).toBe(0);
    });
  });

  it('Graph : secret client complet ou absent (identité managée)', () => {
    const graph = {
      ...TEST_ENV,
      MAIL_PROVIDER: 'graph',
      GRAPH_DEFAULT_SENDER: 'portail@example.test',
      GRAPH_ALLOWED_SENDERS: 'portail@example.test',
    };
    expect(loadConfig(graph).MAIL_PROVIDER).toBe('graph');
    expect(() => loadConfig({ ...graph, GRAPH_CLIENT_ID: 'fictif' })).toThrow(/vont ensemble/);
  });
});
