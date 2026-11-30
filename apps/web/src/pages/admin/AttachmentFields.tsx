import {
  PERSON_ROLE_LABELS,
  PERSON_ROLES,
  ROLE_LABELS,
  SPACE_LABELS,
  SPACES,
  type Role,
  type Space,
} from '@portail/shared';
import { SINGLE_ENTITY_ROLES, SPACE_LIMITED, useReferentials } from './referentials';

export interface Attachments {
  role: Role;
  legalEntityIds: string[];
  /** Fiche MR / DR de l'organigramme : le périmètre du compte en est calculé. */
  personId: string | null;
  spaces: Space[] | undefined;
}

function toggle<T>(list: readonly T[], value: T, checked: boolean): T[] {
  return checked ? [...new Set([...list, value])] : list.filter((item) => item !== value);
}

/**
 * Profil, entités, magasins (MR / DR) et espaces (siège). Les choix proposés sont ceux que le
 * serveur accepterait ; c'est lui qui valide (entité unique, magasins de la même entité…).
 */
export function AttachmentFields({
  value,
  onChange,
  allowProtectedRoles,
  allowSpaces,
}: {
  value: Attachments;
  onChange: (value: Attachments) => void;
  allowProtectedRoles: boolean;
  allowSpaces: boolean;
}) {
  const { entities, managers } = useReferentials();
  const roles = PERSON_ROLES.filter(
    (role) => allowProtectedRoles || (role !== 'ADMIN' && role !== 'DIRECTION'),
  );
  const single = SINGLE_ENTITY_ROLES.includes(value.role);
  const fiches = managers.filter(
    (person) =>
      person.legalEntityId !== null &&
      value.legalEntityIds.includes(person.legalEntityId) &&
      (!person.hasAccount || person.id === value.personId),
  );

  return (
    <>
      <div className="field">
        <label htmlFor="champ-profil">Profil</label>
        <select
          id="champ-profil"
          value={value.role}
          onChange={(event) => {
            const role = event.target.value as Role;
            onChange({
              ...value,
              role,
              personId: role === 'MRDR' ? value.personId : null,
              legalEntityIds: SINGLE_ENTITY_ROLES.includes(role)
                ? value.legalEntityIds.slice(0, 1)
                : value.legalEntityIds,
              spaces: undefined,
            });
          }}
        >
          {roles.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABELS[role]}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="fieldset">
        <legend>Entités accessibles</legend>
        {single && <p className="hint">Ce profil est rattaché à une seule entité.</p>}
        {entities.map((entity) => (
          <label key={entity.id} className="checkbox">
            <input
              type={single ? 'radio' : 'checkbox'}
              name="entites"
              checked={value.legalEntityIds.includes(entity.id)}
              onChange={(event) => {
                const legalEntityIds = single
                  ? [entity.id]
                  : toggle(value.legalEntityIds, entity.id, event.target.checked);
                onChange({
                  ...value,
                  legalEntityIds,
                  personId: managers.some(
                    (person) =>
                      person.id === value.personId &&
                      person.legalEntityId !== null &&
                      legalEntityIds.includes(person.legalEntityId),
                  )
                    ? value.personId
                    : null,
                });
              }}
            />
            {entity.name}
          </label>
        ))}
      </fieldset>

      {value.role === 'MRDR' && (
        <div className="field">
          <label htmlFor="champ-fiche">Fiche MR / DR de l’organigramme</label>
          <select
            id="champ-fiche"
            value={value.personId ?? ''}
            onChange={(event) => {
              onChange({ ...value, personId: event.target.value || null });
            }}
          >
            <option value="">Choisir une fiche</option>
            {fiches.map((person) => (
              <option key={person.id} value={person.id}>
                {person.firstName} {person.lastName} – {PERSON_ROLE_LABELS[person.role]}
              </option>
            ))}
          </select>
          <p className="hint">
            Le périmètre suit l’organigramme : magasins du MR, ou magasins des MR du DR. Choisissez
            d’abord l’entité.
          </p>
        </div>
      )}

      {allowSpaces && SPACE_LIMITED.includes(value.role) && (
        <fieldset className="fieldset">
          <legend>Espaces visibles</legend>
          <p className="hint">Laissez vide pour appliquer les espaces par défaut du profil.</p>
          {SPACES.map((space) => (
            <label key={space} className="checkbox">
              <input
                type="checkbox"
                checked={value.spaces?.includes(space) ?? false}
                onChange={(event) => {
                  const spaces = toggle(value.spaces ?? [], space, event.target.checked);
                  onChange({ ...value, spaces: spaces.length > 0 ? spaces : undefined });
                }}
              />
              {SPACE_LABELS[space]}
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}
