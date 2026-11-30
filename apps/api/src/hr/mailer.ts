import type { Prisma } from '../generated/prisma/client.js';
import type { AppServices } from '../services.js';

type Tx = Prisma.TransactionClient;

/**
 * Mails RH (prompt 05, tâche 5) : destinataires selon la configuration (service RH de l'entité,
 * chargé(e) RH, magasin, MR, DR). Le corps ne contient **jamais** le nom du salarié ni les faits :
 * un numéro, l'étape et un lien vers le portail suffisent (docs/05).
 */
export class HrMailer {
  constructor(private readonly services: AppServices) {}

  private async recipients(
    tx: Tx,
    store: {
      legalEntityId: string;
      email: string | null;
      hrOfficer: { email: string | null; isActive: boolean } | null;
      regionalManager: {
        email: string | null;
        isActive: boolean;
        manager: { email: string | null; isActive: boolean } | null;
      } | null;
    },
    options: { includeStore: boolean },
  ): Promise<string[]> {
    const { settings } = this.services;
    const notify = await settings.hrNotify(tx);
    const active = (person: { email: string | null; isActive: boolean } | null | undefined) =>
      person?.isActive ? person.email : null;
    const list = [
      ...(notify.hrService ? await settings.hrRecipients(store.legalEntityId, tx) : []),
      notify.hrOfficer ? active(store.hrOfficer) : null,
      notify.store && options.includeStore ? store.email : null,
      notify.regionalManager ? active(store.regionalManager) : null,
      notify.regionalDirector ? active(store.regionalManager?.manager) : null,
    ];
    return [
      ...new Set(
        list.filter((email): email is string => !!email).map((email) => email.toLowerCase()),
      ),
    ];
  }

  private link(path: string): string {
    return `${this.services.config.APP_BASE_URL.replace(/\/$/, '')}${path}`;
  }

  private storeInclude = {
    select: {
      gescode: true,
      legalEntityId: true,
      email: true,
      hrOfficer: { select: { email: true, isActive: true } },
      regionalManager: {
        select: {
          email: true,
          isActive: true,
          manager: { select: { email: true, isActive: true } },
        },
      },
    },
  } as const;

  async stepMail(tx: Tx, requestId: string, step: string): Promise<void> {
    const row = await tx.disciplinaryRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: { number: true, store: this.storeInclude },
    });
    const to = await this.recipients(tx, row.store, { includeStore: true });
    if (to.length === 0) return;
    await this.services.outbox.enqueue(
      {
        sender: 'hr',
        to,
        subject: `Demande de sanction ${row.number} – magasin ${row.store.gescode}`,
        text: [
          `Le dossier ${row.number} a une nouvelle étape : ${step}.`,
          'Par confidentialité, le détail n’est consultable que dans le portail, selon vos droits.',
          '',
          `Ouvrir le portail : ${this.link(`/rh/sanctions/${requestId}`)}`,
        ].join('\n'),
      },
      tx,
    );
  }

  async alertMail(
    tx: Tx,
    requestId: string,
    ruleLabel: string,
    to: readonly string[],
  ): Promise<void> {
    if (to.length === 0) return;
    const row = await tx.disciplinaryRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: { number: true, store: { select: { gescode: true } } },
    });
    await this.services.outbox.enqueue(
      {
        sender: 'hr',
        to,
        subject: `Alerte de délai – dossier ${row.number}`,
        text: [
          `Le dossier ${row.number} (magasin ${row.store.gescode}) atteint l’échéance : ${ruleLabel}.`,
          '',
          `Ouvrir le portail : ${this.link(`/rh/sanctions/${requestId}`)}`,
        ].join('\n'),
      },
      tx,
    );
  }

  /** Inspection du travail : RH avec copie chargé(e) RH et MR (docs/04). */
  async inspectionMail(tx: Tx, visitId: string): Promise<void> {
    const row = await tx.laborInspectionVisit.findUniqueOrThrow({
      where: { id: visitId },
      select: { number: true, store: this.storeInclude },
    });
    const { settings } = this.services;
    const to = await settings.hrRecipients(row.store.legalEntityId, tx);
    const cc = [
      row.store.hrOfficer?.isActive ? row.store.hrOfficer.email : null,
      row.store.regionalManager?.isActive ? row.store.regionalManager.email : null,
    ].filter((email): email is string => !!email && !to.includes(email));
    if (to.length + cc.length === 0) return;
    await this.services.outbox.enqueue(
      {
        sender: 'hr',
        to: to.length ? to : cc,
        cc: to.length ? cc : [],
        subject: `Visite de l’inspection du travail ${row.number} – magasin ${row.store.gescode}`,
        text: [
          `Le magasin ${row.store.gescode} a déclaré une visite de l’inspection du travail (${row.number}).`,
          '',
          `Ouvrir le portail : ${this.link(`/rh/inspections/${visitId}`)}`,
        ].join('\n'),
      },
      tx,
    );
  }
}
