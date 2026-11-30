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
    const people = await db.user.findMany({
      where: { id: { in: unique }, kind: 'PERSON', isActive: true },
      select: { login: true },
    });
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
}
