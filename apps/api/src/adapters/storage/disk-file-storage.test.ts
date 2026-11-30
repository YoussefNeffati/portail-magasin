import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStorage } from './disk-file-storage.js';
import { FileNotFoundError, generateStorageKey, InvalidStorageKeyError } from './file-storage.js';

let root: string;
let storage: DiskFileStorage;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'portail-storage-'));
  storage = new DiskFileStorage(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('DiskFileStorage', () => {
  it('enregistre, relit et supprime un fichier', async () => {
    const key = generateStorageKey('tests');
    const stored = await storage.put(key, Buffer.from('contenu fictif'), 'application/pdf');
    expect(stored).toEqual({ key, contentType: 'application/pdf', size: 14 });
    expect(await storage.exists(key)).toBe(true);

    const file = await storage.get(key);
    expect(file.contentType).toBe('application/pdf');
    expect(file.size).toBe(14);
    expect(await text(file.stream)).toBe('contenu fictif');

    await storage.delete(key);
    expect(await storage.exists(key)).toBe(false);
  });

  it('lève FileNotFoundError pour une clé absente', async () => {
    await expect(storage.get('tests/absent')).rejects.toBeInstanceOf(FileNotFoundError);
  });

  it('ne supprime rien et ne lève rien pour une clé absente', async () => {
    await expect(storage.delete('tests/absent')).resolves.toBeUndefined();
  });

  it.each([
    '../evasion',
    'a/../../b',
    '/etc/passwd',
    'a\\b',
    'Majuscule',
    'a//b',
    'fichier.pdf',
    '',
  ])('refuse la clé %j', async (key) => {
    await expect(storage.put(key, Buffer.from('x'), 'text/plain')).rejects.toBeInstanceOf(
      InvalidStorageKeyError,
    );
    expect(await readdir(root)).toEqual([]);
  });
});

describe('generateStorageKey', () => {
  it('produit une clé opaque datée', () => {
    const key = generateStorageKey('interventions', new Date(Date.UTC(2026, 0, 15)));
    expect(key).toMatch(/^interventions\/2026\/01\/[0-9a-f-]{36}$/);
  });

  it('refuse un préfixe dangereux', () => {
    expect(() => generateStorageKey('../x')).toThrow(InvalidStorageKeyError);
  });
});
