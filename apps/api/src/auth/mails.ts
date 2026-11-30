import { APP_NAME } from '@portail/shared';
import type { MailMessage } from '../adapters/index.js';

/**
 * Mails d'authentification : aucun secret ni donnée sensible dans le corps (docs/05). Le jeton
 * est placé après « # » : il n'est envoyé ni au serveur dans l'URL, ni dans l'en-tête Referer.
 */
export function activationMail(
  to: string,
  baseUrl: string,
  token: string,
  hours: number,
): MailMessage {
  const link = `${baseUrl}/activation#jeton=${token}`;
  return {
    sender: 'noreply',
    to: [to],
    subject: `${APP_NAME} : activez votre compte`,
    text: [
      'Bonjour,',
      '',
      `Un compte vous a été ouvert sur le ${APP_NAME}. Pour choisir votre mot de passe, ouvrez ce lien :`,
      link,
      '',
      `Ce lien ne fonctionne qu’une fois et expire dans ${hours} heures.`,
      'Si vous n’attendiez pas ce message, ignorez-le.',
    ].join('\n'),
  };
}

export function passwordResetMail(
  to: string,
  baseUrl: string,
  token: string,
  minutes: number,
): MailMessage {
  const link = `${baseUrl}/reinitialisation#jeton=${token}`;
  return {
    sender: 'noreply',
    to: [to],
    subject: `${APP_NAME} : réinitialisation de votre mot de passe`,
    text: [
      'Bonjour,',
      '',
      'Une réinitialisation de mot de passe a été demandée pour votre compte. Pour choisir un nouveau mot de passe, ouvrez ce lien :',
      link,
      '',
      `Ce lien ne fonctionne qu’une fois et expire dans ${minutes} minutes. Vos sessions ouvertes seront fermées.`,
      'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.',
    ].join('\n'),
  };
}

export function storeFailureAlertMail(
  to: readonly string[],
  baseUrl: string,
  gescode: string,
  failures: number,
): MailMessage {
  return {
    sender: 'noreply',
    to,
    subject: `${APP_NAME} : échecs de connexion répétés sur un compte magasin`,
    text: [
      'Bonjour,',
      '',
      `Le compte magasin ${gescode} a enregistré ${failures} échecs de connexion consécutifs.`,
      'Le compte n’est pas bloqué définitivement : les tentatives sont ralenties.',
      `Vérifiez la situation sur le portail (${baseUrl}/admin/utilisateurs) et, si besoin, renouvelez le code du magasin.`,
    ].join('\n'),
  };
}
