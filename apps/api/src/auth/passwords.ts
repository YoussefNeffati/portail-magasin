import { readFileSync } from 'node:fs';
import argon2 from 'argon2';

/**
 * Paramètres Argon2id (docs/05, ADR 0002) : 64 Mio de mémoire, 3 passes, 4 voies.
 * Au-dessus des minimums OWASP (19 Mio, 2 passes) ; environ 50 à 100 ms par vérification.
 */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65_536,
  timeCost: 3,
  parallelism: 4,
} as const;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export async function hashSecret(secret: string): Promise<string> {
  return argon2.hash(secret, ARGON2_OPTIONS);
}

/** Comparaison à temps constant assurée par argon2.verify. Faux si l'empreinte est illisible. */
export async function verifySecret(hash: string, secret: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, secret);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Vérification factice pour un identifiant inconnu : même coût qu'une vraie vérification,
 * pour que le temps de réponse ne révèle pas l'existence du compte.
 */
export async function verifyAgainstDummy(secret: string): Promise<false> {
  dummyHash ??= hashSecret('compte-inexistant-empreinte-factice');
  await verifySecret(await dummyHash, secret);
  return false;
}

let commonPasswords: Set<string> | undefined;

function loadCommonPasswords(): Set<string> {
  // Copié à côté du bundle par scripts/build.mjs (dist/data/) ; en développement, src/auth/data/.
  const candidates = [new URL('./data/common-passwords.txt', import.meta.url)];
  for (const url of candidates) {
    try {
      return new Set(readFileSync(url, 'utf8').split('\n').filter(Boolean));
    } catch {
      // essai suivant
    }
  }
  throw new Error('Liste des mots de passe courants introuvable (common-passwords.txt).');
}

export function isCommonPassword(password: string): boolean {
  commonPasswords ??= loadCommonPasswords();
  return commonPasswords.has(password.toLowerCase());
}

/**
 * Politique de mot de passe (docs/05) : 12 caractères minimum, pas de mot de passe courant, pas
 * de règle de composition artificielle. Renvoie la liste des problèmes, en français.
 */
export function passwordPolicyIssues(password: string, context: { login?: string } = {}): string[] {
  const issues: string[] = [];
  if (Array.from(password).length < PASSWORD_MIN_LENGTH) {
    issues.push(`Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`);
  }
  if (Array.from(password).length > PASSWORD_MAX_LENGTH) {
    issues.push(`Le mot de passe doit contenir au plus ${PASSWORD_MAX_LENGTH} caractères.`);
  }
  if (issues.length === 0 && isCommonPassword(password)) {
    issues.push('Ce mot de passe est trop courant. Choisissez une phrase ou une suite de mots.');
  }
  const localPart = context.login?.split('@')[0]?.toLowerCase();
  const lower = password.toLowerCase();
  if (
    (localPart && localPart.length >= 4 && lower.includes(localPart)) ||
    ['portailmagasin', 'portail magasin'].some((word) => lower.includes(word))
  ) {
    issues.push('Le mot de passe ne doit pas reprendre votre identifiant ni le nom du portail.');
  }
  return issues;
}
