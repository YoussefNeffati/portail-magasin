import { randomCode } from './crypto.js';

/** 16 caractères parmi 31 : environ 79 bits d'entropie (docs/05 exige 12 caractères minimum). */
export const STORE_CODE_LENGTH = 16;

/** Code d'accès d'un compte magasin, généré par le serveur et affiché une seule fois. */
export function generateStoreAccessCode(): string {
  return randomCode(STORE_CODE_LENGTH);
}

/** Affichage lisible : groupes de 4 séparés par des tirets. */
export function formatStoreAccessCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

/** La saisie tolère espaces, tirets et minuscules. */
export function normalizeStoreAccessCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}
