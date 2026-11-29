import { describe, expect, it } from 'vitest';
import { apiErrorSchema, DEFAULT_ERROR_MESSAGES, ERROR_CODES } from './errors.js';

describe('errors', () => {
  it('fournit un message français non vide pour chaque code', () => {
    for (const code of ERROR_CODES) {
      expect(DEFAULT_ERROR_MESSAGES[code].length).toBeGreaterThan(0);
    }
  });

  it('valide le format d’erreur stable', () => {
    const parsed = apiErrorSchema.safeParse({
      error: { code: 'NOT_FOUND', message: 'Introuvable', correlationId: 'abc' },
    });
    expect(parsed.success).toBe(true);
  });

  it('refuse un code inconnu', () => {
    const parsed = apiErrorSchema.safeParse({
      error: { code: 'TEAPOT', message: 'x', correlationId: 'abc' },
    });
    expect(parsed.success).toBe(false);
  });
});
