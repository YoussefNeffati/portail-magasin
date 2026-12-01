import type { AppConfig } from '../config/env.js';
import type { AuthProvider } from './auth/auth-provider.js';
import { createAzureCredential } from './azure-credential.js';
import { LocalAuthProvider } from './auth/local-auth-provider.js';
import type { AdapterLogger } from './logger.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { ConsoleMailProvider } from './mail/console-mail-provider.js';
import { FileMailProvider } from './mail/file-mail-provider.js';
import { GraphMailProvider } from './mail/graph-mail-provider.js';
import type { MailProvider } from './mail/mail-provider.js';
import { BlobFileStorage } from './storage/blob-file-storage.js';
import { DiskFileStorage } from './storage/disk-file-storage.js';
import { DefenderMalwareScanner } from './scanner/defender-malware-scanner.js';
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
export { createAzureCredential, postgresTokenProvider } from './azure-credential.js';

export interface Adapters {
  mail: MailProvider;
  storage: FileStorage;
  auth: AuthProvider;
  scanner: MalwareScanner;
}

/** Seul endroit qui choisit les implémentations. Aucun appel Azure en dehors de `adapters/`. */
export function createAdapters(
  config: AppConfig,
  logger: AdapterLogger,
  prisma: PrismaClient,
): Adapters {
  const azure =
    config.MAIL_PROVIDER === 'graph' ||
    config.FILE_STORAGE === 'blob' ||
    config.MALWARE_SCANNER === 'defender'
      ? createAzureCredential(config)
      : null;

  if (config.NODE_ENV === 'production' && config.FILE_STORAGE === 'disk') {
    logger.warn(
      { mail: config.MAIL_PROVIDER, storage: config.FILE_STORAGE },
      'Adaptateurs de développement utilisés en production : à réserver aux environnements de démonstration.',
    );
  }

  return {
    mail:
      azure && config.MAIL_PROVIDER === 'graph'
        ? new GraphMailProvider({
            credential: azure,
            defaultSender: config.GRAPH_DEFAULT_SENDER ?? '',
            allowedSenders: (config.GRAPH_ALLOWED_SENDERS ?? '')
              .split(',')
              .map((address) => address.trim())
              .filter(Boolean),
          })
        : config.MAIL_PROVIDER === 'file'
          ? new FileMailProvider(config.MAIL_FILE_PATH)
          : new ConsoleMailProvider(logger),
    storage:
      azure && config.FILE_STORAGE === 'blob'
        ? BlobFileStorage.fromAccount(
            config.BLOB_ACCOUNT_URL ?? '',
            config.BLOB_CONTAINER ?? '',
            azure,
          )
        : new DiskFileStorage(config.FILE_STORAGE_PATH),
    auth: new LocalAuthProvider(prisma),
    // Antivirus (F3, constat UPL-1) : Defender for Storage sur Azure ; en production, la
    // simulation exige ALLOW_SIMULATED_MALWARE_SCANNER=true (données fictives uniquement).
    scanner:
      azure && config.MALWARE_SCANNER === 'defender'
        ? DefenderMalwareScanner.fromAccount(
            config.BLOB_ACCOUNT_URL ?? '',
            config.DEFENDER_SCAN_CONTAINER,
            azure,
            { timeoutMs: config.DEFENDER_SCAN_TIMEOUT_SECONDS * 1000, pollMs: 1000 },
          )
        : new SimulatedMalwareScanner(),
  };
}
