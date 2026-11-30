import { z } from 'zod';

const declarantText = z
  .string()
  .trim()
  .min(1, 'Champ obligatoire.')
  .max(80, '80 caractères au maximum.');

/**
 * Nom du déclarant : obligatoire pour toute écriture depuis un compte magasin partagé (CLAUDE.md,
 * docs/05). Les modules l'ajoutent à leurs schémas sous la clé `declarant` ; le serveur vérifie
 * sa présence avec `declarantColumns` (apps/api/src/declarant.ts).
 */
export const declarantSchema = z.object({
  firstName: declarantText,
  lastName: declarantText,
  jobTitle: declarantText,
});
export type Declarant = z.infer<typeof declarantSchema>;
