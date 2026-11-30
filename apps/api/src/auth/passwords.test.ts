import { describe, expect, it } from 'vitest';
import {
  hashSecret,
  isCommonPassword,
  passwordPolicyIssues,
  verifyAgainstDummy,
  verifySecret,
} from './passwords.js';

describe('mots de passe', () => {
  it('hache en Argon2id avec les paramètres documentés et vérifie', async () => {
    const hash = await hashSecret('une phrase de passe fictive');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    expect(await verifySecret(hash, 'une phrase de passe fictive')).toBe(true);
    expect(await verifySecret(hash, 'une autre phrase fictive')).toBe(false);
  });

  it('renvoie faux pour une empreinte illisible', async () => {
    expect(await verifySecret('pas-une-empreinte', 'x')).toBe(false);
  });

  it('fait une vérification factice pour un compte inconnu', async () => {
    expect(await verifyAgainstDummy('n’importe quoi')).toBe(false);
  });

  it('exige 12 caractères minimum, sans règle de composition', () => {
    expect(passwordPolicyIssues('court')).toEqual([
      'Le mot de passe doit contenir au moins 12 caractères.',
    ]);
    expect(passwordPolicyIssues('toutes en minuscules sans chiffre')).toEqual([]);
  });

  it('refuse les mots de passe courants, sans tenir compte de la casse', () => {
    expect(isCommonPassword('AZERTY123456')).toBe(true);
    expect(passwordPolicyIssues('azerty123456')[0]).toMatch(/trop courant/);
  });

  it('refuse un mot de passe qui reprend l’identifiant', () => {
    expect(
      passwordPolicyIssues('jeanne.martin-2026!', { login: 'jeanne.martin@example.test' })[0],
    ).toMatch(/identifiant/);
  });

  it('refuse un mot de passe trop long', () => {
    expect(passwordPolicyIssues('x'.repeat(129))[0]).toMatch(/au plus 128/);
  });
});
