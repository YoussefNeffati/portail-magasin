import type {
  AdminUser,
  CreateUserRequest,
  Permission,
  Role,
  Space,
  UpdateUserRequest,
} from '@portail/shared';
import type { userListQuerySchema } from '@portail/shared';
import type { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import { STORE_EMAIL_MISSING } from '../auth/auth-service.js';
import { AppError } from '../errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  DEFAULT_SPACES,
  PROTECTED_ROLES,
  SINGLE_ENTITY_ROLES,
  SPACE_LIMITED_ROLES,
} from '../policy/defaults.js';
import { can, type Principal } from '../policy/policy.js';
import { actorOf } from '../policy/principal.js';
import type { AppServices } from '../services.js';

export const INACTIVITY_ALERT_DAYS = 90;
/** Droits accordables à une personne en particulier (hypothèse : le seul cas est le compte DRH). */
export const PERSONAL_PERMISSIONS: readonly Permission[] = ['users.manage.limited'];
const DAY_MS = 86_400_000;

const USER_INCLUDE = {
  entityAccesses: { select: { legalEntityId: true } },
  storeAccesses: { select: { storeId: true, store: { select: { email: true } } } },
  spaceAccesses: { select: { space: true } },
  permissionGrants: { select: { permission: true } },
} as const;

type UserWithAccess = Prisma.UserGetPayload<{ include: typeof USER_INCLUDE }>;

/** Vue d'un compte pour l'administration : aucune empreinte, aucun secret. */
export function toAdminUser(user: UserWithAccess, now = new Date()): AdminUser {
  const reference = user.lastLoginAt ?? user.createdAt;
  return {
    id: user.id,
    kind: user.kind,
    role: user.role,
    login: user.login,
    firstName: user.firstName,
    lastName: user.lastName,
    isActive: user.isActive,
    activated: user.passwordHash !== null,
    mfaEnabled: user.mfaEnabledAt !== null,
    failedAttempts: user.failedAttempts,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    deactivatedAt: user.deactivatedAt?.toISOString() ?? null,
    passwordChangedAt: user.passwordChangedAt?.toISOString() ?? null,
    storeEmailMissing:
      user.kind === 'STORE_ACCOUNT' && !user.storeAccesses.some((access) => access.store.email),
    inactiveAlert:
      user.isActive && now.getTime() - reference.getTime() > INACTIVITY_ALERT_DAYS * DAY_MS,
    legalEntityIds: user.entityAccesses.map((access) => access.legalEntityId),
    storeIds: user.storeAccesses.map((access) => access.storeId),
    personId: user.personId,
    spaces: user.spaceAccesses.map((access) => access.space),
    personalPermissions: user.permissionGrants.map((grant) => grant.permission as Permission),
  };
}

/**
 * Gestion des comptes (docs/03 « Délégation ») : l'administrateur (users.manage) fait tout ; le
 * compte DRH (users.manage.limited) crée, désactive, réinitialise le mot de passe d'un magasin et débloque, sans
 * toucher aux comptes administrateur ou direction ni modifier des droits. Personne n'agit hors de
 * ses entités.
 */
export class UserAdminService {
  constructor(private readonly services: AppServices) {}

  private isFullManager(principal: Principal): boolean {
    return can(principal, 'users.manage');
  }

  /** Comptes que l'acteur peut voir : toutes leurs entités sont dans les siennes. */
  private visibleUsersWhere(principal: Principal): Prisma.UserWhereInput {
    return {
      entityAccesses: { every: { legalEntityId: { in: [...principal.legalEntityIds] } } },
    };
  }

