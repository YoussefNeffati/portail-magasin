import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPrismaClient } from '../db.js';
import { AppError } from '../errors.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { createServices, type AppServices } from '../services.js';
import { resetTestDatabase } from '../test/reset-database.js';
import {
  describeDb,
  MemoryMailbox,
  TEST_DATABASE_URL,
  testAdapters,
  testConfig,
} from '../test/helpers.js';
import { initialiserPortail } from './initialisation.js';

/** Base vide dédiée : la base de test partagée contient toujours des administrateurs. */
const url = (() => {
  if (!TEST_DATABASE_URL) return '';
  const parsed = new URL(TEST_DATABASE_URL);
  parsed.pathname = '/portail_initialisation_test';
  return parsed.toString();
})();

const silent = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
  fatal: () => undefined,
  trace: () => undefined,
  silent: () => undefined,
  level: 'silent',
  child() {
    return this;
  },
};

describeDb('initialisation d’un environnement vide (intégration)', () => {
  let prisma: PrismaClient;
  let services: AppServices;
  const mailbox = new MemoryMailbox();
  const admin = { email: 'Premier.Admin@example.test', firstName: 'Prénom', lastName: 'Fictif' };

  beforeAll(async () => {
    await resetTestDatabase(url);
    prisma = createPrismaClient(url);
    const config = testConfig({ DATABASE_URL: url });
    services = createServices(config, prisma, testAdapters(prisma, mailbox), silent);
    await prisma.legalEntity.create({ data: { code: 'ENT-B', name: 'Entité B (déjà là)' } });
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('crée les entités manquantes et le premier administrateur, qui reçoit un lien d’activation', async () => {
    const result = await initialiserPortail(services, {
      entities: [
        { code: 'ENT-A', name: 'Entité A' },
        { code: 'ENT-B', name: 'Nom ignoré' },
      ],
      admin,
    });
    expect(result).toEqual({
      entitiesCreated: ['ENT-A'],
      entitiesKept: ['ENT-B'],
      admin: 'premier.admin@example.test',
      outcome: 'created',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { login: 'premier.admin@example.test' },
      include: { entityAccesses: true },
    });
    expect(user.role).toBe('ADMIN');
    expect(user.passwordHash).toBeNull();
    expect(user.entityAccesses).toHaveLength(2);
    expect((await prisma.legalEntity.findUniqueOrThrow({ where: { code: 'ENT-B' } })).name).toBe(
      'Entité B (déjà là)',
    );
    expect(mailbox.linkTokenTo('premier.admin@example.test')).toBeTruthy();
    expect(
      await prisma.auditLog.count({
        where: { action: 'system.initialisation', outcome: 'SUCCESS' },
      }),
    ).toBe(1);
  });

  it('relancée avant activation : nouveau lien pour le même administrateur, rien d’autre', async () => {
    const before = mailbox.sent.length;
    const result = await initialiserPortail(services, {
      entities: [{ code: 'ENT-C', name: 'Entité C' }],
      admin,
    });
    expect(result.outcome).toBe('resent');
    expect(mailbox.sent.length).toBe(before + 1);
    expect(await prisma.legalEntity.count({ where: { code: 'ENT-C' } })).toBe(0);
    // Une autre adresse est refusée : un administrateur est déjà en attente d'activation.
    await expect(
      initialiserPortail(services, {
        entities: [{ code: 'ENT-A', name: 'Entité A' }],
        admin: { ...admin, email: 'autre.admin@example.test' },
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('refusée une fois l’administrateur activé : la suite se fait dans « Comptes »', async () => {
    await prisma.user.update({
      where: { login: 'premier.admin@example.test' },
      data: { passwordHash: '$argon2id$fictif' },
    });
    await expect(
      initialiserPortail(services, { entities: [{ code: 'ENT-A', name: 'Entité A' }], admin }),
    ).rejects.toThrow(/Un administrateur existe déjà/);
  });

  it('refuse des données invalides', async () => {
    await expect(
      initialiserPortail(services, {
        entities: [],
        admin: { ...admin, email: 'pas-une-adresse' },
      }),
    ).rejects.toThrow();
  });
});
