import { setTimeout as sleep } from 'node:timers/promises';
import type { Role, UserKind } from '@portail/shared';
import type { FastifyRequest } from 'fastify';
import QRCode from 'qrcode';
import type { Adapters } from '../adapters/index.js';
import type { AuditService } from '../audit/audit-service.js';
import type { AppConfig } from '../config/env.js';
import { AppError } from '../errors.js';
import type { PrismaClient, SessionStage } from '../generated/prisma/client.js';
import { randomCode, randomToken, type SecretBox, sha256 } from './crypto.js';
import { activationMail, passwordResetMail, storeFailureAlertMail } from './mails.js';
import { hashSecret, passwordPolicyIssues, verifySecret } from './passwords.js';
import type { SessionClient, SessionService } from './sessions.js';
import type { LoginThrottleService } from './throttle.js';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp.js';

export const BACKUP_CODE_COUNT = 10;
const BACKUP_CODE_LENGTH = 10;
const TOTP_ISSUER = 'Portail magasin';

const INVALID_CREDENTIALS = 'Identifiant ou mot de passe incorrect.';
const INVALID_LINK = 'Ce lien n’est plus valide. Demandez-en un nouveau.';
const INVALID_CODE = 'Code incorrect.';

export interface LoginResult {
  token: string;
  expiresAt: Date;
  stage: SessionStage;
}

export interface MfaUser {
  id: string;
  kind: UserKind;
  role: Role;
  login: string;
}

/**
 * Double authentification imposée ? Décision de la DSI (décembre 2026) : non par défaut, elle reste
 * proposée à chacun. Réglages pour la réimposer : MFA_REQUIRED_ROLES (rôles) et
 * MFA_REQUIRED_MULTI_ENTITY (comptes qui voient plusieurs entités). Jamais sur un compte magasin.
 */
export function isMfaRequired(
  config: AppConfig,
  user: { kind: UserKind; role: Role },
  entityCount: number,
): boolean {
  if (user.kind === 'STORE_ACCOUNT') return false;
  const roles = config.MFA_REQUIRED_ROLES.split(',').filter(Boolean);
  return (
    roles.includes(user.role) || (config.MFA_REQUIRED_MULTI_ENTITY === 'true' && entityCount > 1)
  );
}

/** Message d'un compte magasin sans e-mail : ni lien d'activation, ni réinitialisation. */
export const STORE_EMAIL_MISSING =
  'Ce magasin n’a pas d’adresse e-mail : renseignez-la dans « Référentiels », puis « Magasins ».';

function actorOfUser(user: MfaUser): { userId: string; login: string } {
  return { userId: user.id, login: user.login };
}

export function formatBackupCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

function normalizeBackupCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase();
}

/** Identifiant saisi : une adresse e-mail désigne une personne, sinon c'est un Gescode. */
export function parseIdentifier(identifier: string): { kind: UserKind; login: string } {
  const trimmed = identifier.trim();
  return trimmed.includes('@')
    ? { kind: 'PERSON', login: trimmed.toLowerCase() }
    : { kind: 'STORE_ACCOUNT', login: trimmed };
}

interface Dependencies {
  prisma: PrismaClient;
  config: AppConfig;
  adapters: Adapters;
  sessions: SessionService;
  throttle: LoginThrottleService;
  audit: AuditService;
  secrets: SecretBox;
}

/**
 * Parcours d'authentification (docs/05) : connexion, double authentification, activation,
 * réinitialisation et changement de mot de passe. Aucun secret n'est journalisé ni renvoyé, hors
 * l'affichage unique prévu (QR d'enrôlement, codes de secours).
 */
export class AuthService {
  constructor(private readonly deps: Dependencies) {}

  private get baseUrl(): string {
    return this.deps.config.APP_BASE_URL.replace(/\/$/, '');
  }

  /** Durée de réponse plancher : ne révèle ni l'existence du compte ni la cause d'un refus. */
  private async padResponse(startedAt: number): Promise<void> {
    const remaining = this.deps.config.AUTH_MIN_RESPONSE_MS - (Date.now() - startedAt);
    if (remaining > 0) await sleep(remaining);
  }

