import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

/** Jeton opaque aléatoire (256 bits par défaut), sûr dans une URL ou un cookie. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Empreinte d'un jeton à forte entropie (sessions, liens) : SHA-256 suffit, pas de sel utile. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Alphabet sans caractères ambigus (ni 0/O, ni 1/I/L) pour les codes saisis à la main. */
export const UNAMBIGUOUS_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode(length: number, alphabet = UNAMBIGUOUS_ALPHABET): string {
  let code = '';
  for (let i = 0; i < length; i += 1) code += alphabet.charAt(randomInt(alphabet.length));
  return code;
}

/**
 * Secrets applicatifs dérivés de la clé maîtresse AUTH_SECRET_KEY (Key Vault en production) :
 * une sous-clé par usage, pour ne jamais réutiliser la même clé à deux fins.
 */
export class SecretBox {
  private readonly encryptionKey: Buffer;
  private readonly pepperKey: Buffer;
  private readonly linkKey: Buffer;

  constructor(masterKeyBase64: string) {
    const master = Buffer.from(masterKeyBase64, 'base64');
    if (master.length !== 32) throw new Error('AUTH_SECRET_KEY doit faire 32 octets.');
    this.encryptionKey = createHmac('sha256', master).update('portail:encryption:v1').digest();
    this.pepperKey = createHmac('sha256', master).update('portail:pepper:v1').digest();
    this.linkKey = createHmac('sha256', master).update('portail:links:v1').digest();
  }

  /** AES-256-GCM ; format « v1.iv.tag.texte » en base64url. */
  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return ['v1', iv, tag, data]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  decrypt(payload: string): string {
    const [version, iv, tag, data] = payload.split('.');
    if (version !== 'v1' || !iv || !tag || !data) throw new Error('Secret chiffré illisible.');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.encryptionKey,
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /**
   * Empreinte poivrée (HMAC) pour des secrets courts comme les codes de secours : sans la clé,
   * une copie de la base ne permet pas de les retrouver par essais.
   */
  pepperedHash(value: string): string {
    return createHmac('sha256', this.pepperKey).update(value).digest('hex');
  }

  /** Signature d'un lien temporaire (pièce jointe) : HMAC avec une sous-clé dédiée. */
  signLink(value: string): string {
    return createHmac('sha256', this.linkKey).update(value).digest('base64url');
  }

  verifyLink(value: string, signature: string): boolean {
    return safeEqual(this.signLink(value), signature);
  }
}
