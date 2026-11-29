import type { AdapterLogger } from '../logger.js';
import type { MailMessage, MailProvider } from './mail-provider.js';

/**
 * Implémentation de développement : écrit le mail dans les logs au lieu de l'envoyer.
 * À n'utiliser qu'avec des données fictives.
 */
export class ConsoleMailProvider implements MailProvider {
  readonly name = 'console';

  constructor(private readonly logger: AdapterLogger) {}

  send(message: MailMessage): Promise<void> {
    this.logger.info(
      {
        mail: {
          sender: message.sender,
          to: message.to,
          cc: message.cc ?? [],
          subject: message.subject,
          text: message.text,
        },
      },
      'Mail simulé (MAIL_PROVIDER=console)',
    );
    return Promise.resolve();
  }
}
