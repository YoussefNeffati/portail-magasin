import { z } from 'zod';
import { AppError } from '../errors.js';
import type { AppServices } from '../services.js';

/** Entrée de l'initialisation : entités juridiques et premier administrateur (données réelles). */
export const initialisationSchema = z.object({
  entities: z
    .array(
      z.object({
        code: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9_-]{1,50}$/, 'Code d’entité : lettres, chiffres, « - » ou « _ ».'),
        name: z.string().trim().min(1).max(200),
      }),
    )
    .min(1, 'Au moins une entité juridique.'),
  admin: z.object({
    email: z.email('Adresse e-mail invalide.').transform((value) => value.toLowerCase()),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().min(1).max(100),
  }),
});
export type InitialisationInput = z.input<typeof initialisationSchema>;

export interface InitialisationResult {
  entitiesCreated: string[];
  entitiesKept: string[];
  admin: string;
  /** « created » : compte créé ; « resent » : compte jamais activé, nouveau lien envoyé. */
  outcome: 'created' | 'resent';
}

/**
 * Initialisation d'un environnement vide (phase 9) : crée les entités juridiques manquantes et
 * le **premier administrateur**, qui reçoit un lien d'activation (aucun mot de passe transmis).
 * Refusée dès qu'un administrateur actif a déjà activé son compte : ensuite, tous les comptes se
 * créent dans l'écran « Comptes » (ou par import). Seule exception : relancer pour le même
 * administrateur tant qu'il n'a pas activé son compte renvoie un nouveau lien.
 */
export async function initialiserPortail(
  services: AppServices,
  input: InitialisationInput,
): Promise<InitialisationResult> {
  const { entities, admin } = initialisationSchema.parse(input);
  const { prisma, audit, auth } = services;

  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN', kind: 'PERSON', isActive: true },
    select: { id: true, login: true, passwordHash: true },
  });
  const pending = admins.find((user) => user.login === admin.email && !user.passwordHash);
  if (pending && admins.every((user) => !user.passwordHash)) {
    await auth.sendActivation(pending.id, undefined, {
      userId: pending.id,
      login: 'initialisation',
    });
    return { entitiesCreated: [], entitiesKept: [], admin: admin.email, outcome: 'resent' };
  }
  if (admins.length > 0)
    throw new AppError(
      'CONFLICT',
      'Un administrateur existe déjà : créez les autres comptes depuis l’écran « Comptes ».',
    );
  if (await prisma.user.findUnique({ where: { login: admin.email }, select: { id: true } }))
    throw new AppError('CONFLICT', 'Un compte existe déjà avec cette adresse.');

  const { user, created, kept } = await prisma.$transaction(async (tx) => {
    const ids: string[] = [];
    const created: string[] = [];
    const kept: string[] = [];
    for (const entity of entities) {
      const existing = await tx.legalEntity.findUnique({ where: { code: entity.code } });
      if (existing) {
        kept.push(entity.code);
        ids.push(existing.id);
      } else {
        const row = await tx.legalEntity.create({ data: entity });
        created.push(entity.code);
        ids.push(row.id);
      }
    }
    const user = await tx.user.create({
      data: {
        kind: 'PERSON',
        login: admin.email,
        firstName: admin.firstName,
        lastName: admin.lastName,
        role: 'ADMIN',
        entityAccesses: { create: [...new Set(ids)].map((legalEntityId) => ({ legalEntityId })) },
      },
    });
    await audit.record(
      {
        action: 'system.initialisation',
        outcome: 'SUCCESS',
        actor: { userId: user.id, login: 'initialisation' },
        resourceType: 'user',
        resourceId: user.id,
        metadata: { entitiesCreated: created, entitiesKept: kept, role: 'ADMIN' },
      },
      tx,
    );
    return { user, created, kept };
  });
  await auth.sendActivation(user.id, undefined, { userId: user.id, login: 'initialisation' });
  return { entitiesCreated: created, entitiesKept: kept, admin: admin.email, outcome: 'created' };
}
