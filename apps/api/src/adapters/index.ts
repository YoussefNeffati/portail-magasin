import type { AppConfig } from '../config/env.js';
import type { AuthProvider } from './auth/auth-provider.js';
import { LocalAuthProvider } from './auth/local-auth-provider.js';
import type { AdapterLogger } from './logger.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { ConsoleMailProvider } from './mail/console-mail-provider.js';
import { FileMailProvider } from './mail/file-mail-provider.js';
import type { MailProvider } from './mail/mail-provider.js';
import { DiskFileStorage } from './storage/disk-file-storage.js';
import { SimulatedMalwareScanner, type MalwareScanner } from './scanner/malware-scanner.js';
import type { FileStorage } from './storage/file-storage.js';

export type { AuthProvider, Credentials, AuthenticationResult } from './auth/auth-provider.js';
export type {
  MailAttachment,
  MailMessage,
  MailProvider,
  MailSender,
} from './mail/mail-provider.js';
export type { MalwareScanner, ScanVerdict } from './scanner/malware-scanner.js';
export type { FileStorage, StoredFile, StoredFileContent } from './storage/file-storage.js';
export { generateStorageKey, FileNotFoundError } from './storage/file-storage.js';

export interface Adapters {
  mail: MailProvider;
  storage: FileStorage;
  auth: AuthProvider;
  scanner: MalwareScanner;
}

export class AdapterNotAvailableError extends Error {
  constructor(setting: string) {
    super(`${setting} n'est pas encore implémenté (prévu en phase 9, déploiement Azure).`);
    this.name = 'AdapterNotAvailableError';
  }
}

/** Seul endroit qui choisit les implémentations. Aucun appel Azure en dehors de `adapters/`. */
export function createAdapters(
  config: AppConfig,
  logger: AdapterLogger,
  prisma: PrismaClient,
): Adapters {
  if (config.MAIL_PROVIDER === 'graph') throw new AdapterNotAvailableError('MAIL_PROVIDER=graph');
  if (config.FILE_STORAGE === 'blob') throw new AdapterNotAvailableError('FILE_STORAGE=blob');

  if (config.NODE_ENV === 'production') {
    logger.warn(
      { mail: config.MAIL_PROVIDER, storage: config.FILE_STORAGE },
      'Adaptateurs de développement utilisés en production : à réserver aux environnements de démonstration.',
    );
  }

  return {
    mail:
      config.MAIL_PROVIDER === 'file'
        ? new FileMailProvider(config.MAIL_FILE_PATH)
        : new ConsoleMailProvider(logger),
    storage: new DiskFileStorage(config.FILE_STORAGE_PATH),
    auth: new LocalAuthProvider(prisma),
    // Phase 9 : brancher l'analyse fournie par la DSI (F3) ; la simulation reste réservée au local.
    scanner: new SimulatedMalwareScanner(),
  };
}
