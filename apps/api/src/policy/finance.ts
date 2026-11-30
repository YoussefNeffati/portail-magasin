import type { Permission } from '@portail/shared';
import type { Prisma } from '../generated/prisma/client.js';
import { can, storeScope, type Principal } from './policy.js';

/**
 * Flux financier (docs/03, docs/04) : chaque droit s'exerce dans le périmètre magasin + entité et,
 * pour un profil du siège limité à ses espaces, dans l'espace « Flux financier ».
 */
export function canFinance(
  principal: Principal,
  permission: Permission,
  store?: { id: string; legalEntityId: string },
): boolean {
  return can(principal, permission, {
    space: 'FINANCE',
    ...(store ? { storeId: store.id, legalEntityId: store.legalEntityId } : {}),
  });
}

/** Le magasin ne voit que son fonds de référence et le résultat de ses audits (lecture). */
export function isStoreView(principal: Principal): boolean {
  return principal.kind === 'STORE_ACCOUNT';
}

/** Filtre des écarts visibles (suivi MR/DR/siège : un magasin n'a pas de suivi, docs/04). */
export function discrepancyScope(principal: Principal): Prisma.CashDiscrepancyWhereInput {
  if (!canFinance(principal, 'finance.discrepancy.view') || isStoreView(principal))
    return { id: { in: [] } };
  return { store: storeScope(principal) };
}

export function safeFundScope(principal: Principal): Prisma.SafeFundReferenceWhereInput {
  if (!canFinance(principal, 'finance.safefund.view')) return { id: { in: [] } };
  return { store: storeScope(principal) };
}

/** Audits visibles : un magasin ne voit que les audits validés de son magasin. */
export function financeAuditScope(principal: Principal): Prisma.FinanceAuditWhereInput {
  if (!canFinance(principal, 'finance.audit.view')) return { id: { in: [] } };
  return {
    store: storeScope(principal),
    ...(isStoreView(principal) ? { status: 'VALIDATED' as const } : {}),
  };
}
