import type { Declarant } from '@portail/shared';
import { Field } from './Field';

/**
 * Nom du déclarant, obligatoire pour toute déclaration depuis un compte magasin partagé
 * (docs/05). Les modules l'intègrent à leurs formulaires ; le serveur le vérifie de son côté.
 */
export function DeclarantFields({
  value,
  onChange,
  errors = {},
}: {
  value: Declarant;
  onChange: (value: Declarant) => void;
  errors?: Partial<Record<keyof Declarant, string | undefined>>;
}) {
  const update = (key: keyof Declarant) => (event: React.ChangeEvent<HTMLInputElement>) => {
    onChange({ ...value, [key]: event.target.value });
  };
  return (
    <fieldset className="fieldset">
      <legend>Qui fait cette déclaration ?</legend>
      <p className="hint">
        Saisi depuis le compte du magasin : ces informations sont conservées dans l’historique.
      </p>
      <Field
        label="Prénom"
        autoComplete="given-name"
        required
        value={value.firstName}
        onChange={update('firstName')}
        error={errors.firstName}
      />
      <Field
        label="Nom"
        autoComplete="family-name"
        required
        value={value.lastName}
        onChange={update('lastName')}
        error={errors.lastName}
      />
      <Field
        label="Fonction"
        autoComplete="organization-title"
        required
        value={value.jobTitle}
        onChange={update('jobTitle')}
        error={errors.jobTitle}
        hint="Par exemple : directeur, adjoint, chef de rayon."
      />
    </fieldset>
  );
}
