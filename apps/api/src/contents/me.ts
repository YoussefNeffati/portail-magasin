import {
  notificationPreferencesSchema,
  type NotificationPreferences,
  type recentItemInputSchema,
} from '@portail/shared';
import type { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import type { Principal } from '../policy/policy.js';
import type { AppServices } from '../services.js';

const MAX_RECENT = 10;
const MAX_PREFERENCE_BYTES = 8_000;
export const NOTIFICATION_PREFERENCE_KEY = 'notifications';

/**
 * Données propres à l'utilisateur, côté serveur (prompt 07, tâches 6, 8, 12) : derniers éléments
 * consultés, préférences (filtres mémorisés, tris), préférences de notification.
 */
export class MeService {
  constructor(private readonly services: AppServices) {}

  async recent(principal: Principal) {
    const rows = await this.services.prisma.recentItem.findMany({
      where: { userId: principal.userId },
      orderBy: { viewedAt: 'desc' },
      take: MAX_RECENT,
    });
    return {
      items: rows.map((row) => ({
        type: row.type,
        resourceId: row.resourceId,
        label: row.label,
        link: row.link,
        viewedAt: row.viewedAt.toISOString(),
      })),
    };
  }

  async addRecent(principal: Principal, input: z.output<typeof recentItemInputSchema>) {
    const { prisma } = this.services;
    await prisma.recentItem.upsert({
      where: {
        userId_type_resourceId: {
          userId: principal.userId,
          type: input.type,
          resourceId: input.resourceId,
        },
      },
      create: { userId: principal.userId, ...input },
      update: { label: input.label, link: input.link, viewedAt: new Date() },
    });
    // On ne garde que les plus récents.
    const old = await prisma.recentItem.findMany({
      where: { userId: principal.userId },
      orderBy: { viewedAt: 'desc' },
      skip: MAX_RECENT,
      select: { id: true },
    });
    if (old.length)
      await prisma.recentItem.deleteMany({ where: { id: { in: old.map((row) => row.id) } } });
  }

  async getPreference(principal: Principal, key: string): Promise<unknown> {
    const row = await this.services.prisma.userPreference.findUnique({
      where: { userId_key: { userId: principal.userId, key } },
    });
    return row?.value ?? null;
  }

  async setPreference(principal: Principal, key: string, value: unknown) {
    if (JSON.stringify(value).length > MAX_PREFERENCE_BYTES)
      throw new Error('Préférence trop volumineuse.');
    const json = value as Prisma.InputJsonValue;
    await this.services.prisma.userPreference.upsert({
      where: { userId_key: { userId: principal.userId, key } },
      create: { userId: principal.userId, key, value: json },
      update: { value: json },
    });
  }

  /** Préférences de notification : celles de l'utilisateur, sinon les valeurs par défaut. */
  async notificationPreferences(userId: string): Promise<NotificationPreferences> {
    const [own, defaults] = await Promise.all([
      this.services.prisma.userPreference.findUnique({
        where: { userId_key: { userId, key: NOTIFICATION_PREFERENCE_KEY } },
      }),
      this.services.settings.getJson('notifications.defaults'),
    ]);
    const parsed = notificationPreferencesSchema.safeParse(own?.value ?? defaults);
    return parsed.success ? parsed.data : { mail: true, digest: false };
  }
}
