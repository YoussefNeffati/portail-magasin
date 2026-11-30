import {
  BANNER_LABELS,
  PERSON_ROLE_LABELS,
  personSchema,
  storeDetailSchema,
} from '@portail/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { MultiStoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { useReferentials } from '../admin/referentials';
import { PersonForm } from './PersonForm';
import { ReferentialsNav } from './ReferentialsNav';

const storesSchema = z.object({ items: z.array(storeDetailSchema) });

export function PersonDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const { entities } = useReferentials();
  const { data: person, error, reload } = useApi(`/people/${id}`, personSchema);
  const managed = useApi(
    person?.role === 'REGIONAL_MANAGER' ? `/stores?regionalManagerId=${id}&status=all` : null,
    storesSchema,
  );
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string }>();
  const canEdit = hasPermission('org.edit');
  const managedItems = managed.data?.items;

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!person)
    return (
      <p role="status" className="muted">
        Chargement…
      </p>
    );

  async function run(action: () => Promise<unknown>, success: string) {
    setMessage(undefined);
    try {
      await action();
      setMessage({ tone: 'success', text: success });
      reload();
      managed.reload();
    } catch (caught) {
      setMessage({ tone: 'error', text: errorMessage(caught) });
    }
  }

  return (
    <section aria-labelledby="titre-fiche" className="page">
      <ReferentialsNav />
      <p>
        <Link to="/referentiels/organigramme">← Organigramme</Link>
      </p>
      <h1 id="titre-fiche">
        {person.firstName} {person.lastName}
      </h1>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {editing ? (
        <PersonForm
          initial={person}
          submitLabel="Enregistrer"
          onSubmit={async (input) => {
            await api(`/people/${person.id}`, { method: 'PATCH', body: input });
            setEditing(false);
            setMessage({ tone: 'success', text: 'Fiche enregistrée.' });
            reload();
          }}
        />
      ) : (
        <div className="grid-2">
          <div className="card">
            <h2>Fiche</h2>
            <dl className="details">
              <dt>Rôle</dt>
              <dd>
                {PERSON_ROLE_LABELS[person.role]}
                {person.isActive ? '' : ' (retirée)'}
              </dd>
              <dt>Fonction</dt>
              <dd>{person.jobTitle ?? '—'}</dd>
              <dt>E-mail</dt>
              <dd>{person.email ? <a href={`mailto:${person.email}`}>{person.email}</a> : '—'}</dd>
              <dt>Téléphone</dt>
              <dd>
                {person.phone ? (
                  <a href={`tel:${person.phone.replace(/\s/g, '')}`}>{person.phone}</a>
                ) : (
                  '—'
                )}
              </dd>
              <dt>Enseigne</dt>
              <dd>{person.banner ? BANNER_LABELS[person.banner] : '—'}</dd>
              <dt>Entité</dt>
              <dd>
                {entities.find((entity) => entity.id === person.legalEntityId)?.name ??
                  'Siège commun'}
              </dd>
              {person.role === 'REGIONAL_MANAGER' && (
                <>
                  <dt>DR</dt>
                  <dd>
                    {person.manager ? (
                      <Link to={`/referentiels/organigramme/${person.manager.id}`}>
                        {person.manager.firstName} {person.manager.lastName}
                      </Link>
                    ) : (
                      'Sans DR'
                    )}
                  </dd>
                </>
              )}
              <dt>Compte sur le portail</dt>
              <dd>{person.hasAccount ? 'Oui' : 'Non'}</dd>
            </dl>
          </div>
          {canEdit && (
            <div className="card stack">
              <h2>Actions</h2>
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  setEditing(true);
                }}
              >
                Modifier
              </button>
              <button
                type="button"
                className={person.isActive ? 'button-danger' : 'button-secondary'}
                onClick={() =>
                  void run(
                    () =>
                      api(`/people/${person.id}/${person.isActive ? 'deactivate' : 'reactivate'}`, {
                        method: 'POST',
                      }),
                    person.isActive ? 'Fiche retirée de l’organigramme.' : 'Fiche réactivée.',
                  )
                }
              >
                {person.isActive ? 'Retirer de l’organigramme' : 'Réactiver'}
              </button>
            </div>
          )}
        </div>
      )}

      {person.role === 'REGIONAL_MANAGER' && (
        <div className="card form">
          <h2>Magasins suivis</h2>
          {canEdit && person.isActive ? (
            managedItems && (
              <ManagedStoresEditor
                key={managedItems.map((store) => store.id).join()}
                initial={managedItems}
                onSave={(storeIds) =>
                  run(
                    () => api(`/people/${person.id}/stores`, { method: 'PUT', body: { storeIds } }),
                    'Magasins suivis enregistrés.',
                  )
                }
              />
            )
          ) : (
            <ul className="chips">
              {(managedItems ?? []).map((store) => (
                <li key={store.id} className="chip">
                  {storeLabel(store)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Édition des magasins suivis : la sélection repart des magasins actuels à chaque rechargement. */
function ManagedStoresEditor({
  initial,
  onSave,
}: {
  initial: StoreOption[];
  onSave: (storeIds: string[]) => Promise<void>;
}) {
  const [selection, setSelection] = useState<StoreOption[]>(initial);
  return (
    <>
      <MultiStoreSelector label="Ajouter un magasin" value={selection} onChange={setSelection} />
      <p className="hint">
        Uniquement des magasins de l’entité du MR ; le serveur refuse les autres.
      </p>
      <button
        type="button"
        className="button-primary"
        onClick={() => void onSave(selection.map((store) => store.id))}
      >
        Enregistrer les magasins
      </button>
    </>
  );
}

export function PersonCreatePage() {
  const navigate = useNavigate();
  return (
    <section aria-labelledby="titre-nouvelle-fiche" className="page">
      <ReferentialsNav />
      <h1 id="titre-nouvelle-fiche">Nouvelle fiche</h1>
      <PersonForm
        submitLabel="Créer la fiche"
        onSubmit={async (input) => {
          const created = await api('/people', {
            method: 'POST',
            body: input,
            schema: personSchema,
          });
          void navigate(`/referentiels/organigramme/${created.id}`);
        }}
      />
    </section>
  );
}
