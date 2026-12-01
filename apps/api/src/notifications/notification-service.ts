import {
  SERVICE_SPACE,
  type InterventionService,
  type Permission,
  type Space,
} from '@portail/shared';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { MailOutboxService } from '../mail/outbox.js';
import { SPACE_LIMITED_ROLES } from '../policy/defaults.js';

type Db = PrismaClient | Prisma.TransactionClient;

export interface NotificationInput {
  type: string;
  title: string;
  /** Texte court, sans donnée sensible : le détail reste dans le portail (docs/05). */
  body: string;
  link: string;
}

/**
 * Notifications dans le portail, doublées d'un mail court (lien vers le portail) envoyé par la
 * file d'envoi. Les destinataires sont toujours calculés dans le périmètre (entité, espace).
 */
export class NotificationService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly outbox: MailOutboxService,
    private readonly baseUrl: string,
  ) {}

  async notify(
    userIds: readonly string[],
    input: NotificationInput,
    options: { mail?: boolean; db?: Db } = {},
  ): Promise<void> {
    const db = options.db ?? this.prisma;
    const unique = [...new Set(userIds)];
    if (unique.length === 0) return;
    await db.notification.createMany({ data: unique.map((userId) => ({ userId, ...input })) });
    if (options.mail === false) return;
    const candidates = await db.user.findMany({
      where: { id: { in: unique }, kind: 'PERSON', isActive: true },
      select: { id: true, login: true },
    });
    // Préférences (prompt 07, tâche 8) : un utilisateur peut couper les mails unitaires.
    const mailOff = await this.mailDisabled(
      db,
      candidates.map((user) => user.id),
    );
    const people = candidates.filter((user) => !mailOff.has(user.id));
    if (people.length === 0) return;
    await this.outbox.enqueue(
      {
        sender: 'noreply',
        to: people.map((person) => person.login),
        subject: `Portail magasin : ${input.title}`,
        text: `${input.body}\n\nOuvrir le portail : ${this.baseUrl.replace(/\/$/, '')}${input.link}`,
      },
      db,
    );
  }

  /**
   * Comptes actifs du siège qui détiennent une permission sur le service d'un magasin : même
   * entité, et espace du service pour un profil limité à ses espaces.
   */
  async serviceHandlers(
    service: InterventionService,
    legalEntityId: string,
    permission: Permission,
    db: Db = this.prisma,
  ): Promise<string[]> {
    return this.spaceHandlers(SERVICE_SPACE[service], legalEntityId, permission, db);
  }

  /** Comptes actifs détenant une permission dans un espace (RH, Flux financier…) pour une entité. */
  async spaceHandlers(
    space: Space,
    legalEntityId: string,
    permission: Permission,
    db: Db = this.prisma,
  ): Promise<string[]> {
    const roles = (
      await db.permissionGrant.findMany({ where: { permission }, select: { role: true } })
    ).map((grant) => grant.role);
    const users = await db.user.findMany({
      where: {
        isActive: true,
        kind: 'PERSON',
        role: { in: roles },
        entityAccesses: { some: { legalEntityId } },
      },
      select: { id: true, role: true, spaceAccesses: { select: { space: true } } },
    });
    return users
      .filter(
        (user) =>
          !SPACE_LIMITED_ROLES.includes(user.role) ||
          user.spaceAccesses.some((access) => access.space === space),
      )
      .map((user) => user.id);
  }

  /** Compte(s) magasin actif(s) d'un magasin. */
  async storeAccounts(storeId: string, db: Db = this.prisma): Promise<string[]> {
    const users = await db.user.findMany({
      where: { isActive: true, kind: 'STORE_ACCOUNT', storeAccesses: { some: { storeId } } },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }

  private async preferences(db: Db, userIds: readonly string[]) {
    const [rows, defaults] = await Promise.all([
      db.userPreference.findMany({ where: { userId: { in: [...userIds] }, key: 'notifications' } }),
      db.setting.findUnique({ where: { key: 'notifications.defaults' } }),
    ]);
    const read = (value: unknown) => {
      const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
      return { mail: record.mail !== false, digest: record.digest === true };
    };
    const fallback = read(defaults?.value);
    const own = new Map(rows.map((row) => [row.userId, read(row.value)]));
    return (userId: string) => own.get(userId) ?? fallback;
  }

  private async mailDisabled(db: Db, userIds: readonly string[]): Promise<Set<string>> {
    const prefs = await this.preferences(db, userIds);
    return new Set(userIds.filter((id) => !prefs(id).mail));
  }

  /**
   * Récapitulatif quotidien (facultatif) : un mail par utilisateur qui l'a demandé, listant le
   * nombre de notifications non lues des dernières 24 h et un lien (aucun détail sensible).
   */
  async sendDigests(now = new Date()): Promise<number> {
    const today = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    const last = await this.prisma.setting.findUnique({
      where: { key: 'notifications.digestLastRun' },
    });
    if (last?.value === today) return 0;
    await this.prisma.setting.upsert({
      where: { key: 'notifications.digestLastRun' },
      create: { key: 'notifications.digestLastRun', value: today },
      update: { value: today },
    });
    const since = new Date(now.getTime() - 86_400_000);
    const unread = await this.prisma.notification.groupBy({
      by: ['userId'],
      where: { readAt: null, createdAt: { gte: since } },
      _count: { _all: true },
    });
    if (unread.length === 0) return 0;
    const prefs = await this.preferences(
      this.prisma,
      unread.map((row) => row.userId),
    );
    const wanted = unread.filter((row) => prefs(row.userId).digest);
    const users = await this.prisma.user.findMany({
      where: { id: { in: wanted.map((row) => row.userId) }, kind: 'PERSON', isActive: true },
      select: { id: true, login: true },
    });
    for (const user of users) {
      const count = wanted.find((row) => row.userId === user.id)?._count._all ?? 0;
      await this.outbox.enqueue({
        sender: 'noreply',
        to: [user.login],
        subject: `Portail magasin : ${String(count)} notification(s) non lue(s)`,
        text: `Vous avez ${String(count)} notification(s) non lue(s) depuis hier.\n\nOuvrir le portail : ${this.baseUrl.replace(/\/$/, '')}/`,
      });
    }
    return users.length;
  }
}
