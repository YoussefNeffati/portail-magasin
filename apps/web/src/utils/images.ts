/** Dimension maximale d'une photo après réduction (pixels, plus grand côté). */
const MAX_DIMENSION = 2000;

/**
 * Réduit une photo avant l'envoi (F4 : 2 Mo par défaut) : redimensionnement et réencodage JPEG.
 * Le réencodage par le navigateur supprime aussi les métadonnées EXIF (position GPS…). Un PDF
 * ou une image déjà assez légère est envoyé tel quel.
 */
export async function preparePhoto(file: File, maxBytes: number): Promise<File> {
  if (!file.type.startsWith('image/') || typeof createImageBitmap !== 'function') return file;
  if (file.size <= maxBytes && file.type === 'image/jpeg' && file.size < 500_000) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) return file;
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', quality);
    });
    if (blob && (blob.size <= maxBytes || quality === 0.45)) {
      return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
    }
  }
  return file;
}

export function formatBytes(bytes: number): string {
  return bytes < 1_000_000
    ? `${String(Math.round(bytes / 1000))} ko`
    : `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} Mo`;
}
