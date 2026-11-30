import { randomInt, randomUUID } from 'node:crypto';
import type { Permission, Role, Space } from '@portail/shared';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { SecretBox } from '../auth/crypto.js';
import { hashSecret } from '../auth/passwords.js';
import { generateStoreAccessCode } from '../auth/store-codes.js';
import { generateTotpSecret, totpCode, totpStep } from '../auth/totp.js';
import { CSRF_HEADER } from '../policy/access.js';
import { DEFAULT_SPACES } from '../policy/defaults.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { TEST_ENV } from './helpers.js';

/**
 * Données fictives pour les tests : chaque appel crée des enregistrements uniques, ce qui permet
 * aux fichiers de test de tourner en parallèle sur la même base sans se gêner.
 */
const unique = () => randomUUID().slice(0, 8);

export const TEST_PASSWORD = 'phrase de passe fictive pour les tests';
export const testSecrets = new SecretBox(TEST_ENV.AUTH_SECRET_KEY);

/** Adresse IP unique : les compteurs anti-force brute par IP ne se mélangent pas entre tests. */
export function randomIp(): string {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
}

export async function createEntity(prisma: PrismaClient, label = 'Entité') {
  const code = `T-${unique()}`;
  return prisma.legalEntity.create({ data: { code, name: `${label} ${code}` } });
}

export async function createStore(prisma: PrismaClient, legalEntityId: string) {
  const gescode = String(randomInt(100_000, 999_999_999));
  return prisma.store.create({
    data: { gescode, name: `Magasin fictif ${gescode}`, banner: 'FRANPRIX', legalEntityId },
  });
}

export interface PersonOptions {
  role: Role;
  legalEntityIds: string[];
  /** MRDR : magasins suivis, via une fiche MR de l'organigramme créée et reliée au compte. */
  managedStoreIds?: string[];
  /** MRDR : fiche de l'organigramme existante à relier (prioritaire sur managedStoreIds). */
  personId?: string;
  spaces?: Space[];
  password?: string | null;
  mfa?: boolean;
  personalPermissions?: Permission[];
  isActive?: boolean;
}

/** Fiche fictive de l'organigramme (MR par défaut), éventuellement avec ses magasins. */
export async function createOrgPerson(
  prisma: PrismaClient,
  options: {
    role?: 'REGIONAL_MANAGER' | 'REGIONAL_DIRECTOR' | 'HR_OFFICER' | 'HEADQUARTERS';
    legalEntityId: string | null;
    managerId?: string | null;
    storeIds?: string[];
  },
) {
  const person = await prisma.person.create({
    data: {
      firstName: 'Prénom',
      lastName: `Fictif ${unique()}`,
      role: options.role ?? 'REGIONAL_MANAGER',
      email: `fiche.${unique()}@example.test`,
      legalEntityId: options.legalEntityId,
      managerId: options.managerId ?? null,
    },
  });
  if (options.storeIds?.length) {
    await prisma.store.updateMany({
      where: { id: { in: options.storeIds } },
      data: { regionalManagerId: person.id },
    });
  }
  return person;
}

export async function createPerson(prisma: PrismaClient, options: PersonOptions) {
  const email = `personne.${unique()}@example.test`;
  const mfaSecret = options.mfa ? generateTotpSecret() : null;
  const password = options.password === undefined ? TEST_PASSWORD : options.password;
  const personId =
    options.personId ??
    (options.role === 'MRDR'
      ? (
          await createOrgPerson(prisma, {
            legalEntityId: options.legalEntityIds[0] ?? null,
            storeIds: options.managedStoreIds ?? [],
          })
        ).id
      : null);
  const user = await prisma.user.create({
    data: {
      kind: 'PERSON',
      login: email,
      firstName: 'Prénom',
      lastName: 'Fictif',
      role: options.role,
      personId,
      isActive: options.isActive ?? true,
      passwordHash: password === null ? null : await hashSecret(password),
      ...(mfaSecret
        ? { mfaSecretEnc: testSecrets.encrypt(mfaSecret), mfaEnabledAt: new Date() }
        : {}),
      entityAccesses: {
        create: options.legalEntityIds.map((legalEntityId) => ({ legalEntityId })),
      },
      spaceAccesses: {
        create: (options.spaces ?? DEFAULT_SPACES[options.role] ?? []).map((space) => ({ space })),
      },
      permissionGrants: {
        create: (options.personalPermissions ?? []).map((permission) => ({ permission })),
      },
    },
  });
  return { user, email, password, mfaSecret, personId };
}

