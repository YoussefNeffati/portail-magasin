import { INTERVENTION_SERVICE_LABELS } from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import { generateStorageKey } from '../adapters/index.js';
import { AppError } from '../errors.js';
import { canActOn } from '../policy/interventions.js';
import type { Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';
import { sha256Hex } from './files.js';
import type { InterventionService } from './intervention-service.js';
import { buildWorkOrderPdf, WORK_ORDER_TEMPLATE_VERSION } from './pdf.js';

const SENDER = { TECHNICAL: 'technical', IT: 'it', LEGAL_COOWNERSHIP: 'legal' } as const;

/**
 * Bons d'intervention (docs/04) : PDF depuis un modèle versionné, aperçu avant envoi, envoi au
 * prestataire par la file d'envoi depuis la boîte de l'entité du magasin (F2), résultat suivi et
 * rejouable. Les adresses d'envoi sont celles du prestataire pour l'entité du magasin ou partagées.
 */
export class WorkOrderService {
  constructor(
    private readonly services: AppServices,
    private readonly interventions: InterventionService,
  ) {
    services.outbox.onResult(async ({ outboxId, status, attempts, error }) => {
      const order = await services.prisma.workOrder.findUnique({ where: { outboxId } });
      if (!order) return;
      // Un échec est visible tout de suite (« FAILED »), même si la file retente ensuite.
      const next = status === 'SENT' ? 'SENT' : 'FAILED';
      await services.prisma.$transaction(async (tx) => {
        await tx.workOrder.update({
          where: { id: order.id },
          data: {
            status: next,
            attempts,
            lastError: error,
            ...(next === 'SENT' ? { sentAt: new Date() } : {}),
          },
        });
        if (next !== order.status || next === 'FAILED') {
          await this.interventions.addEvent(tx, order.requestId, null, {
            type: next === 'SENT' ? 'WORK_ORDER_SENT' : 'WORK_ORDER_FAILED',
            text:
              next === 'SENT'
                ? `Bon d’intervention envoyé à ${order.recipients.join(', ')}`
                : `Échec d’envoi du bon (tentative ${String(attempts)}) : ${error ?? 'erreur inconnue'}`,
            data: { workOrderId: order.id, attempts },
            visibleToStore: false,
          });
        }
      });
    });
  }

  private async context(principal: Principal, requestId: string) {
    const { prisma } = this.services;
    const current = await this.interventions.load(principal, requestId);
    if (!canActOn(principal, 'di.edit', current)) throw new AppError('FORBIDDEN');
    if (!current.providerId)
      throw new AppError('VALIDATION_ERROR', 'Choisissez d’abord le prestataire.');
    const [request, entity] = await Promise.all([
      prisma.interventionRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: {
          store: true,
          provider: {
            include: {
              dispatchEmails: {
                where: {
                  OR: [{ legalEntityId: null }, { legalEntityId: current.store.legalEntityId }],
                },
              },
            },
          },
        },
      }),
      prisma.legalEntity.findUniqueOrThrow({ where: { id: current.store.legalEntityId } }),
    ]);
    const provider = request.provider;
    if (
      !provider?.isActive ||
      (provider.legalEntityId !== null && provider.legalEntityId !== request.store.legalEntityId)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Le prestataire n’est plus disponible pour l’entité de ce magasin.',
      );
    }
    return { request, provider, entity };
  }

  async preview(principal: Principal, requestId: string, message: string | null): Promise<Buffer> {
    const { request, provider, entity } = await this.context(principal, requestId);
    return buildWorkOrderPdf({
      number: request.number,
      issuedAt: new Date(),
      service: request.service,
      urgency: request.urgency,
      breakdownType: request.breakdownType,
      description: request.description,
      deadline: request.deadline?.toISOString().slice(0, 10) ?? null,
      message,
      store: request.store,
      provider,
      entityName: entity.name,
    });
  }

  async send(
    principal: Principal,
    requestId: string,
    message: string | null,
    httpRequest: FastifyRequest,
  ) {
    const { prisma, adapters, audit, outbox, settings } = this.services;
    const { request, provider } = await this.context(principal, requestId);
    const recipients = provider.dispatchEmails.map((item) => item.email);
    if (recipients.length === 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Ce prestataire n’a pas d’adresse d’envoi des bons pour l’entité du magasin.',
      );
    }
    const pdf = await this.preview(principal, requestId, message);
    const storageKey = generateStorageKey('work-orders');
    await adapters.storage.put(storageKey, pdf, 'application/pdf');
    const fileName = `bon-intervention-${request.number}.pdf`;
    const from = await settings.mailbox(request.service, request.store.legalEntityId);

    const order = await prisma.$transaction(async (tx) => {
      const attachment = await tx.interventionAttachment.create({
        data: {
          requestId,
          kind: 'WORK_ORDER',
          storageKey,
          fileName,
          contentType: 'application/pdf',
          size: pdf.length,
          sha256: sha256Hex(pdf),
          scanStatus: 'CLEAN',
          visibleToStore: false,
          uploadedById: principal.userId,
        },
      });
      const outboxId = await outbox.enqueue(
        {
          sender: SENDER[request.service],
          from,
          to: recipients,
          subject: `Bon d’intervention ${request.number} – ${request.store.gescode} ${request.store.name}`,
          text: [
            'Bonjour,',
            '',
            `Veuillez trouver ci-joint le bon d’intervention ${request.number} (service ${INTERVENTION_SERVICE_LABELS[request.service]}).`,
            'Merci de rappeler ce numéro sur le devis et la facture.',
          ].join('\n'),
          attachments: [{ fileName, contentType: 'application/pdf', storageKey }],
        },
        tx,
      );
      const created = await tx.workOrder.create({
        data: {
          requestId,
          providerId: provider.id,
          templateVersion: WORK_ORDER_TEMPLATE_VERSION,
          recipients,
          fromAddress: from,
          attachmentId: attachment.id,
          outboxId,
          createdById: principal.userId,
        },
      });
      await this.interventions.addEvent(tx, requestId, principal, {
        type: 'WORK_ORDER_QUEUED',
        text: `Bon d’intervention préparé pour ${provider.name}`,
        data: { workOrderId: created.id, recipients },
        visibleToStore: false,
      });
      await audit.record(
        {
          action: 'intervention.work_order',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'intervention',
          resourceId: requestId,
          after: {
            workOrderId: created.id,
            providerId: provider.id,
            recipients,
            templateVersion: WORK_ORDER_TEMPLATE_VERSION,
          },
          request: httpRequest,
        },
        tx,
      );
      return created;
    });
    // Envoi immédiat (la tâche de fond prend le relais en cas d'échec).
    await outbox.processDue();
    return prisma.workOrder.findUniqueOrThrow({ where: { id: order.id } });
  }

  /** Rejoue un envoi échoué. */
  async retry(
    principal: Principal,
    requestId: string,
    workOrderId: string,
    request: FastifyRequest,
  ) {
    const { prisma, audit, outbox } = this.services;
    const current = await this.interventions.load(principal, requestId);
    if (!canActOn(principal, 'di.edit', current)) throw new AppError('FORBIDDEN');
    const order = await prisma.workOrder.findFirst({ where: { id: workOrderId, requestId } });
    if (!order) throw new AppError('NOT_FOUND', 'Bon introuvable.');
    if (order.status === 'SENT') throw new AppError('CONFLICT', 'Ce bon a déjà été envoyé.');
    await prisma.workOrder.update({ where: { id: workOrderId }, data: { status: 'QUEUED' } });
    await outbox.retry(order.outboxId);
    await audit.record({
      action: 'intervention.work_order.retry',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'intervention',
      resourceId: requestId,
      metadata: { workOrderId },
      request,
    });
    await outbox.processDue();
    return prisma.workOrder.findUniqueOrThrow({ where: { id: workOrderId } });
  }
}
