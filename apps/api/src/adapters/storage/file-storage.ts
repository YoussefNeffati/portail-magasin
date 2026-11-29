import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';

export interface StoredFile {
  key: string;
  contentType: string;
  size: number;
}

export interface StoredFileContent extends StoredFile {
  stream: Readable;
}

/**
 * Stockage des pièces jointes hors base. Implémentations : disque (développement), Azure Blob
 * (production, phase 9). Les clés sont toujours générées côté serveur (`generateStorageKey`) ;
 * le nom fourni par l'utilisateur n'est jamais utilisé comme chemin.
 */
export interface FileStorage {
  readonly name: string;
  put(key: string, content: Buffer, contentType: string): Promise<StoredFile>;
  /** Lève `FileNotFoundError` si la clé n'existe pas. */
  get(key: string): Promise<StoredFileContent>;
  exists(key: string): Promise<boolean>;
  /** Sans effet si la clé n'existe pas. */
  delete(key: string): Promise<void>;
}

export class FileNotFoundError extends Error {
  constructor(key: string) {
    super(`Fichier introuvable : ${key}`);
    this.name = 'FileNotFoundError';
  }
}

export class InvalidStorageKeyError extends Error {
  constructor() {
    super('Clé de stockage invalide.');
    this.name = 'InvalidStorageKeyError';
  }
}

/** Segments en minuscules, chiffres et tirets, séparés par « / ». Aucun point : pas de « .. ». */
const STORAGE_KEY = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

export function assertValidStorageKey(key: string): void {
  if (key.length > 512 || !STORAGE_KEY.test(key)) {
    throw new InvalidStorageKeyError();
  }
}

/** Génère une clé opaque, par exemple `interventions/2026/11/3f2b…`. */
export function generateStorageKey(prefix: string, now: Date = new Date()): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const key = `${prefix}/${year}/${month}/${randomUUID()}`;
  assertValidStorageKey(key);
  return key;
}
