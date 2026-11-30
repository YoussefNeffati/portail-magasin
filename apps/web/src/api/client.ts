import { apiErrorSchema, type ErrorCode, type FieldIssue } from '@portail/shared';
import type { z } from 'zod';

/** Erreur renvoyée par l'API, au format stable défini dans @portail/shared. */
export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | 'NETWORK_ERROR',
    message: string,
    readonly details: FieldIssue[] = [],
  ) {
    super(message);
    this.name = 'ApiClientError';
  }

  /** Message d'un champ précis (ex. « password »), pour l'afficher sous le champ. */
  fieldMessage(path: string): string | undefined {
    return this.details.find((detail) => detail.path === path)?.message;
  }
}

let csrfToken: string | undefined;

/** Jeton CSRF de la session courante, fourni par GET /auth/session. */
export function setCsrfToken(token: string | undefined): void {
  csrfToken = token;
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  schema?: z.ZodType<T>;
  signal?: AbortSignal;
  /** Fichier envoyé tel quel (corps binaire), avec son nom dans l'en-tête x-file-name. */
  file?: File;
}

/**
 * Appel à l'API sur la même origine : le cookie de session part automatiquement, le jeton CSRF
 * est ajouté aux requêtes qui modifient des données. Le front n'est jamais la source des droits.
 */
export async function api<T = unknown>(path: string, options: RequestOptions<T> = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.file) {
    headers['content-type'] = options.file.type || 'application/octet-stream';
    headers['x-file-name'] = encodeURIComponent(options.file.name);
  }
  if (UNSAFE.has(method) && csrfToken) headers['x-csrf-token'] = csrfToken;

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.file ? { body: options.file } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Connexion au serveur impossible. Vérifiez le réseau.',
    );
  }

  if (response.status === 204) return undefined as T;
  const payload: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(payload);
    if (parsed.success) {
      const { code, message, details } = parsed.data.error;
      throw new ApiClientError(response.status, code, message, details ?? []);
    }
    throw new ApiClientError(
      response.status,
      'INTERNAL_ERROR',
      'Une erreur inattendue est survenue.',
    );
  }
  return options.schema ? options.schema.parse(payload) : (payload as T);
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiClientError ? error.message : 'Une erreur inattendue est survenue.';
}
