import type { FastifyBaseLogger, FastifyRequest } from 'fastify';
import type { AuditOutcome, Prisma, PrismaClient } from '../generated/prisma/client.js';

/** Clés jamais conservées dans le journal (avant/après, métadonnées), à tous les niveaux. */
const SENSITIVE_KEY = /pass(word)?|hash|secret|token|accesscode|backupcode|otp|csrf/i;
const MASK = '[masqué]';

export function sanitizeForAudit(value: unknown, depth = 0): unknown {
  if (depth > 6) return MASK;
  if (Array.isArray(value)) return value.map((item) => sanitizeForAudit(item, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        SENSITIVE_KEY.test(key) ? MASK : sanitizeForAudit(item, depth + 1),
      ]),
    );
  }
  return value;
}

export interface AuditActor {
  userId: string;
  login: string;
}

export interface AuditEntry {
  action: string;
  outcome: AuditOutcome;
  actor?: AuditActor | null;
  resourceType?: string;
  resourceId?: string;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
  request?: FastifyRequest;
}

type AuditWriter = Pick<PrismaClient, 'auditLog'> | Prisma.TransactionClient;

function jsonField<K extends 'before' | 'after' | 'metadata'>(
  key: K,
  value: unknown,
): Partial<Record<K, Prisma.InputJsonValue>> {
  return value === undefined
    ? {}
    : ({ [key]: sanitizeForAudit(value) } as Record<K, Prisma.InputJsonValue>);
}

/**
 * Journal d'audit (docs/05) : qui, quand, quoi, sur quelle ressource, avec quel résultat, d'où.
 * Écriture seule : la base refuse toute modification (déclencheur). Pour une écriture métier,
 * passer la transaction (`tx`) afin que l'action et sa trace réussissent ou échouent ensemble.
 */
export class AuditService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: FastifyBaseLogger,
  ) {}

  async record(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const writer: AuditWriter = tx ?? this.prisma;
    const request = entry.request;
    await writer.auditLog.create({
      data: {
        action: entry.action,
        outcome: entry.outcome,
        actorUserId: entry.actor?.userId ?? null,
        actorLabel: entry.actor?.login ?? null,
        resourceType: entry.resourceType ?? null,
        resourceId: entry.resourceId ?? null,
        ip: request?.ip ?? null,
        userAgent: request?.headers['user-agent']?.slice(0, 500) ?? null,
        correlationId: request?.id ?? null,
        ...jsonField('before', entry.before),
        ...jsonField('after', entry.after),
        ...jsonField('metadata', entry.metadata),
      },
    });
  }

  /** Variante qui n'interrompt pas la réponse (traces de refus, lectures) ; l'échec est journalisé. */
  async recordSafely(entry: AuditEntry): Promise<void> {
    try {
      await this.record(entry);
    } catch (error) {
      this.logger.error(
        { err: error, action: entry.action },
        'Écriture du journal d’audit impossible',
      );
    }
  }
}