  async login(
    identifier: string,
    secret: string,
    client: SessionClient,
    request: FastifyRequest,
    previousSessionId?: string,
  ): Promise<LoginResult> {
    const startedAt = Date.now();
    const { prisma, config, throttle, audit, sessions, adapters } = this.deps;
    const { kind, login } = parseIdentifier(identifier);
    const keys = throttle.keysFor(client.ip, login);

    const status = await throttle.status([keys.ip, keys.account]);
    if (status.blocked) {
      await audit.recordSafely({
        action: 'auth.login',
        outcome: 'DENIED',
        request,
        metadata: { reason: 'throttled' },
      });
      await this.padResponse(startedAt);
      throw new AppError(
        'RATE_LIMITED',
        `Trop de tentatives. Réessayez dans ${Math.max(1, Math.ceil(status.retryAfterSeconds / 60))} minute(s).`,
      );
    }

    const result = await adapters.auth.authenticate(
      kind === 'PERSON'
        ? { kind: 'password', email: login, password: secret }
        : { kind: 'store-password', gescode: login, password: secret },
    );

    if (!result.ok) {
      await throttle.recordFailure(keys.ip, config.AUTH_IP_FAILURE_THRESHOLD);
      await throttle.recordFailure(keys.account, config.AUTH_ACCOUNT_FAILURE_THRESHOLD);
      await this.recordAccountFailure(login, request);
      await this.padResponse(startedAt);
      throw new AppError('UNAUTHENTICATED', INVALID_CREDENTIALS);
    }

    const user = await prisma.user.update({
      where: { id: result.userId },
      data: { failedAttempts: 0, failureAlertSentAt: null },
      select: {
        id: true,
        kind: true,
        role: true,
        login: true,
        mfaEnabledAt: true,
        _count: { select: { entityAccesses: true } },
      },
    });
    await throttle.reset(keys.account);
    if (previousSessionId) await sessions.revoke(previousSessionId);

    const stage: SessionStage =
      user.kind === 'STORE_ACCOUNT'
        ? 'ACTIVE'
        : user.mfaEnabledAt
          ? 'MFA_REQUIRED'
          : isMfaRequired(config, user, user._count.entityAccesses)
            ? 'MFA_ENROLLMENT_REQUIRED'
            : 'ACTIVE';

    const session = await sessions.create(user, stage, client);
    if (stage === 'ACTIVE') {
      await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    }
    await audit.record({
      action: 'auth.login',
      outcome: 'SUCCESS',
      actor: { userId: user.id, login: user.login },
      request,
      metadata: { stage, userAgent: client.userAgent },
    });
    await this.padResponse(startedAt);
    return { token: session.token, expiresAt: session.expiresAt, stage };
  }

