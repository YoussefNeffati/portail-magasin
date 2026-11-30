import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  otpauthUri,
  totpCode,
  totpStep,
  verifyTotp,
} from './totp.js';

// Vecteur de la RFC 6238 (annexe B) : secret ASCII « 12345678901234567890 », SHA-1.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('TOTP (RFC 6238)', () => {
  it('reproduit les vecteurs de test de la RFC (6 derniers chiffres)', () => {
    expect(totpCode(RFC_SECRET, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(RFC_SECRET, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpCode(RFC_SECRET, Math.floor(1234567890 / 30))).toBe('005924');
  });

  it('encode et décode le base32 sans perte', () => {
    const bytes = Buffer.from('secret fictif de test');
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
  });

  it('génère un secret de 160 bits', () => {
    expect(base32Decode(generateTotpSecret())).toHaveLength(20);
  });

  it('accepte le pas courant et ± 1 pas, pas au-delà', () => {
    const now = new Date();
    const step = totpStep(now);
    const secret = generateTotpSecret();
    expect(verifyTotp(secret, totpCode(secret, step), now, null)).toBe(step);
    expect(verifyTotp(secret, totpCode(secret, step - 1), now, null)).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, step + 1), now, null)).toBe(step + 1);
    expect(verifyTotp(secret, totpCode(secret, step + 3), now, null)).toBeNull();
  });

  it('refuse de rejouer un code déjà utilisé', () => {
    const now = new Date();
    const step = totpStep(now);
    const secret = generateTotpSecret();
    expect(verifyTotp(secret, totpCode(secret, step), now, step)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step - 1), now, step)).toBeNull();
  });

  it('refuse un format invalide', () => {
    expect(verifyTotp(generateTotpSecret(), '12a456', new Date(), null)).toBeNull();
  });

  it('produit une URI otpauth avec émetteur et compte', () => {
    expect(otpauthUri('Portail magasin', 'a@example.test', 'ABC')).toMatch(
      /^otpauth:\/\/totp\/Portail%20magasin:a%40example\.test\?secret=ABC&issuer=Portail\+magasin/,
    );
  });
});
