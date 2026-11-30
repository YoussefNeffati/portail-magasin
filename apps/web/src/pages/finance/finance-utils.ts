import { DISCREPANCY_MAX_ATTACHMENT_BYTES, type AuditLevel } from '@portail/shared';
import { preparePhoto } from '../../utils/images';

/** Date du jour (fuseau du navigateur), pour borner les champs de date. */
export function today(): string {
  const now = new Date();
  return `${String(now.getFullYear())}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function formatDay(value: string | null | undefined): string {
  return value ? value.split('-').reverse().join('/') : '—';
}

/** Contenu d'un fichier en base64 (sans l'en-tête « data: »). */
export function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => {
      reject(new Error('Lecture du fichier impossible.'));
    };
    reader.readAsDataURL(file);
  });
}

/** Une photo est réduite pour tenir dans 3 Mo ; un PDF trop lourd est refusé avant l'envoi. */
export async function prepareAttachment(file: File): Promise<File | string> {
  const prepared = file.type.startsWith('image/')
    ? await preparePhoto(file, DISCREPANCY_MAX_ATTACHMENT_BYTES - 100_000)
    : file;
  if (prepared.size > DISCREPANCY_MAX_ATTACHMENT_BYTES)
    return `« ${file.name} » dépasse 3 Mo : réduisez-le avant de l’envoyer.`;
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(prepared.type))
    return `« ${file.name} » : seuls les PDF et les images JPEG ou PNG sont acceptés.`;
  return prepared;
}

export const LEVEL_TONE: Readonly<Record<AuditLevel, string>> = {
  SATISFACTORY: 'tone-done',
  TO_IMPROVE: 'tone-pending',
  UNSATISFACTORY: 'badge-danger',
};
