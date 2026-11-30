import { declarantSchema, type Declarant } from '@portail/shared';
import type { Principal } from './policy/policy.js';
import { AppError } from './errors.js';

/** Colonnes de déclarant communes aux dossiers déposés par un magasin (docs/02, transverses). */
export interface DeclarantColumns {
  declarantName: string;
  declarantRole: string;
  viaSharedAccount: boolean;
}

/**
 * À appeler par toute écriture métier (demande, déclaration, visite…) : depuis un compte magasin
 * partagé, prénom, nom et fonction du déclarant sont obligatoires et vérifiés ici, côté serveur
 * (CLAUDE.md). Pour un compte personnel, le déclarant est la personne connectée.
 */
export function declarantColumns(
  principal: Principal,
  person: { firstName: string | null; lastName: string | null },
  input: unknown,
): DeclarantColumns {
  if (principal.kind === 'STORE_ACCOUNT') {
    const parsed = declarantSchema.safeParse(input);
    if (!parsed.success) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Indiquez le prénom, le nom et la fonction de la personne qui fait la déclaration.',
        parsed.error.issues.map((issue) => ({
          path: ['declarant', ...issue.path.map(String)].join('.'),
          message: issue.message,
        })),
      );
    }
    const declarant: Declarant = parsed.data;
    return {
      declarantName: `${declarant.firstName} ${declarant.lastName}`,
      declarantRole: declarant.jobTitle,
      viaSharedAccount: true,
    };
  }
  const fullName = [person.firstName, person.lastName].filter(Boolean).join(' ');
  return {
    declarantName: fullName || principal.login,
    declarantRole: principal.role,
    viaSharedAccount: false,
  };
}
