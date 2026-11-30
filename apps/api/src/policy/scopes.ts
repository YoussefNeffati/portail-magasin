import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { Principal } from './policy.js';

/**
 * Filtres de visibilité des référentiels propres à une entité ou partagés (hypothèse B6) : un
 * élément sans entité est visible de tous ; sinon seulement des utilisateurs de son entité.
 */
export function sharedOrEntityScope(principal: Principal): {
  OR: [{ legalEntityId: null }, { legalEntityId: { in: string[] } }];
} {
  return {
    OR: [{ legalEntityId: null }, { legalEntityId: { in: [...principal.legalEntityIds] } }],
  };
}

/**
 * Personnes de l'organigramme visibles (hypothèse « À trancher » de la phase 2) : un compte
 * personnel voit les personnes de ses entités et celles du siège sans entité ; un compte magasin
 * ne voit que son MR, le DR de ce MR et son ou sa chargé(e) RH.
 */
export async function personScope(
  prisma: PrismaClient,
  principal: Principal,
): Promise<Prisma.PersonWhereInput> {
  if (principal.kind !== 'STORE_ACCOUNT') return sharedOrEntityScope(principal);
  const storeIds = principal.storeIds === 'ALL' ? [] : [...principal.storeIds];
  const stores = await prisma.store.findMany({
    where: { id: { in: storeIds } },
    select: {
      regionalManagerId: true,
      hrOfficerId: true,
      regionalManager: { select: { managerId: true } },
    },
  });
  const ids = stores.flatMap((store) =>
    [store.regionalManagerId, store.hrOfficerId, store.regionalManager?.managerId].filter(
      (id): id is string => typeof id === 'string',
    ),
  );
  return { id: { in: ids } };
}
