import { auditListResponseSchema, auditQuerySchema } from '@portail/shared';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import type { Prisma } from '../generated/prisma/client.js';
import type { AppServices } from '../services.js';

/**
 * Consultation du journal d'audit (administrateur). Lecture seule : aucune route ne modifie ni ne
 * supprime une entrée, et la base le refuse de toute façon. La consultation est elle-même tracée.
 */
export const auditRoutes: FastifyPluginCallbackZod<{ services: AppServices }> = (
  app,
  { services },
  done,
) => {
  app.get(
    '/admin/audit',
    {
      config: { access: { permission: 'admin' }, auditRead: { resourceType: 'audit-log' } },
      schema: { querystring: auditQuerySchema, response: { 200: auditListResponseSchema } },
    },
    async (request) => {
      const query = request.query;
      const where: Prisma.AuditLogWhereInput = {
        ...(query.actor ? { actorLabel: { contains: query.actor, mode: 'insensitive' } } : {}),
        ...(query.action ? { action: { startsWith: query.action } } : {}),
        ...(query.outcome ? { outcome: query.outcome } : {}),
        ...(query.resourceType ? { resourceType: query.resourceType } : {}),
        ...(query.resourceId ? { resourceId: query.resourceId } : {}),
        ...(query.from || query.to
          ? {
              occurredAt: {
                ...(query.from ? { gte: new Date(`${query.from}T00:00:00Z`) } : {}),
                ...(query.to
                  ? { lt: new Date(new Date(`${query.to}T00:00:00Z`).getTime() + 86_400_000) }
                  : {}),
              },
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        services.prisma.auditLog.findMany({
          where,
          orderBy: { id: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        services.prisma.auditLog.count({ where }),
      ]);
      return {
        items: rows.map((row) => ({
          id: row.id.toString(),
          occurredAt: row.occurredAt.toISOString(),
          actorUserId: row.actorUserId,
          actorLabel: row.actorLabel,
          action: row.action,
          outcome: row.outcome,
          resourceType: row.resourceType,
          resourceId: row.resourceId,
          ip: row.ip,
          userAgent: row.userAgent,
          before: row.before,
          after: row.after,
          metadata: row.metadata,
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    },
  );

  done();
};
