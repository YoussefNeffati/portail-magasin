import { AppError } from '../errors.js';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

type Db = PrismaClient | Prisma.TransactionClient;

const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`;

/** Message commun (docs/03 règle 11), réutilisé par l'import ligne par ligne. */
export function crossEntityMessage(managerName: string): string {
  return `${managerName} suit des magasins d’une seule entité : ce magasin appartient à une autre entité.`;
}

/**
 * Cohérence des rattachements d'un magasin : son MR est un MR actif de la même entité (un MR ne
 * suit jamais des magasins de deux entités) ; son ou sa chargé(e) RH est actif(ve) et, s'il ou elle
 * a une entité, c'est celle du magasin. Renvoie la liste des problèmes (vide si cohérent).
 */
export async function storeLinkIssues(
  db: Db,
  store: { legalEntityId: string; regionalManagerId?: string | null; hrOfficerId?: string | null },
): Promise<{ field: 'regionalManagerId' | 'hrOfficerId'; message: string }[]> {
  const issues: { field: 'regionalManagerId' | 'hrOfficerId'; message: string }[] = [];
  if (store.regionalManagerId) {
    const manager = await db.person.findUnique({ where: { id: store.regionalManagerId } });
    if (!manager?.isActive || manager.role !== 'REGIONAL_MANAGER') {
      issues.push({
        field: 'regionalManagerId',
        message: 'MR introuvable ou inactif dans l’organigramme.',
      });
    } else if (manager.legalEntityId !== store.legalEntityId) {
      issues.push({ field: 'regionalManagerId', message: crossEntityMessage(fullName(manager)) });
    }
  }
  if (store.hrOfficerId) {
    const officer = await db.person.findUnique({ where: { id: store.hrOfficerId } });
    if (!officer?.isActive || officer.role !== 'HR_OFFICER') {
      issues.push({
        field: 'hrOfficerId',
        message: 'Chargé(e) RH introuvable ou inactif(ve) dans l’organigramme.',
      });
    } else if (officer.legalEntityId && officer.legalEntityId !== store.legalEntityId) {
      issues.push({
        field: 'hrOfficerId',
        message: `${fullName(officer)} est rattaché(e) à une autre entité.`,
      });
    }
  }
  return issues;
}

export async function assertStoreLinks(
  db: Db,
  store: { legalEntityId: string; regionalManagerId?: string | null; hrOfficerId?: string | null },
): Promise<void> {
  const issues = await storeLinkIssues(db, store);
  const first = issues[0];
  if (first) {
    throw new AppError(
      'VALIDATION_ERROR',
      first.message,
      issues.map((issue) => ({ path: issue.field, message: issue.message })),
    );
  }
}

/**
 * Cohérence d'une fiche de l'organigramme : un MR ou un DR a une entité ; le DR d'un MR est un DR
 * actif de la même entité ; une fiche existante ne peut pas changer d'entité ou de rôle si ses
 * magasins ou ses MR deviendraient incohérents.
 */
export async function personLinkIssues(
  db: Db,
  person: {
    id?: string;
    role: string;
    legalEntityId: string | null;
    managerId: string | null;
  },
): Promise<{ field: string; message: string }[]> {
  const issues: { field: string; message: string }[] = [];
  const isManagerRole = person.role === 'REGIONAL_MANAGER' || person.role === 'REGIONAL_DIRECTOR';
  if (isManagerRole && !person.legalEntityId) {
    issues.push({ field: 'legalEntityId', message: 'Un MR ou un DR appartient à une entité.' });
  }
  if (person.managerId) {
    if (person.role !== 'REGIONAL_MANAGER') {
      issues.push({ field: 'managerId', message: 'Seul un MR est rattaché à un DR.' });
    } else {
      const manager = await db.person.findUnique({ where: { id: person.managerId } });
      if (!manager?.isActive || manager.role !== 'REGIONAL_DIRECTOR') {
        issues.push({
          field: 'managerId',
          message: 'DR introuvable ou inactif dans l’organigramme.',
        });
      } else if (manager.legalEntityId !== person.legalEntityId) {
        issues.push({
          field: 'managerId',
          message: `${fullName(manager)} appartient à une autre entité.`,
        });
      }
    }
  }
  if (person.id) {
    const stores = await db.store.findMany({
      where: { regionalManagerId: person.id },
      select: { legalEntityId: true },
    });
    if (stores.length > 0 && person.role !== 'REGIONAL_MANAGER') {
      issues.push({ field: 'role', message: 'Retirez d’abord les magasins suivis par ce MR.' });
    } else if (stores.some((store) => store.legalEntityId !== person.legalEntityId)) {
      issues.push({
        field: 'legalEntityId',
        message: 'Ce MR suit des magasins de son entité actuelle.',
      });
    }
    const reports = await db.person.findMany({
      where: { managerId: person.id },
      select: { legalEntityId: true },
    });
    if (reports.length > 0 && person.role !== 'REGIONAL_DIRECTOR') {
      issues.push({ field: 'role', message: 'Rattachez d’abord ses MR à un autre DR.' });
    } else if (reports.some((report) => report.legalEntityId !== person.legalEntityId)) {
      issues.push({
        field: 'legalEntityId',
        message: 'Ce DR encadre des MR de son entité actuelle.',
      });
    }
  }
  return issues;
}

export async function assertPersonLinks(
  db: Db,
  person: { id?: string; role: string; legalEntityId: string | null; managerId: string | null },
): Promise<void> {
  const issues = await personLinkIssues(db, person);
  const first = issues[0];
  if (first) {
    throw new AppError(
      'VALIDATION_ERROR',
      first.message,
      issues.map((issue) => ({ path: issue.field, message: issue.message })),
    );
  }
}
