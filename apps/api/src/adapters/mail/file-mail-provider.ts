import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { MailMessage, MailProvider } from './mail-provider.js';

/**
 * Développement et tests de bout en bout : chaque mail est écrit en JSON dans un dossier, ce qui
 * permet de suivre un lien d'activation ou de réinitialisation. Interdit en production (config).
 */
export class FileMailProvider implements MailProvider {
  readonly name = 'file';
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = resolve(directory);
  }

  async send(message: MailMessage): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const sentAt = new Date().toISOString();
    const file = join(this.directory, `${sentAt.replace(/[:.]/g, '-')}-${randomUUID()}.json`);
    const attachments = (message.attachments ?? []).map((item) => ({
      fileName: item.fileName,
      contentType: item.contentType,
      size: item.content.length,
    }));
    await writeFile(file, JSON.stringify({ sentAt, ...message, attachments }, null, 2));
  }
}