  /** Échec sur un compte existant : compteur, trace et, pour un compte magasin, alerte au siège. */
  private async recordAccountFailure(login: string, request: FastifyRequest): Promise<void> {
    const { prisma, config, audit, adapters } = this.deps;
    const user = await prisma.user.findUnique({
      where: { login },
      select: { id: true, kind: true },
    });
    if (!user) {
      // L'identifiant saisi n'est pas conservé : ce pourrait être un mot de passe tapé au mauvais endroit.
      await audit.recordSafely({
        action: 'auth.login',
        outcome: 'FAILURE',
        request,
        metadata: { knownAccount: false },
      });
      return;
    }
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { failedAttempts: { increment: 1 } },
      select: { failedAttempts: true, failureAlertSentAt: true, kind: true, login: true },
    });
    await audit.recordSafely({
      action: 'auth.login',
      outcome: 'FAILURE',
      actor: { userId: user.id, login: updated.login },
      request,
      metadata: { knownAccount: true, failedAttempts: updated.failedAttempts },
    });

    if (
      updated.kind === 'STORE_ACCOUNT' &&
      updated.failedAttempts >= config.AUTH_STORE_ALERT_THRESHOLD &&
      !updated.failureAlertSentAt
    ) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failureAlertSentAt: new Date() },
      });
      const recipients = await this.accountManagers();
      if (recipients.length > 0) {
        await adapters.mail.send(
          storeFailureAlertMail(recipients, this.baseUrl, updated.login, updated.failedAttempts),
        );
      }
      await audit.recordSafely({
        action: 'auth.store.failure_alert',
        outcome: 'SUCCESS',
        resourceType: 'user',
        resourceId: user.id,
        request,
        metadata: { failedAttempts: updated.failedAttempts, recipients: recipients.length },
      });
    }
  }

  /** Destinataires des alertes : comptes actifs autorisés à gérer les comptes (admin, DRH). */
  private async accountManagers(): Promise<string[]> {
    const { prisma } = this.deps;
    const managerRoles = await prisma.permissionGrant.findMany({
      where: { permission: 'users.manage' },
      select: { role: true },
    });
    const users = await prisma.user.findMany({
      where: {
        kind: 'PERSON',
        isActive: true,
        OR: [
          { role: { in: managerRoles.map((grant) => grant.role) } },
          { permissionGrants: { some: { permission: 'users.manage.limited' } } },
        ],
      },
      select: { login: true },
    });
    return users.map((user) => user.login);
  }

  // ─── Double authentification ────────────────────────────────────────────────────────────────

  async startMfaEnrollment(user: MfaUser, request: FastifyRequest) {
    const { prisma, secrets, audit } = this.deps;
    if (user.kind !== 'PERSON')
      throw new AppError(
        'FORBIDDEN',
        'Les comptes magasin n’utilisent pas la double authentification.',
      );
    const current = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { mfaEnabledAt: true },
    });
    if (current.mfaEnabledAt)
      throw new AppError('CONFLICT', 'La double authentification est déjà activée.');

    const secret = generateTotpSecret();
    await prisma.user.update({
      where: { id: user.id },
      data: { mfaPendingSecretEnc: secrets.encrypt(secret) },
    });
    await audit.record({
      action: 'auth.mfa.enrollment_started',
      outcome: 'SUCCESS',
      actor: actorOfUser(user),
      request,
    });
    const uri = otpauthUri(TOTP_ISSUER, user.login, secret);
    // Seul affichage du secret : nécessaire pour l'ajouter à l'application d'authentification.
    return {
      otpauthUri: uri,
      qrCodeDataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 240 }),
      manualKey: secret,
    };
  }

  async confirmMfaEnrollment(
    user: MfaUser,
    code: string,
    sessionId: string,
    stage: SessionStage,
    client: SessionClient,
    request: FastifyRequest,
  ): Promise<{ backupCodes: string[]; session?: { token: string; expiresAt: Date } }> {
    const { prisma, secrets, audit, sessions } = this.deps;
    const current = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { mfaPendingSecretEnc: true, mfaEnabledAt: true },
    });
    if (current.mfaEnabledAt)
      throw new AppError('CONFLICT', 'La double authentification est déjà activée.');
    if (!current.mfaPendingSecretEnc)
      throw new AppError('VALIDATION_ERROR', 'Commencez par afficher le QR code.');

    const secret = secrets.decrypt(current.mfaPendingSecretEnc);
    const step = verifyTotp(secret, code.trim(), new Date(), null);
    if (step === null) {
      await audit.recordSafely({
        action: 'auth.mfa.enrollment_confirmed',
        outcome: 'FAILURE',
        actor: actorOfUser(user),
        request,
      });
      throw new AppError('VALIDATION_ERROR', INVALID_CODE);
    }

    const backupCodes = Array.from({ length: BACKUP_CODE_COUNT }, () =>
      randomCode(BACKUP_CODE_LENGTH),
    );
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          mfaSecretEnc: current.mfaPendingSecretEnc,
          mfaPendingSecretEnc: null,
          mfaEnabledAt: new Date(),
          mfaLastStep: BigInt(step),
        },
      });
      await tx.mfaBackupCode.deleteMany({ where: { userId: user.id } });
      await tx.mfaBackupCode.createMany({
        data: backupCodes.map((backupCode) => ({
          userId: user.id,
          codeHash: secrets.pepperedHash(backupCode),
        })),
      });
      await audit.record(
        {
          action: 'auth.mfa.enrollment_confirmed',
          outcome: 'SUCCESS',
          actor: actorOfUser(user),
          request,
        },
        tx,
      );
    });

    const formatted = backupCodes.map(formatBackupCode);
    if (stage !== 'MFA_ENROLLMENT_REQUIRED') return { backupCodes: formatted };
    const session = await sessions.promote(sessionId, user, client);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return { backupCodes: formatted, session };
  }

  async verifyMfa(
    user: MfaUser,
    code: string,
    sessionId: string,
    client: SessionClient,
    request: FastifyRequest,
  ): Promise<{ token: string; expiresAt: Date }> {
    const { prisma, secrets, audit, sessions, throttle, config } = this.deps;
    const key = throttle.mfaKey(user.id);
    const status = await throttle.status([key]);
    if (status.blocked) throw new AppError('RATE_LIMITED');

    const current = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { mfaSecretEnc: true, mfaLastStep: true },
    });
    if (!current.mfaSecretEnc) throw new AppError('MFA_REQUIRED');

    const input = code.trim();
    let method: 'totp' | 'backup' | null = null;
    if (/^\d{6}$/.test(input)) {
      const lastStep = current.mfaLastStep === null ? null : Number(current.mfaLastStep);
      const step = verifyTotp(secrets.decrypt(current.mfaSecretEnc), input, new Date(), lastStep);
      if (step !== null) {
        // Mise à jour conditionnelle : deux requêtes simultanées ne peuvent pas utiliser le même code.
        const updated = await prisma.user.updateMany({
          where: {
            id: user.id,
            OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: BigInt(step) } }],
          },
          data: { mfaLastStep: BigInt(step) },
        });
        if (updated.count === 1) method = 'totp';
      }
    } else {
      const used = await prisma.mfaBackupCode.updateMany({
        where: {
          userId: user.id,
          usedAt: null,
          codeHash: secrets.pepperedHash(normalizeBackupCode(input)),
        },
        data: { usedAt: new Date() },
      });
      if (used.count === 1) method = 'backup';
    }

    if (!method) {
      await throttle.recordFailure(key, config.AUTH_ACCOUNT_FAILURE_THRESHOLD);
      await audit.recordSafely({
        action: 'auth.mfa.verify',
        outcome: 'FAILURE',
        actor: actorOfUser(user),
        request,
      });
      throw new AppError('UNAUTHENTICATED', INVALID_CODE);
    }

    await throttle.reset(key);
    const session = await sessions.promote(sessionId, user, client);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit.record({
      action: 'auth.mfa.verify',
      outcome: 'SUCCESS',
      actor: actorOfUser(user),
      request,
      metadata: { method },
    });
    return session;
  }

  // ─── Liens d'activation et de réinitialisation ──────────────────────────────────────────────

  /**
   * Adresse des mails d'un compte : l'e-mail de la personne, ou celui du magasin pour un compte
   * magasin (référentiel des magasins). null : magasin sans e-mail.
   */
  async mailRecipient(user: {
    id: string;
    kind: UserKind;
    login: string;
  }): Promise<{ to: string; gescode?: string } | null> {
    if (user.kind === 'PERSON') return { to: user.login };
    const access = await this.deps.prisma.userStoreAccess.findFirst({
      where: { userId: user.id },
      select: { store: { select: { email: true, gescode: true } } },
    });
    const email = access?.store.email?.trim();
    return email ? { to: email, gescode: access?.store.gescode ?? user.login } : null;
  }

  /**
   * Crée un lien d'activation (les précédents sont invalidés) et l'envoie par mail : à la personne,
   * ou à l'adresse du magasin pour un compte magasin.
   */
  async sendActivation(
    userId: string,
    request: FastifyRequest | undefined,
    actor: { userId: string; login: string },
  ): Promise<void> {
    const { prisma, config, adapters, audit } = this.deps;
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, login: true, kind: true },
    });
    const recipient = await this.mailRecipient(user);
    if (!recipient) throw new AppError('VALIDATION_ERROR', STORE_EMAIL_MISSING);
    const token = await this.issueToken(userId, 'ACTIVATION', config.ACTIVATION_TOKEN_HOURS * 60);
    await adapters.mail.send(
      activationMail(
        recipient.to,
        this.baseUrl,
        token,
        config.ACTIVATION_TOKEN_HOURS,
        recipient.gescode,
      ),
    );
    await audit.record({
      action: 'auth.activation.sent',
      outcome: 'SUCCESS',
      actor,
      resourceType: 'user',
      resourceId: userId,
      ...(request ? { request } : {}),
    });
  }

  private async issueToken(
    userId: string,
    purpose: 'ACTIVATION' | 'PASSWORD_RESET',
    minutes: number,
  ): Promise<string> {
    const { prisma } = this.deps;
    const token = randomToken();
    await prisma.$transaction([
      prisma.authToken.updateMany({
        where: { userId, purpose, usedAt: null },
        data: { usedAt: new Date() },
      }),
      prisma.authToken.create({
        data: {
          userId,
          purpose,
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + minutes * 60_000),
        },
      }),
    ]);
    return token;
  }

  /**
   * Mot de passe oublié, pour tous les comptes : adresse e-mail (personne) ou Gescode (magasin, le
   * lien part à l'adresse du magasin). Même réponse et même durée que le compte existe ou non ;
   * limité par adresse IP et par compte (pas d'envoi en rafale vers une même boîte).
   */
  async requestPasswordReset(
    identifier: string,
    ip: string,
    request: FastifyRequest,
  ): Promise<void> {
    const startedAt = Date.now();
    const { prisma, config, adapters, audit, throttle } = this.deps;
    const { kind, login } = parseIdentifier(identifier);
    const ipKey = `reset:${sha256(ip)}`;
    const accountKey = `reset-account:${sha256(login)}`;
    if ((await throttle.status([ipKey, accountKey])).blocked) {
      await this.padResponse(startedAt);
      return;
    }
    await throttle.recordFailure(ipKey, config.AUTH_IP_FAILURE_THRESHOLD);
    await throttle.recordFailure(accountKey, config.AUTH_ACCOUNT_FAILURE_THRESHOLD);

    const user = await prisma.user.findUnique({
      where: { login },
      select: { id: true, kind: true, isActive: true, passwordHash: true, login: true },
    });
    if (user?.kind === kind && user.isActive && user.passwordHash) {
      const recipient = await this.mailRecipient(user);
      if (recipient) {
        const token = await this.issueToken(
          user.id,
          'PASSWORD_RESET',
          config.PASSWORD_RESET_TOKEN_MINUTES,
        );
        await adapters.mail.send(
          passwordResetMail(
            recipient.to,
            this.baseUrl,
            token,
            config.PASSWORD_RESET_TOKEN_MINUTES,
            recipient.gescode,
          ),
        );
      }
      await audit.record({
        action: 'auth.password_reset.requested',
        outcome: recipient ? 'SUCCESS' : 'FAILURE',
        actor: { userId: user.id, login: user.login },
        request,
        ...(recipient ? {} : { metadata: { reason: 'store_email_missing' } }),
      });
    }
    await this.padResponse(startedAt);
  }

  /**
   * Consomme un jeton (activation ou réinitialisation) et fixe le mot de passe. Le jeton est marqué
   * utilisé par une mise à jour conditionnelle : un second usage, même simultané, échoue.
   */
  async setPasswordWithToken(
    token: string,
    purpose: 'ACTIVATION' | 'PASSWORD_RESET',
    password: string,
    request: FastifyRequest,
  ): Promise<void> {
    const { prisma, audit, sessions, throttle } = this.deps;
    const record = await prisma.authToken.findUnique({
      where: { tokenHash: sha256(token) },
      include: {
        user: { select: { id: true, login: true, isActive: true, kind: true, passwordHash: true } },
      },
    });
    const valid =
      record?.purpose === purpose &&
      !record.usedAt &&
      record.expiresAt > new Date() &&
      record.user.isActive &&
      (purpose === 'PASSWORD_RESET'
        ? record.user.passwordHash !== null
        : record.user.passwordHash === null);
    if (!valid) {
      await audit.recordSafely({
        action: `auth.${purpose.toLowerCase()}`,
        outcome: 'FAILURE',
        request,
        metadata: { reason: 'invalid_token' },
      });
      throw new AppError('VALIDATION_ERROR', INVALID_LINK);
    }

    const issues = passwordPolicyIssues(password, { login: record.user.login });
    if (issues.length > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        issues[0],
        issues.map((message) => ({ path: 'password', message })),
      );
    }
    const passwordHash = await hashSecret(password);

    const consumed = await prisma.$transaction(async (tx) => {
      const used = await tx.authToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (used.count !== 1) return false;
      await tx.user.update({
        where: { id: record.user.id },
        data: { passwordHash, passwordChangedAt: new Date(), failedAttempts: 0 },
      });
      await audit.record(
        {
          action: purpose === 'ACTIVATION' ? 'auth.activation' : 'auth.password_reset',
          outcome: 'SUCCESS',
          actor: { userId: record.user.id, login: record.user.login },
          request,
        },
        tx,
      );
      return true;
    });
    if (!consumed) throw new AppError('VALIDATION_ERROR', INVALID_LINK);

    // Une réinitialisation ferme toutes les sessions ouvertes (docs/05).
    await sessions.revokeAllForUser(record.user.id);
    await throttle.reset(throttle.accountKey(record.user.login));
  }

  async changePassword(
    user: MfaUser,
    currentPassword: string,
    newPassword: string,
    sessionId: string,
    request: FastifyRequest,
  ): Promise<void> {
    const { prisma, audit, sessions } = this.deps;
    const current = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { passwordHash: true },
    });
    if (!current.passwordHash || !(await verifySecret(current.passwordHash, currentPassword))) {
      await audit.recordSafely({
        action: 'auth.password_change',
        outcome: 'FAILURE',
        actor: actorOfUser(user),
        request,
      });
      throw new AppError('VALIDATION_ERROR', 'Mot de passe actuel incorrect.', [
        { path: 'currentPassword', message: 'Mot de passe actuel incorrect.' },
      ]);
    }
    const issues = passwordPolicyIssues(newPassword, { login: user.login });
    if (issues.length > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        issues[0],
        issues.map((message) => ({ path: 'newPassword', message })),
      );
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashSecret(newPassword), passwordChangedAt: new Date() },
    });
    const closed = await sessions.revokeAllForUser(user.id, sessionId);
    await audit.record({
      action: 'auth.password_change',
      outcome: 'SUCCESS',
      actor: actorOfUser(user),
      request,
      metadata: { closedSessions: closed },
    });
  }
}
