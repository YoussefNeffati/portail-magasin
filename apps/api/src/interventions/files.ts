import { createHash } from 'node:crypto';

/** Types acceptés (docs/05) : reconnus par leur contenu, jamais par l'extension ni l'en-tête. */
export const ALLOWED_TYPES = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;
export type AllowedType = keyof typeof ALLOWED_TYPES;

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Type réel d'après les premiers octets (signature), ou null s'il n'est pas dans la liste blanche. */
export function sniffType(content: Buffer): AllowedType | null {
  if (content.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (content.length > 3 && content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff)
    return 'image/jpeg';
  if (content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  return null;
}

/** Nom affiché nettoyé (le fichier stocké a toujours un nom régénéré par le serveur). */
export function displayName(raw: string | undefined, type: AllowedType): string {
  // Seul le dernier segment compte : « ../../dossier/photo.JPG » devient « photo ».
  const base =
    (raw ?? '')
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.[^.]*$/, '')
      .normalize('NFC')
      .replace(/[^\p{L}\p{N} _().-]/gu, '')
      .trim()
      .slice(0, 80) ?? '';
  return `${base || 'piece-jointe'}.${ALLOWED_TYPES[type]}`;
}

export function sha256Hex(content: Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Durée de validité d'un lien de téléchargement signé. */
export const LINK_TTL_SECONDS = 300;
