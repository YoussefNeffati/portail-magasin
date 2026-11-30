import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { E2E_MAIL_DIR } from './env';

interface StoredMail {
  to: string[];
  subject: string;
  text: string;
}

/** Dernier lien (#jeton=…) envoyé à une adresse, lu dans les mails écrits par MAIL_PROVIDER=file. */
export async function lastLinkSentTo(address: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(() => {
      let files: string[];
      try {
        files = readdirSync(E2E_MAIL_DIR).sort();
      } catch {
        return undefined;
      }
      for (const file of files.reverse()) {
        const mail = JSON.parse(readFileSync(join(E2E_MAIL_DIR, file), 'utf8')) as StoredMail;
        if (mail.to.includes(address)) {
          link = /https?:\/\/\S+#jeton=[\w-]+/.exec(mail.text)?.[0];
          return link;
        }
      }
      return undefined;
    })
    .toBeTruthy();
  return link ?? '';
}