  async list(principal: Principal, query: z.output<typeof userListQuerySchema>) {
    const inactiveBefore = new Date(Date.now() - INACTIVITY_ALERT_DAYS * DAY_MS);
    const where: Prisma.UserWhereInput = {
      AND: [
        this.visibleUsersWhere(principal),
        query.status === 'all' ? {} : { isActive: query.status === 'active' },
        query.role ? { role: query.role } : {},
        query.q
          ? {
              OR: [
                { login: { contains: query.q, mode: 'insensitive' } },
                { firstName: { contains: query.q, mode: 'insensitive' } },
                { lastName: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {},
        query.inactiveOnly
          ? {
              OR: [
                { lastLoginAt: { lt: inactiveBefore } },
                { lastLoginAt: null, createdAt: { lt: inactiveBefore } },
              ],
            }
          : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.services.prisma.user.findMany({
        where,
        include: USER_INCLUDE,
        orderBy: [{ kind: 'asc' }, { login: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.services.prisma.user.count({ where }),
    ]);
    return {
      items: items.map((user) => toAdminUser(user)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** Compte visible par l'acteur, sinon 404 (on ne révèle pas l'existence d'un compte hors périmètre). */
  async get(principal: Principal, userId: string): Promise<UserWithAccess> {
    const user = await this.services.prisma.user.findFirst({
      where: { AND: [{ id: userId }, this.visibleUsersWhere(principal)] },
      include: USER_INCLUDE,
    });
    if (!user) throw new AppError('NOT_FOUND');
    return user;
  }

  private assertMayManageRole(principal: Principal, role: Role): void {
    if (PROTECTED_ROLES.includes(role) && !this.isFullManager(principal)) {
      throw new AppError(
        'FORBIDDEN',
        'Seul un administrateur peut gérer les comptes administrateur et direction.',
      );
    }
  }

  /**
   * Rattachements cohérents (docs/03 règles 9 à 11) : entités dans le périmètre de l'acteur, une
   * seule entité pour MR/DR et consultation ; un MR/DR est relié à sa fiche de l'organigramme,
   * de la même entité, qui donne son périmètre.
   */
  private async validateAttachments(
    principal: Principal,
    role: Role,
    legalEntityIds: readonly string[],
    personId: string | null,
    userId?: string,
  ): Promise<void> {
    const outside = legalEntityIds.filter((id) => !principal.legalEntityIds.includes(id));
    if (outside.length > 0)
      throw new AppError(
        'FORBIDDEN',
        'Vous ne pouvez pas accorder une entité hors de votre périmètre.',
      );
    const entities = await this.services.prisma.legalEntity.count({
      where: { id: { in: [...legalEntityIds] } },
    });
    if (entities !== new Set(legalEntityIds).size)
      throw new AppError('VALIDATION_ERROR', 'Entité inconnue.');
    if (SINGLE_ENTITY_ROLES.includes(role) && legalEntityIds.length !== 1) {
      throw new AppError('VALIDATION_ERROR', 'Ce profil est rattaché à une seule entité.', [
        { path: 'legalEntityIds', message: 'Choisissez exactement une entité.' },
      ]);
    }
    if (role !== 'MRDR') {
      if (personId) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Seul un profil MR / DR est relié à l’organigramme.',
          [{ path: 'personId', message: 'Aucune fiche pour ce profil.' }],
        );
      }
      return;
    }
    if (!personId) {
      throw new AppError('VALIDATION_ERROR', 'Choisissez la fiche MR ou DR de l’organigramme.', [
        { path: 'personId', message: 'Fiche obligatoire pour un MR / DR.' },
      ]);
    }
    const person = await this.services.prisma.person.findUnique({
      where: { id: personId },
      select: { role: true, isActive: true, legalEntityId: true, user: { select: { id: true } } },
    });
    if (
      !person?.isActive ||
      (person.role !== 'REGIONAL_MANAGER' && person.role !== 'REGIONAL_DIRECTOR')
    ) {
      throw new AppError('VALIDATION_ERROR', 'Fiche MR ou DR introuvable ou inactive.', [
        { path: 'personId', message: 'Fiche invalide.' },
      ]);
    }
    if (person.legalEntityId !== legalEntityIds[0]) {
      throw new AppError('VALIDATION_ERROR', 'La fiche du MR / DR appartient à une autre entité.', [
        { path: 'personId', message: 'Fiche d’une autre entité.' },
      ]);
    }
    if (person.user && person.user.id !== userId) {
      throw new AppError('CONFLICT', 'Cette fiche est déjà reliée à un autre compte.');
    }
  }

  private spacesFor(
    principal: Principal,
    role: Role,
    requested: readonly Space[] | undefined,
  ): Space[] {
    if (!SPACE_LIMITED_ROLES.includes(role)) return [];
    // Le compte DRH ne modifie pas les droits : il applique les espaces par défaut du rôle.
    if (requested && this.isFullManager(principal)) return [...new Set(requested)];
    return [...(DEFAULT_SPACES[role] ?? [])];
  }

  async create(principal: Principal, input: CreateUserRequest, request: FastifyRequest) {
    const { prisma, audit, auth } = this.services;
    if (input.kind === 'STORE_ACCOUNT')
      return this.createStoreAccount(principal, input.storeId, request);

    this.assertMayManageRole(principal, input.role);
    const login = input.email.trim().toLowerCase();
    if (await prisma.user.findUnique({ where: { login }, select: { id: true } })) {
      throw new AppError('CONFLICT', 'Un compte existe déjà avec cette adresse.');
    }
    await this.validateAttachments(
      principal,
      input.role,
      input.legalEntityIds,
      input.personId ?? null,
    );
    const spaces = this.spacesFor(principal, input.role, input.spaces);

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          kind: 'PERSON',
          login,
          firstName: input.firstName,
          lastName: input.lastName,
          role: input.role,
          createdById: principal.userId,
          entityAccesses: {
            create: input.legalEntityIds.map((legalEntityId) => ({ legalEntityId })),
          },
          personId: input.personId ?? null,
          spaceAccesses: { create: spaces.map((space) => ({ space })) },
        },
        include: USER_INCLUDE,
      });
      await audit.record(
        {
          action: 'user.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'user',
          resourceId: created.id,
          after: toAdminUser(created),
          request,
        },
        tx,
      );
      return created;
    });
    await auth.sendActivation(user.id, request, actorOf(principal));
    return { user: toAdminUser(user) };
  }

  private async createStoreAccount(principal: Principal, storeId: string, request: FastifyRequest) {
    const { prisma, audit } = this.services;
    const store = await prisma.store.findUnique({ where: { id: storeId } });
    if (!store || !principal.legalEntityIds.includes(store.legalEntityId))
      throw new AppError('NOT_FOUND', 'Magasin introuvable.');
    if (await prisma.user.findUnique({ where: { login: store.gescode }, select: { id: true } })) {
      throw new AppError(
        'CONFLICT',
        'Ce magasin a déjà un compte. Réinitialisez son mot de passe si besoin.',
      );
    }
    // Le magasin choisit son mot de passe par le lien envoyé à son adresse (décision de la DSI).
    if (!store.email?.trim()) throw new AppError('VALIDATION_ERROR', STORE_EMAIL_MISSING);
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          kind: 'STORE_ACCOUNT',
          login: store.gescode,
          role: 'STORE',
          createdById: principal.userId,
          entityAccesses: { create: [{ legalEntityId: store.legalEntityId }] },
          storeAccesses: { create: [{ storeId: store.id }] },
        },
        include: USER_INCLUDE,
      });
      await audit.record(
        {
          action: 'user.create',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'user',
          resourceId: created.id,
          after: toAdminUser(created),
          request,
        },
        tx,
      );
      return created;
    });
    await this.services.auth.sendActivation(user.id, request, actorOf(principal));
    return { user: toAdminUser(user) };
  }

  async update(
    principal: Principal,
    userId: string,
    input: UpdateUserRequest,
    request: FastifyRequest,
  ) {
    const { prisma, audit, sessions } = this.services;
    if (!this.isFullManager(principal)) {
      throw new AppError(
        'FORBIDDEN',
        'Seul un administrateur peut modifier un profil ou des droits.',
      );
    }
    const existing = await this.get(principal, userId);
    if (
      existing.kind === 'STORE_ACCOUNT' &&
      (input.role || input.legalEntityIds || input.personId !== undefined || input.spaces)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Les rattachements d’un compte magasin suivent son magasin.',
      );
    }
    if (
      input.personalPermissions?.some((permission) => !PERSONAL_PERMISSIONS.includes(permission))
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Seule la gestion limitée des comptes s’accorde à une personne.',
      );
    }
    if (existing.id === principal.userId && input.role && input.role !== existing.role) {
      throw new AppError('FORBIDDEN', 'Vous ne pouvez pas modifier votre propre profil.');
    }

    const role = input.role ?? existing.role;
    const legalEntityIds =
      input.legalEntityIds ?? existing.entityAccesses.map((access) => access.legalEntityId);
    const roleChanged = role !== existing.role;
    const personId =
      input.personId !== undefined ? input.personId : role === 'MRDR' ? existing.personId : null;
    if (existing.kind === 'PERSON')
      await this.validateAttachments(principal, role, legalEntityIds, personId, existing.id);
    const spaces =
      input.spaces || roleChanged
        ? this.spacesFor(principal, role, input.spaces)
        : existing.spaceAccesses.map((access) => access.space);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.userEntityAccess.deleteMany({ where: { userId } });
      await tx.userSpaceAccess.deleteMany({ where: { userId } });
      if (input.personalPermissions) await tx.userPermissionGrant.deleteMany({ where: { userId } });
      const result = await tx.user.update({
        where: { id: userId },
        data: {
          firstName: input.firstName ?? existing.firstName,
          lastName: input.lastName ?? existing.lastName,
          role,
          personId,
          entityAccesses: { create: legalEntityIds.map((legalEntityId) => ({ legalEntityId })) },
          spaceAccesses: { create: spaces.map((space) => ({ space })) },
          ...(input.personalPermissions
            ? {
                permissionGrants: {
                  create: [...new Set(input.personalPermissions)].map((permission) => ({
                    permission,
                  })),
                },
              }
            : {}),
        },
        include: USER_INCLUDE,
      });
      await audit.record(
        {
          action: 'user.update',
          outcome: 'SUCCESS',
          actor: actorOf(principal),
          resourceType: 'user',
          resourceId: userId,
          before: toAdminUser(existing),
          after: toAdminUser(result),
          request,
        },
        tx,
      );
      return result;
    });

    // Un changement de profil ou d'entités peut changer l'obligation de double authentification :
    // les sessions ouvertes sont fermées par prudence.
    const entitiesChanged =
      [...legalEntityIds].sort().join() !==
      existing.entityAccesses
        .map((access) => access.legalEntityId)
        .sort()
        .join();
    if (roleChanged || entitiesChanged) await sessions.revokeAllForUser(userId);
    return toAdminUser(updated);
  }

  /** Cible d'une action limitée (DRH) : jamais un compte administrateur ou direction, jamais soi-même. */
  private async targetForAction(principal: Principal, userId: string): Promise<UserWithAccess> {
    const target = await this.get(principal, userId);
    this.assertMayManageRole(principal, target.role);
    if (target.id === principal.userId)
      throw new AppError('FORBIDDEN', 'Action impossible sur votre propre compte.');
    return target;
  }

  async setActive(principal: Principal, userId: string, active: boolean, request: FastifyRequest) {
    const { prisma, audit, sessions } = this.services;
    const target = await this.targetForAction(principal, userId);
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { isActive: active, deactivatedAt: active ? null : new Date() },
      include: USER_INCLUDE,
    });
    // Désactivation immédiate : toutes les sessions sont fermées (docs/05).
    const closed = active ? 0 : await sessions.revokeAllForUser(userId);
    await audit.record({
      action: active ? 'user.reactivate' : 'user.deactivate',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'user',
      resourceId: userId,
      before: { isActive: target.isActive },
      after: { isActive: active },
      metadata: { closedSessions: closed },
      request,
    });
    return toAdminUser(updated);
  }

  /**
   * Réinitialisation du mot de passe d'un compte magasin (départ, mutation, doute ; docs/05) :
   * l'ancien mot de passe cesse de fonctionner, les sessions sont fermées et un lien pour en
   * choisir un nouveau part à l'adresse du magasin.
   */
  async resetStorePassword(principal: Principal, userId: string, request: FastifyRequest) {
    const { prisma, audit, sessions, throttle, auth } = this.services;
    const target = await this.targetForAction(principal, userId);
    if (target.kind !== 'STORE_ACCOUNT')
      throw new AppError('VALIDATION_ERROR', 'Ce compte n’est pas un compte magasin.');
    if (!target.isActive) throw new AppError('VALIDATION_ERROR', 'Ce compte est désactivé.');
    // Vérifiée avant d'effacer quoi que ce soit : un magasin sans e-mail garde son accès.
    if (!(await auth.mailRecipient(target)))
      throw new AppError('VALIDATION_ERROR', STORE_EMAIL_MISSING);
    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: null, failedAttempts: 0, failureAlertSentAt: null },
    });
    const closed = await sessions.revokeAllForUser(userId);
    await throttle.reset(throttle.accountKey(target.login));
    await audit.record({
      action: 'user.store_password.reset',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'user',
      resourceId: userId,
      metadata: { closedSessions: closed },
      request,
    });
    await auth.sendActivation(userId, request, actorOf(principal));
  }

  /** Déblocage : remet à zéro les compteurs d'échecs (jamais de blocage définitif, docs/05). */
  async unlock(principal: Principal, userId: string, request: FastifyRequest) {
    const { prisma, audit, throttle } = this.services;
    const target = await this.targetForAction(principal, userId);
    await prisma.user.update({
      where: { id: userId },
      data: { failedAttempts: 0, failureAlertSentAt: null },
    });
    await throttle.reset(throttle.accountKey(target.login));
    await audit.record({
      action: 'user.unlock',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'user',
      resourceId: userId,
      request,
    });
  }

  /** Réinitialise la double authentification (téléphone perdu) : réenrôlement à la connexion. */
  async resetMfa(principal: Principal, userId: string, request: FastifyRequest) {
    const { prisma, audit, sessions } = this.services;
    if (!this.isFullManager(principal)) throw new AppError('FORBIDDEN');
    const target = await this.targetForAction(principal, userId);
    if (target.kind !== 'PERSON')
      throw new AppError(
        'VALIDATION_ERROR',
        'Les comptes magasin n’ont pas de double authentification.',
      );
    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: {
          mfaSecretEnc: null,
          mfaPendingSecretEnc: null,
          mfaEnabledAt: null,
          mfaLastStep: null,
        },
      }),
      prisma.mfaBackupCode.deleteMany({ where: { userId } }),
    ]);
    await sessions.revokeAllForUser(userId);
    await audit.record({
      action: 'user.mfa.reset',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'user',
      resourceId: userId,
      request,
    });
  }

  async resendActivation(principal: Principal, userId: string, request: FastifyRequest) {
    const target = await this.targetForAction(principal, userId);
    if (target.passwordHash !== null || !target.isActive) {
      throw new AppError('VALIDATION_ERROR', 'Ce compte est déjà activé ou désactivé.');
    }
    await this.services.auth.sendActivation(userId, request, actorOf(principal));
  }

  /** Comptes actifs pour le rapprochement avec la RH (docs/05) : même périmètre que l'écran. */
  async exportActiveCsv(principal: Principal, request: FastifyRequest): Promise<string> {
    const { prisma, audit } = this.services;
    const [users, entities] = await Promise.all([
      prisma.user.findMany({
        where: { AND: [this.visibleUsersWhere(principal), { isActive: true }] },
        include: USER_INCLUDE,
        orderBy: [{ kind: 'asc' }, { login: 'asc' }],
      }),
      prisma.legalEntity.findMany({ select: { id: true, code: true } }),
    ]);
    const entityCode = new Map(entities.map((entity) => [entity.id, entity.code]));
    const rows = [
      [
        'Identifiant',
        'Prénom',
        'Nom',
        'Type',
        'Profil',
        'Entités',
        'Dernière connexion',
        'Créé le',
        'Double authentification',
        'Inactif depuis 90 jours',
      ],
      ...users.map((user) => {
        const view = toAdminUser(user);
        return [
          view.login,
          view.firstName ?? '',
          view.lastName ?? '',
          view.kind === 'PERSON' ? 'Personne' : 'Compte magasin',
          view.role,
          view.legalEntityIds.map((id) => entityCode.get(id) ?? id).join(' '),
          view.lastLoginAt ?? '',
          view.createdAt,
          view.mfaEnabled ? 'oui' : 'non',
          view.inactiveAlert ? 'oui' : 'non',
        ];
      }),
    ];
    await audit.record({
      action: 'user.export',
      outcome: 'SUCCESS',
      actor: actorOf(principal),
      resourceType: 'user',
      metadata: { rows: users.length },
      request,
    });
    return toCsv(rows);
  }
}

/**
 * CSV pour Excel en français : séparateur « ; », BOM UTF-8. Une cellule commençant par = + - @
 * est préfixée d'une apostrophe (injection de formule).
 */
export function toCsv(rows: readonly (readonly string[])[]): string {
  const cell = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return `\uFEFF${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}
