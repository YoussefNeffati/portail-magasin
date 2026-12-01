import type { Permission } from '@portail/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { can, storeScope, type Principal } from './policy.js';

/**
 * RH (docs/03, prompt 05) : chaque droit s'exerce dans le périmètre magasin + entité et, pour un
 * profil du siège limité à ses espaces, dans l'espace RH. Un compte magasin dépose et voit le
 * statut ; le détail est réservé au MR/DR et à la RH (A8) ; les événements internes à la RH.
 */
export function canHr(
  principal: Principal,
  permission: Permission,
  store?: { id: string; legalEntityId: string },
): boolean {
  return can(principal, permission, {
    space: 'HR',
    ...(store ? { storeId: store.id, legalEntityId: store.legalEntityId } : {}),
  });
}

const NONE = { id: { in: [] as string[] } };

/** Dossiers dont l'utilisateur peut lire le détail (jamais un compte magasin). */
export function canReadSanctionDetail(principal: Principal): boolean {
  if (principal.kind === 'STORE_ACCOUNT') return false;
  return canHr(principal, 'hr.sanction.view') || canHr(principal, 'hr.sanction.process');
}

export function sanctionDetailScope(principal: Principal): Prisma.DisciplinaryRequestWhereInput {
  if (!canReadSanctionDetail(principal)) return NONE;
  return { store: storeScope(principal) };
}

/** Dossiers dont l'utilisateur peut voir le statut (dépôt et statut : magasin, MR/DR, RH). */
export function sanctionStatusScope(principal: Principal): Prisma.DisciplinaryRequestWhereInput {
  if (
    !canHr(principal, 'hr.sanction.create') &&
    !canHr(principal, 'hr.sanction.view') &&
    !canHr(principal, 'hr.sanction.process')
  )
    return NONE;
  return { store: storeScope(principal) };
}

export function inspectionScope(principal: Principal): Prisma.LaborInspectionVisitWhereInput {
  if (principal.kind === 'STORE_ACCOUNT') return NONE;
  if (!canHr(principal, 'hr.inspection.view') && !canHr(principal, 'hr.inspection.process'))
    return NONE;
  return { store: storeScope(principal) };
}
