import type { FastifyBaseLogger } from 'fastify';
import type { MailMessage, MailProvider, MailSender } from '../adapters/index.js';
import type { FileStorage } from '../adapters/index.js';
import type { OutboxStatus, Prisma, PrismaClient } from '../generated/prisma/client.js';

type Db = PrismaClient | Prisma.TransactionClient;

export interface OutboxAttachment {
  fileName: string;
  contentType: string;
  storageKey: string;
}

export interface OutboxMessage {
  sender: MailSender;
  from?: string | null;
  to: readonly string[];
  cc?: readonly string[];
  subject: string;
  text: string;
  attachments?: readonly OutboxAttachment[];
}

export type OutboxListener = (result: {
  outboxId: string;
  status: OutboxStatus;
  attempts: number;
  error: string | null;
}) => Promise<void>;

/** Délai avant la tentative suivante : 1, 2, 4, 8… minutes, plafonné à une heure. */
export function retryDelayMs(attempts: number): number {
  return Math.min(60, 2 ** Math.max(0, attempts - 1)) * 60_000;
}

/**
 * File d'envoi des mails (docs/01) : chaque mail est d'abord enregistré, puis envoyé par une tâche
 * de fond. Un échec est conservé avec son erreur, retenté avec des délais croissants, et rejouable
 * à la main ; il n'est jamais perdu. Les erreurs sont journalisées sans données personnelles.
 */
export class MailOutboxService {
  private readonly listeners: OutboxListener[] = [];

  constructor(
    private readonly prisma: PrismaClient,
    private readonly mail: MailProvider,
    private readonly storage: FileStorage,
    private readonly logger: FastifyBaseLogger,
  ) {}

  onResult(listener: OutboxListener): void {
    this.listeners.push(listener);
  }

  async enqueue(message: OutboxMessage, db: Db = this.prisma): Promise<string> {
    const row = await db.mailOutbox.create({
      data: {
        sender: message.sender,
        fromAddress: message.from ?? null,
        to: [...message.to],
        cc: [...(message.cc ?? [])],
        subject: message.subject,
        text: message.text,
        attachments: (message.attachments ?? []) as unknown as Prisma.InputJsonValue,
      },
    });
    return row.id;
  }

  /** Remet un envoi échoué dans la file, pour une nouvelle série de tentatives. */
  async retry(outboxId: string): Promise<void> {
    await this.prisma.mailOutbox.update({
      where: { id: outboxId },
      data: { status: 'PENDING', nextAttemptAt: new Date(), maxAttempts: { increment: 3 } },
    });
  }

  /** Traite les envois dus. Chaque ligne est « réservée » par une mise à jour conditionnelle. */
  async processDue(now = new Date(), limit = 20): Promise<number> {
    const due = await this.prisma.mailOutbox.findMany({
      where: { status: 'PENDING', nextAttemptAt: { lte: now } },
      orderBy: { nextAttemptAt: 'asc' },
      take: limit,
      select: { id: true },
    });
    let processed = 0;
    for (const { id } of due) {
      const claimed = await this.prisma.mailOutbox.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'SENDING', attempts: { increment: 1 } },
      });
      if (claimed.count === 1) {
        await this.sendOne(id, now);
        processed += 1;
      }
    }
    return processed;
  }

  private async sendOne(id: string, now: Date): Promise<void> {
    const row = await this.prisma.mailOutbox.findUniqueOrThrow({ where: { id } });
    let status: OutboxStatus;
    let error: string | null = null;
    try {
      const attachments = await Promise.all(
        ((row.attachments ?? []) as unknown as OutboxAttachment[]).map(async (item) => {
          const file = await this.storage.get(item.storageKey);
          const chunks: Buffer[] = [];
          for await (const chunk of file.stream) chunks.push(chunk as Buffer);
          return {
            fileName: item.fileName,
            contentType: item.contentType,
            content: Buffer.concat(chunks),
          };
        }),
      );
      const message: MailMessage = {
        sender: row.sender as MailSender,
        to: row.to,
        cc: row.cc,
        subject: row.subject,
        text: row.text,
        ...(row.fromAddress ? { from: row.fromAddress } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
      };
      await this.mail.send(message);
      status = 'SENT';
      await this.prisma.mailOutbox.update({
        where: { id },
        data: { status, sentAt: now, lastError: null },
      });
    } catch (caught) {
      error = (caught instanceof Error ? caught.message : 'Erreur inconnue').slice(0, 500);
      status = row.attempts >= row.maxAttempts ? 'FAILED' : 'PENDING';
      await this.prisma.mailOutbox.update({
        where: { id },
        data: {
          status,
          lastError: error,
          nextAttemptAt: new Date(now.getTime() + retryDelayMs(row.attempts)),
        },
      });
      this.logger.warn({ outboxId: id, attempts: row.attempts, status }, 'Échec d’envoi d’un mail');
    }
    for (const listener of this.listeners) {
      await listener({ outboxId: id, status, attempts: row.attempts, error });
    }
  }
}
