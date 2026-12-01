import { describe, expect, it } from 'vitest';
import { randomCode, SecretBox, UNAMBIGUOUS_ALPHABET, safeEqual } from './crypto.js';

const KEY = Buffer.alloc(32, 3).toString('base64');

describe('SecretBox', () => {
  it('chiffre et déchiffre (AES-256-GCM), avec un IV différent à chaque fois', () => {
    const box = new SecretBox(KEY);
    const a = box.encrypt('secret fictif');
    const b = box.encrypt('secret fictif');
    expect(a).not.toBe(b);
    expect(a).not.toContain('secret fictif');
    expect(box.decrypt(a)).toBe('secret fictif');
  });

  it('détecte une altération', () => {
    const box = new SecretBox(KEY);
    const parts = box.encrypt('secret fictif').split('.');
    parts[3] = Buffer.from('autre chose').toString('base64url');
    expect(() => box.decrypt(parts.join('.'))).toThrow();
  });

  it('refuse une autre clé', () => {
    const payload = new SecretBox(KEY).encrypt('secret fictif');
    expect(() => new SecretBox(Buffer.alloc(32, 4).toString('base64')).decrypt(payload)).toThrow();
  });

  it('produit une empreinte poivrée stable, dépendante de la clé', () => {
    const box = new SecretBox(KEY);
    expect(box.pepperedHash('CODE')).toBe(box.pepperedHash('CODE'));
    expect(new SecretBox(Buffer.alloc(32, 9).toString('base64')).pepperedHash('CODE')).not.toBe(
      box.pepperedHash('CODE'),
    );
  });

  it('refuse une clé de mauvaise taille', () => {
    expect(() => new SecretBox(Buffer.alloc(16).toString('base64'))).toThrow();
  });
});

describe('codes aléatoires (codes de secours)', () => {
  it('n’utilise aucun caractère ambigu', () => {
    const code = randomCode(16);
    expect(code).toMatch(new RegExp(`^[${UNAMBIGUOUS_ALPHABET}]+$`));
    expect(code).not.toMatch(/[01OIL]/);
  });

  it('ne produit pas deux fois le même code', () => {
    const codes = new Set(Array.from({ length: 200 }, () => randomCode(16)));
    expect(codes.size).toBe(200);
  });

  it('compare à temps constant', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
