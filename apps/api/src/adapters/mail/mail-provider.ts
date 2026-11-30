/** Boîte d'envoi logique ; l'adresse réelle est résolue par l'implémentation (voir question F2). */
export type MailSender = 'noreply' | 'technical' | 'it' | 'legal' | 'hr' | 'finance';

export interface MailAttachment {
  fileName: string;
  contentType: string;
  content: Buffer;
}

export interface MailMessage {
  sender: MailSender;
  to: readonly string[];
  cc?: readonly string[];
  subject: string;
  /** Corps texte. Pas de donnée sensible : un lien vers le portail suffit (docs/05). */
  text: string;
  html?: string;
  /** Adresse d'expédition résolue (boîte du service et de l'entité, F2) ; sinon celle de `sender`. */
  from?: string;
  attachments?: readonly MailAttachment[];
}

/** Envoi de mails. Implémentations : console (développement), Microsoft Graph (production, phase 9). */
export interface MailProvider {
  readonly name: string;
  send(message: MailMessage): Promise<void>;
}
