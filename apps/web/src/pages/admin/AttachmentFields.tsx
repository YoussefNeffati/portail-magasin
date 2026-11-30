import {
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
  storeIds: string[];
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
  const { entities, stores } = useReferentials();
  const roles = PERSON_ROLES.filter(
    (role) => allowProtectedRoles || (role !== 'ADMIN' && role !== 'DIRECTION'),
  );
  const single = SINGLE_ENTITY_ROLES.includes(value.role);
  const storesOfEntities = stores.filter((store) =>
    value.legalEntityIds.includes(store.legalEntityId),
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
              storeIds: role === 'MRDR' ? value.storeIds : [],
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
                  storeIds: value.storeIds.filter((id) =>
                    stores.some(
                      (store) => store.id === id && legalEntityIds.includes(store.legalEntityId),
                    ),
                  ),
                });
              }}
            />
            {entity.name}
          </label>
        ))}
      </fieldset>

      {value.role === 'MRDR' && (
        <fieldset className="fieldset">
          <legend>Magasins suivis</legend>
          {storesOfEntities.length === 0 && <p className="hint">Choisissez d’abord une entité.</p>}
          <div className="checkbox-grid">
            {storesOfEntities.map((store) => (
              <label key={store.id} className="checkbox">
                <input
                  type="checkbox"
                  checked={value.storeIds.includes(store.id)}
                  onChange={(event) => {
                    onChange({
                      ...value,
                      storeIds: toggle(value.storeIds, store.id, event.target.checked),
                    });
                  }}
                />
                {store.gescode} – {store.name}
              </label>
            ))}
          </div>
        </fieldset>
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
