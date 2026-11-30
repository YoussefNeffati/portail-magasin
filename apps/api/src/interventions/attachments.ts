import { generateStorageKey } from '../adapters/index.js';
import { AppError } from '../errors.js';
import type { AttachmentKind } from '../generated/prisma/client.js';
import { canActOn, interventionView } from '../policy/interventions.js';
import { can, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { declarantColumns } from '../declarant.js';
import type { FastifyRequest } from 'fastify';
import type { InterventionService } from './intervention-service.js';
import {
  displayName,
  LINK_TTL_SECONDS,
  MAX_ATTACHMENT_BYTES,
  sha256Hex,
  sniffType,
} from './files.js';

const STORE_KINDS: readonly AttachmentKind[] = ['PHOTO', 'OTHER'];

/**
 * Pièces jointes des demandes (docs/05) : liste blanche vérifiée sur le contenu réel, taille
 * maximale, nom régénéré, analyse antivirus avant mise à disposition, téléchargement par lien
 * temporaire signé (en plus de la session).
 */
export class AttachmentService {
  constructor(
    private readonly services: AppServices,
    private readonly interventions: InterventionService,
  ) {}

  async upload(
    principal: Principal,
    requestId: string,
    input: {
      kind: AttachmentKind;
      visibleToStore: boolean;
      fileName: string | undefined;
      content: Buffer | null;
      /** Obligatoire depuis un compte magasin partagé (vérifié ici). */
      declarant?: unknown;
    },
    request: FastifyRequest,
  ) {
    const { prisma, adapters, audit, notifications } = this.services;
    const current = await this.interventions.load(principal, requestId);
    const view = interventionView(principal);
    const isStore = view === 'store';
    // Un magasin ajoute photos et documents à ses demandes ; le siège ajoute tout type de pièce.
    const allowed = isStore
      ? can(principal, 'di.create', {
          storeId: current.storeId,
          legalEntityId: current.store.legalEntityId,
        }) && STORE_KINDS.includes(input.kind)
      : view === 'full' && canActOn(principal, 'di.edit', current);
    if (!allowed) throw new AppError('FORBIDDEN');
    // Dépôt depuis un compte magasin : le déclarant est exigé et conservé dans l'historique.
    const declarant = isStore
      ? declarantColumns(principal, await this.interventions.person(principal), input.declarant)
      : undefined;
    // Le corps n'est examiné qu'après le contrôle d'accès au dossier.
    const content = input.content;
    if (!content || content.length === 0)
      throw new AppError('VALIDATION_ERROR', 'Envoyez une photo (JPEG, PNG) ou un PDF.');
    if (content.length > MAX_ATTACHMENT_BYTES)
      throw new AppError('PAYLOAD_TOO_LARGE', 'Fichier trop volumineux (10 Mo au maximum).');
    const type = sniffType(content);
    if (!type)
      throw new AppError(
        'VALIDATION_ERROR',
        'Type de fichier refusé : PDF, JPEG ou PNG uniquement.',
      );

    const verdict = await adapters.scanner.scan(content);
    const storageKey = generateStorageKey('interventions');
    if (verdict === 'CLEAN') await adapters.storage.put(storageKey, content, type);
    const visibleToStore = isStore ? true : input.visibleToStore;
    const attachment = await prisma.$transaction(async (tx) => {
      const row = await tx.interventionAttachment.create({
        data: {
          requestId,
          kind: input.kind,
          storageKey,
          fileName: displayName(input.fileName, type),
          contentType: type,
          size: content.length,
          sha256: sha256Hex(content),
          scanStatus: verdict,
          visibleToStore,
          uploadedById: principal.userId,
        },
      });
      await this.interventions.addEvent(tx, requestId, principal, {
        type: verdict === 'CLEAN' ? 'ATTACHMENT_ADDED' : 'ATTACHMENT_REJECTED',
        text: row.fileName,
        data: { attachmentId: row.id, kind: input.kind },
        visibleToStore,
        ...(declarant ? { declarant } : {}),
      });
      await audit.record(
        {
          action: 'intervention.attachment',
          outcome: verdict === 'CLEAN' ? 'SUCCESS' : 'DENIED',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: requestId,
          metadata: {
            attachmentId: row.id,
            kind: input.kind,
            contentType: type,
            size: row.size,
            scan: verdict,
          },
          request,
        },
        tx,
      );
      if (verdict === 'CLEAN') {
        const recipients = isStore
          ? await notifications.serviceHandlers(
              current.service,
              current.store.legalEntityId,
              'di.qualify',
              tx,
            )
          : visibleToStore
            ? await notifications.storeAccounts(current.storeId, tx)
            : [];
        await notifications.notify(
          recipients,
          {
            type: 'intervention.attachment',
            title: `Pièce ajoutée – ${current.number}`,
            body: `Nouvelle pièce : ${row.fileName}.`,
            link: `/interventions/${requestId}`,
          },
          { mail: false, db: tx },
        );
      }
      return row;
    });
    if (verdict === 'INFECTED')
      throw new AppError('VALIDATION_ERROR', 'Fichier refusé par l’analyse antivirus.');
    return attachment;
  }

  /** Pièce visible par l'utilisateur (un magasin : seulement les pièces « visibles »), sinon 404. */
  private async visible(principal: Principal, attachmentId: string) {
    const attachment = await this.services.prisma.interventionAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!attachment) throw new AppError('NOT_FOUND', 'Pièce introuvable.');
    await this.interventions.load(principal, attachment.requestId);
    const view = interventionView(principal);
    if (view === 'track' || (view === 'store' && !attachment.visibleToStore))
      throw new AppError('NOT_FOUND', 'Pièce introuvable.');
    if (attachment.scanStatus !== 'CLEAN')
      throw new AppError('CONFLICT', 'Cette pièce n’est pas disponible (analyse antivirus).');
    return attachment;
  }

  /** Lien temporaire signé (5 minutes), lié à la pièce et à l'utilisateur. */
  async link(
    principal: Principal,
    attachmentId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    await this.visible(principal, attachmentId);
    const expires = Math.floor(Date.now() / 1000) + LINK_TTL_SECONDS;
    const signature = this.services.secrets.signLink(
      `${attachmentId}:${principal.userId}:${String(expires)}`,
    );
    return {
      url: `/attachments/${attachmentId}/download?exp=${String(expires)}&sig=${signature}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  async download(
    principal: Principal,
    attachmentId: string,
    expires: number,
    signature: string,
    request: FastifyRequest,
  ) {
    if (
      expires < Math.floor(Date.now() / 1000) ||
      !this.services.secrets.verifyLink(
        `${attachmentId}:${principal.userId}:${String(expires)}`,
        signature,
      )
    ) {
      throw new AppError(
        'FORBIDDEN',
        'Ce lien de téléchargement a expiré. Rouvrez la pièce depuis le dossier.',
      );
    }
    const attachment = await this.visible(principal, attachmentId);
    const file = await this.services.adapters.storage.get(attachment.storageKey);
    await this.services.audit.recordSafely({
      action: 'intervention.attachment.download',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'intervention',
      resourceId: attachment.requestId,
      metadata: { attachmentId },
      request,
    });
    return { attachment, stream: file.stream };
  }
}
