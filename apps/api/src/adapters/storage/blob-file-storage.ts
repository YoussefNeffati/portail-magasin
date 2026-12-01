import type { Readable } from 'node:stream';
import type { TokenCredential } from '@azure/identity';
import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import {
  assertValidStorageKey,
  FileNotFoundError,
  type FileStorage,
  type StoredFile,
  type StoredFileContent,
} from './file-storage.js';

/** Erreur « introuvable » du SDK Azure (RestError, statut HTTP 404). */
function isNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'statusCode' in error &&
    (error as { statusCode?: unknown }).statusCode === 404
  );
}

/**
 * Stockage Azure Blob (production, phase 9). Accès par **identité managée** (aucune clé de compte) ;
 * le conteneur est privé : aucun fichier n'a d'URL publique ni de SAS. Le portail lit le fichier
 * côté serveur, derrière son propre lien temporaire signé et lié à l'utilisateur, ce qui garde le
 * contrôle d'accès dans le module de politique. Le chiffrement au repos est assuré par le service.
 */
export class BlobFileStorage implements FileStorage {
  readonly name = 'blob';

  constructor(private readonly container: Pick<ContainerClient, 'getBlockBlobClient'>) {}

  static fromAccount(accountUrl: string, containerName: string, credential: TokenCredential) {
    return new BlobFileStorage(
      new BlobServiceClient(accountUrl, credential).getContainerClient(containerName),
    );
  }

  private blob(key: string) {
    assertValidStorageKey(key);
    return this.container.getBlockBlobClient(key);
  }

  async put(key: string, content: Buffer, contentType: string): Promise<StoredFile> {
    await this.blob(key).uploadData(content, {
      blobHTTPHeaders: { blobContentType: contentType },
      // Jamais d'écrasement silencieux : les clés sont uniques (generateStorageKey).
      conditions: { ifNoneMatch: '*' },
    });
    return { key, contentType, size: content.length };
  }

  async get(key: string): Promise<StoredFileContent> {
    try {
      const response = await this.blob(key).download();
      const stream = response.readableStreamBody as Readable | undefined;
      if (!stream) throw new FileNotFoundError(key);
      return {
        key,
        contentType: response.contentType ?? 'application/octet-stream',
        size: response.contentLength ?? 0,
        stream,
      };
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(key);
      throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    return this.blob(key).exists();
  }

  async delete(key: string): Promise<void> {
    // Suppression réversible activée sur le compte (restauration possible pendant la rétention).
    await this.blob(key).deleteIfExists();
  }
}
