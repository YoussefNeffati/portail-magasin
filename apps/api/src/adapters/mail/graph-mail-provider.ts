import type { TokenCredential } from '@azure/identity';
import type { MailMessage, MailProvider } from './mail-provider.js';

const GRAPH_SCOPE = 'https://graph.microsoft.com/.default';
const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

export class MailSenderNotAllowedError extends Error {
  constructor() {
    super('Boîte d’expédition non autorisée pour le portail.');
    this.name = 'MailSenderNotAllowedError';
  }
}

export interface GraphMailOptions {
  credential: TokenCredential;
  /** Boîte utilisée quand le message n'a pas d'expéditeur résolu (paramètre « mail.noReply »). */
  defaultSender: string;
  /**
   * Boîtes partagées autorisées (configuration). Défense en profondeur : la DSI restreint aussi la
   * permission Mail.Send de l'application à ces boîtes (stratégie d'accès d'application Exchange).
   */
  allowedSenders: readonly string[];
  fetch?: typeof fetch;
}

/**
 * Envoi par Microsoft Graph (`/users/{boîte}/sendMail`), authentifié par l'identité managée de
 * l'application (ou un secret client en dehors d'Azure). Corps en texte : jamais de donnée
 * sensible, un lien vers le portail suffit (docs/05). Une erreur n'expose que le code HTTP et le
 * code Graph, jamais les destinataires (la file d'envoi conserve l'erreur).
 */
export class GraphMailProvider implements MailProvider {
  readonly name = 'graph';
  private readonly allowed: ReadonlySet<string>;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: GraphMailOptions) {
    this.allowed = new Set(options.allowedSenders.map((address) => address.toLowerCase()));
    this.fetcher = options.fetch ?? fetch;
  }

  async send(message: MailMessage): Promise<void> {
    const from = (message.from ?? this.options.defaultSender).toLowerCase();
    if (!this.allowed.has(from)) throw new MailSenderNotAllowedError();
    const token = await this.options.credential.getToken(GRAPH_SCOPE);
    if (!token) throw new Error('Jeton Microsoft Graph indisponible.');
    const recipients = (addresses: readonly string[]) =>
      addresses.map((address) => ({ emailAddress: { address } }));
    const response = await this.fetcher(
      `${GRAPH_BASE}/users/${encodeURIComponent(from)}/sendMail`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            subject: message.subject,
            body: { contentType: 'Text', content: message.text },
            toRecipients: recipients(message.to),
            ccRecipients: recipients(message.cc ?? []),
            attachments: (message.attachments ?? []).map((attachment) => ({
              '@odata.type': '#microsoft.graph.fileAttachment',
              name: attachment.fileName,
              contentType: attachment.contentType,
              contentBytes: attachment.content.toString('base64'),
            })),
          },
          saveToSentItems: false,
        }),
      },
    );
    if (response.status !== 202) {
      const code = await response
        .json()
        .then((body: unknown) => (body as { error?: { code?: string } }).error?.code ?? '')
        .catch(() => '');
      throw new Error(
        `Microsoft Graph a refusé l’envoi (HTTP ${String(response.status)} ${code}).`.trim(),
      );
    }
  }
}
