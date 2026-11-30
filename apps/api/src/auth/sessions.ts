import type { Role, UserKind } from '@portail/shared';
import type { AppConfig } from '../config/env.js';
import type { PrismaClient, SessionStage } from '../generated/prisma/client.js';
import { randomToken, sha256 } from './crypto.js';

/** Une session en attente de double authentification expire vite. */
const PENDING_SESSION_MINUTES = 10;
/** On n'écrit la dernière activité qu'une fois par minute au plus. */
const TOUCH_INTERVAL_MS = 60_000;

export interface SessionUser {
  id: string;
  kind: UserKind;
  role: Role;
  login: string;
  firstName: string | null;
  lastName: string | null;
  mfaEnabledAt: Date | null;
}

export interface ActiveSession {
  id: string;
  stage: SessionStage;
  csrfToken: string;
  expiresAt: Date;
  user: SessionUser;
}

export interface SessionClient {
  ip: string;
  userAgent: string;
}

const USER_SELECT = {
  id: true,
  kind: true,
  role: true,
  login: true,
  firstName: true,
  lastName: true,
  mfaEnabledAt: true,
  isActive: true,
} as const;

/**
 * Sessions serveur (docs/05) : identifiant opaque aléatoire dans un cookie HttpOnly, seule son
 * empreinte SHA-256 est stockée ; expiration par inactivité et par durée maximale.
 */
export class SessionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: AppConfig,
  ) {}

  private limitsFor(kind: UserKind) {
    return kind === 'STORE_ACCOUNT'
      ? {
          idleMinutes: this.config.STORE_SESSION_IDLE_MINUTES,
          maxHours: this.config.STORE_SESSION_MAX_HOURS,
        }
      : { idleMinutes: this.config.SESSION_IDLE_MINUTES, maxHours: this.config.SESSION_MAX_HOURS };
  }

  async create(
    user: { id: string; kind: UserKind },
    stage: SessionStage,
    client: SessionClient,
    now = new Date(),
  ): Promise<{ token: string; id: string; expiresAt: Date }> {
    const limits = this.limitsFor(user.kind);
    const token = randomToken();
    const expiresAt =
      stage === 'ACTIVE'
        ? new Date(now.getTime() + limits.maxHours * 3_600_000)
        : new Date(now.getTime() + PENDING_SESSION_MINUTES * 60_000);
    const session = await this.prisma.session.create({
      data: {
        tokenHash: sha256(token),
        userId: user.id,
        stage,
        csrfToken: randomToken(),
        idleTimeoutMinutes: stage === 'ACTIVE' ? limits.idleMinutes : PENDING_SESSION_MINUTES,
        createdAt: now,
        lastSeenAt: now,
        expiresAt,
        ip: client.ip,
        userAgent: client.userAgent.slice(0, 500),
      },
    });
    return { token, id: session.id, expiresAt };
  }

  /** Session valide pour ce jeton, ou null (inconnue, révoquée, expirée, inactive, compte désactivé). */
  async find(token: string, now = new Date()): Promise<ActiveSession | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { select: USER_SELECT } },
    });
    if (!session || session.revokedAt || !session.user.isActive) return null;
    const idleDeadline = session.lastSeenAt.getTime() + session.idleTimeoutMinutes * 60_000;
    if (now >= session.expiresAt || now.getTime() >= idleDeadline) return null;

    if (now.getTime() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
      await this.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
    }
    const { isActive: _isActive, ...user } = session.user;
    return {
      id: session.id,
      stage: session.stage,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
      user,
    };
  }

  /**
   * Passe une session au stade suivant (après double authentification) en changeant d'identifiant :
   * l'ancien jeton cesse de fonctionner (rotation à chaque élévation de privilège).
   */
  async promote(
    sessionId: string,
    user: { id: string; kind: UserKind },
    client: SessionClient,
  ): Promise<{ token: string; id: string; expiresAt: Date }> {
    await this.revoke(sessionId);
    return this.create(user, 'ACTIVE', client);
  }

  async revoke(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Ferme toutes les sessions d'un compte, sauf éventuellement la session courante. */
  async revokeAllForUser(userId: string, exceptSessionId?: string): Promise<number> {
    const result = await this.prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
    return result.count;
  }
}
