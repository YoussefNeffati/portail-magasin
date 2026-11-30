import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import {
  assertValidStorageKey,
  FileNotFoundError,
  InvalidStorageKeyError,
  type FileStorage,
  type StoredFile,
  type StoredFileContent,
} from './file-storage.js';

interface Metadata {
  contentType: string;
}

/** Implémentation de développement : fichiers sur le disque local, sous un dossier racine. */
export class DiskFileStorage implements FileStorage {
  readonly name = 'disk';
  private readonly root: string;

  constructor(rootPath: string) {
    this.root = resolve(rootPath);
  }

  async put(key: string, content: Buffer, contentType: string): Promise<StoredFile> {
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    await writeFile(`${path}.meta.json`, JSON.stringify({ contentType } satisfies Metadata));
    return { key, contentType, size: content.byteLength };
  }

  async get(key: string): Promise<StoredFileContent> {
    const path = this.pathFor(key);
    try {
      const [info, rawMeta] = await Promise.all([
        stat(path),
        readFile(`${path}.meta.json`, 'utf8'),
      ]);
      const meta = JSON.parse(rawMeta) as Metadata;
      return {
        key,
        contentType: meta.contentType,
        size: info.size,
        stream: createReadStream(path),
      };
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(key);
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await stat(this.pathFor(key));
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const path = this.pathFor(key);
    await rm(path, { force: true });
    await rm(`${path}.meta.json`, { force: true });
  }

  private pathFor(key: string): string {
    assertValidStorageKey(key);
    const path = resolve(this.root, key);
    // Défense en profondeur : la clé validée ne peut pas sortir de la racine, on le vérifie quand même.
    if (!path.startsWith(this.root + sep)) throw new InvalidStorageKeyError();
    return path;
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