export async function createStoreAccount(
  prisma: PrismaClient,
  store: { id: string; gescode: string; legalEntityId: string },
) {
  const accessCode = generateStoreAccessCode();
  const user = await prisma.user.create({
    data: {
      kind: 'STORE_ACCOUNT',
      login: store.gescode,
      role: 'STORE',
      passwordHash: await hashSecret(accessCode),
      secretRotatedAt: new Date(),
      entityAccesses: { create: [{ legalEntityId: store.legalEntityId }] },
      storeAccesses: { create: [{ storeId: store.id }] },
    },
  });
  return { user, gescode: store.gescode, accessCode };
}

/** Code TOTP valide et jamais encore utilisé (pas suivant : toléré, et supérieur au dernier pas). */
export function nextTotp(secret: string, offset = 1): string {
  return totpCode(secret, totpStep(new Date()) + offset);
}

/**
 * Client HTTP de test : conserve le cookie de session et ajoute le jeton CSRF, comme le front.
 */
export class TestClient {
  cookie: string | undefined;
  csrf: string | undefined;
  readonly ip = randomIp();

  constructor(private readonly app: FastifyInstance) {}

  async request(options: InjectOptions): Promise<LightMyRequestResponse> {
    const headers: Record<string, string> = {
      ...(options.headers as Record<string, string> | undefined),
    };
    if (this.cookie) headers.cookie = this.cookie;
    if (this.csrf && options.method && options.method !== 'GET') headers[CSRF_HEADER] = this.csrf;
    const response = await this.app.inject({ remoteAddress: this.ip, ...options, headers });
    const setCookie = response.cookies.find((cookie) => cookie.name.endsWith('portail_session'));
    if (setCookie) {
      this.cookie = setCookie.value ? `${setCookie.name}=${setCookie.value}` : undefined;
      if (!setCookie.value) this.csrf = undefined;
    }
    return response;
  }

  get(url: string) {
    return this.request({ method: 'GET', url });
  }

  post(url: string, payload?: object) {
    return this.request({ method: 'POST', url, ...(payload ? { payload } : {}) });
  }

  /** Recharge le jeton CSRF de la session courante (comme le front après connexion). */
  async refreshCsrf(): Promise<void> {
    const response = await this.get('/auth/session');
    const body = response.json<{ authenticated: boolean; csrfToken?: string }>();
    this.csrf = body.csrfToken;
  }

  async login(identifier: string, secret: string): Promise<LightMyRequestResponse> {
    const response = await this.post('/auth/login', { identifier, secret });
    if (response.statusCode === 200) await this.refreshCsrf();
    return response;
  }

  /** Connexion complète (y compris le code TOTP si le compte a la double authentification). */
  async loginFully(identifier: string, secret: string, mfaSecret?: string | null): Promise<void> {
    const response = await this.login(identifier, secret);
    if (response.statusCode !== 200) throw new Error(`Connexion refusée : ${response.body}`);
    const { stage } = response.json<{ stage: string }>();
    if (stage === 'MFA_REQUIRED') {
      if (!mfaSecret) throw new Error('Secret TOTP manquant.');
      const verified = await this.post('/auth/mfa/verify', { code: nextTotp(mfaSecret) });
      if (verified.statusCode !== 200) throw new Error(`MFA refusée : ${verified.body}`);
      await this.refreshCsrf();
    } else if (stage !== 'ACTIVE') {
      throw new Error(`Stade inattendu : ${stage}`);
    }
  }
}
