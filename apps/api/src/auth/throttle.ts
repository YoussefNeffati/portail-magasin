import type { AppConfig } from '../config/env.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { sha256 } from './crypto.js';

/** Au-delà de ce délai sans échec, le compteur repart de zéro. */
const FAILURE_MEMORY_MS = 24 * 3_600_000;

export interface ThrottleKeys {
  ip: string;
  account: string;
}

export interface ThrottleStatus {
  blocked: boolean;
  retryAfterSeconds: number;
}

/**
 * Anti-force brute stocké en base (fonctionne avec plusieurs instances) : compteurs par adresse IP
 * et par identifiant, délais croissants au-delà d'un seuil, jamais de blocage définitif (docs/05).
 * Les clés sont hachées : ni adresse IP ni identifiant en clair dans cette table.
 */
export class LoginThrottleService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: AppConfig,
  ) {}

  keysFor(ip: string, login: string): ThrottleKeys {
    return { ip: `ip:${sha256(ip)}`, account: this.accountKey(login) };
  }

  accountKey(login: string): string {
    return `account:${sha256(login)}`;
  }

  mfaKey(userId: string): string {
    return `mfa:${userId}`;
  }

  async status(keys: readonly string[], now = new Date()): Promise<ThrottleStatus> {
    const rows = await this.prisma.loginThrottle.findMany({ where: { key: { in: [...keys] } } });
    const until = Math.max(0, ...rows.map((row) => row.blockedUntil?.getTime() ?? 0));
    const remaining = Math.ceil((until - now.getTime()) / 1000);
    return { blocked: remaining > 0, retryAfterSeconds: Math.max(0, remaining) };
  }

  /** Enregistre un échec ; renvoie le nombre d'échecs consécutifs de la clé. */
  async recordFailure(key: string, threshold: number, now = new Date()): Promise<number> {
    const existing = await this.prisma.loginThrottle.findUnique({ where: { key } });
    const stale =
      !existing?.lastFailureAt ||
      now.getTime() - existing.lastFailureAt.getTime() > FAILURE_MEMORY_MS;
    const failures = stale ? 1 : existing.failures + 1;
    const blockedUntil =
      failures >= threshold
        ? new Date(now.getTime() + this.delaySeconds(failures - threshold) * 1000)
        : null;
    await this.prisma.loginThrottle.upsert({
      where: { key },
      create: { key, failures, lastFailureAt: now, blockedUntil },
      update: { failures, lastFailureAt: now, blockedUntil },
    });
    return failures;
  }

  /** Délai croissant : base × 2^n, plafonné. */
  delaySeconds(stepsOverThreshold: number): number {
    const base = this.config.AUTH_BLOCK_BASE_SECONDS;
    return Math.min(
      this.config.AUTH_BLOCK_MAX_SECONDS,
      base * 2 ** Math.min(stepsOverThreshold, 20),
    );
  }

  async reset(key: string): Promise<void> {
    await this.prisma.loginThrottle.deleteMany({ where: { key } });
  }
}
