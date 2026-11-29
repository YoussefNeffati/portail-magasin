import { z } from 'zod';

/** Messages de validation Zod en français (API et front). Idempotent. */
export function configureFrenchValidationMessages(): void {
  z.config(z.locales.fr());
}
