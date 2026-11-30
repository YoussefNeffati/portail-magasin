import {
  PROVIDER_SERVICE_LABELS,
  PROVIDER_SERVICES,
  providerSchema,
  type ProviderDto,
  type ProviderService,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { useReferentials } from '../admin/referentials';
import { ReferentialsNav } from './ReferentialsNav';

interface Contact {
  name: string;
  role: string;
  email: string;
  phone: string;
  legalEntityId: string;
}
interface Dispatch {
  email: string;
  legalEntityId: string;
}

function EntitySelect({
  id,
  value,
  onChange,
  entities,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  entities: { id: string; name: string }[];
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    >
      <option value="">Partagé</option>
      {entities.map((entity) => (
        <option key={entity.id} value={entity.id}>
          {entity.name}
        </option>
      ))}
    </select>
  );
}

function ProviderForm({
  initial,
  onSaved,
}: {
  initial?: ProviderDto;
  onSaved: (provider: ProviderDto) => void;
}) {
  const { entities } = useReferentials();
  const [name, setName] = useState(initial?.name ?? '');
  const [service, setService] = useState<ProviderService>(initial?.service ?? 'TECHNICAL');
  const [specialties, setSpecialties] = useState(initial?.specialties.join('; ') ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [legalEntityId, setLegalEntityId] = useState(initial?.legalEntityId ?? '');
  const [contacts, setContacts] = useState<Contact[]>(
    initial?.contacts.map((contact) => ({
      name: contact.name,
      role: contact.role ?? '',
      email: contact.email ?? '',
      phone: contact.phone ?? '',
      legalEntityId: contact.legalEntityId ?? '',
    })) ?? [],
  );
  const [dispatch, setDispatch] = useState<Dispatch[]>(
    initial?.dispatchEmails.map((item) => ({
      email: item.email,
      legalEntityId: item.legalEntityId ?? '',
    })) ?? [],
  );
  const [error, setError] = useState<ApiClientError | string>();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const body = {
      name,
      service,
      specialties: specialties
        .split(';')
        .map((item) => item.trim())
        .filter(Boolean),
      phone,
      notes,
      legalEntityId: legalEntityId || null,
      contacts: contacts.map((contact) => ({
        ...contact,
        legalEntityId: contact.legalEntityId || null,
      })),
      dispatchEmails: dispatch.map((item) => ({
        email: item.email,
        legalEntityId: item.legalEntityId || null,
      })),
    };
    try {
      const saved = await api(initial ? `/providers/${initial.id}` : '/providers', {
        method: initial ? 'PUT' : 'POST',
        body,
        schema: providerSchema,
      });
      onSaved(saved);
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
    }
  }

  return (
    <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
      <div className="form-grid">
        <Field
          label="Nom"
          required
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <div className="field">
          <label htmlFor="pr-service">Service</label>
          <select
            id="pr-service"
            value={service}
            onChange={(event) => {
              setService(event.target.value as ProviderService);
            }}
          >
            {PROVIDER_SERVICES.map((value) => (
              <option key={value} value={value}>
                {PROVIDER_SERVICE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <Field
          label="Spécialités"
          value={specialties}
          onChange={(event) => {
            setSpecialties(event.target.value);
          }}
          hint="Séparées par des points-virgules."
        />
        <Field
          label="Téléphone"
          type="tel"
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
        <div className="field">
          <label htmlFor="pr-entite">Entité</label>
          <EntitySelect
            id="pr-entite"
            value={legalEntityId}
            onChange={setLegalEntityId}
            entities={entities}
          />
          <p className="hint">
            « Partagé » : visible des deux entités ; demande un accès aux deux.
          </p>
        </div>
      </div>
      <div className="field">
        <label htmlFor="pr-notes">Notes</label>
        <textarea
          id="pr-notes"
          rows={3}
          value={notes}
          onChange={(event) => {
            setNotes(event.target.value);
          }}
        />
      </div>

      <fieldset className="fieldset">
        <legend>Adresses d’envoi des bons d’intervention</legend>
        {dispatch.map((item, index) => (
          <div key={index} className="row-group">
            <Field
              label={`Adresse ${String(index + 1)}`}
              type="email"
              value={item.email}
              onChange={(event) => {
                setDispatch(
                  dispatch.map((entry, i) =>
                    i === index ? { ...entry, email: event.target.value } : entry,
                  ),
                );
              }}
            />
            <div className="field">
              <label htmlFor={`envoi-entite-${String(index)}`}>Entité</label>
              <EntitySelect
                id={`envoi-entite-${String(index)}`}
                value={item.legalEntityId}
                onChange={(value) => {
                  setDispatch(
                    dispatch.map((entry, i) =>
                      i === index ? { ...entry, legalEntityId: value } : entry,
                    ),
                  );
                }}
                entities={entities}
              />
            </div>
            <button
              type="button"
              className="button-ghost"
              onClick={() => {
                setDispatch(dispatch.filter((_, i) => i !== index));
              }}
            >
              Retirer
            </button>
          </div>
        ))}
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setDispatch([...dispatch, { email: '', legalEntityId: legalEntityId }]);
          }}
        >
          Ajouter une adresse
        </button>
      </fieldset>

      <fieldset className="fieldset">
        <legend>Contacts</legend>
        {contacts.map((contact, index) => {
          const update = (key: keyof Contact) => (event: React.ChangeEvent<HTMLInputElement>) => {
            setContacts(
              contacts.map((entry, i) =>
                i === index ? { ...entry, [key]: event.target.value } : entry,
              ),
            );
          };
          return (
            <div key={index} className="row-group">
              <Field label="Nom du contact" value={contact.name} onChange={update('name')} />
              <Field label="Fonction" value={contact.role} onChange={update('role')} />
              <Field label="E-mail" type="email" value={contact.email} onChange={update('email')} />
              <Field
                label="Téléphone"
                type="tel"
                value={contact.phone}
                onChange={update('phone')}
              />
              <div className="field">
                <label htmlFor={`contact-entite-${String(index)}`}>Entité</label>
                <EntitySelect
                  id={`contact-entite-${String(index)}`}
                  value={contact.legalEntityId}
                  onChange={(value) => {
                    setContacts(
                      contacts.map((entry, i) =>
                        i === index ? { ...entry, legalEntityId: value } : entry,
                      ),
                    );
                  }}
                  entities={entities}
                />
              </div>
              <button
                type="button"
                className="button-ghost"
                onClick={() => {
                  setContacts(contacts.filter((_, i) => i !== index));
                }}
              >
                Retirer
              </button>
            </div>
          );
        })}
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setContacts([
              ...contacts,
              { name: '', role: '', email: '', phone: '', legalEntityId: legalEntityId },
            ]);
          }}
        >
          Ajouter un contact
        </button>
      </fieldset>
      <button type="submit" className="button-primary">
        {initial ? 'Enregistrer' : 'Créer le prestataire'}
      </button>
    </form>
  );
}

export function ProviderCreatePage() {
  const navigate = useNavigate();
  return (
    <section aria-labelledby="titre-nouveau-prestataire" className="page">
      <ReferentialsNav />
      <h1 id="titre-nouveau-prestataire">Nouveau prestataire</h1>
      <ProviderForm
        onSaved={(saved) => {
          void navigate(`/referentiels/prestataires/${saved.id}`);
        }}
      />
    </section>
  );
}

export function ProviderDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const { entities } = useReferentials();
  const { data: provider, error, reload } = useApi(`/providers/${id}`, providerSchema);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string>();
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!provider)
    return (
      <p role="status" className="muted">
        Chargement…
      </p>
    );
  const entityName = (entityId: string | null) =>
    entityId ? (entities.find((entity) => entity.id === entityId)?.name ?? '—') : 'Partagé';

  return (
    <section aria-labelledby="titre-prestataire" className="page">
      <ReferentialsNav />
      <p>
        <Link to="/referentiels/prestataires">← Prestataires</Link>
      </p>
      <h1 id="titre-prestataire">{provider.name}</h1>
      {message && <Alert tone="error">{message}</Alert>}
      {editing ? (
        <ProviderForm
          initial={provider}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      ) : (
        <div className="grid-2">
          <div className="card">
            <h2>Fiche</h2>
            <dl className="details">
              <dt>Service</dt>
              <dd>{PROVIDER_SERVICE_LABELS[provider.service]}</dd>
              <dt>Spécialités</dt>
              <dd>{provider.specialties.join(', ') || '—'}</dd>
              <dt>Téléphone</dt>
              <dd>{provider.phone ?? '—'}</dd>
              <dt>Entité</dt>
              <dd>{entityName(provider.legalEntityId)}</dd>
              <dt>État</dt>
              <dd>{provider.isActive ? 'Actif' : 'Inactif'}</dd>
              <dt>Adresses d’envoi</dt>
              <dd>
                {provider.dispatchEmails
                  .map((item) => `${item.email} (${entityName(item.legalEntityId)})`)
                  .join(', ') || '—'}
              </dd>
              <dt>Notes</dt>
              <dd className="preline">{provider.notes ?? '—'}</dd>
            </dl>
          </div>
          <div className="card">
            <h2>Contacts</h2>
            {provider.contacts.length === 0 && <p className="muted">Aucun contact.</p>}
            <ul className="list">
              {provider.contacts.map((contact) => (
                <li key={contact.id}>
                  <strong>{contact.name}</strong>
                  <span className="list-meta">
                    {' '}
                    {[contact.role, contact.email, contact.phone].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {hasPermission('presta.edit') && (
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
                className={provider.isActive ? 'button-danger' : 'button-secondary'}
                onClick={() => {
                  setMessage(undefined);
                  api(
                    `/providers/${provider.id}/${provider.isActive ? 'deactivate' : 'reactivate'}`,
                    { method: 'POST' },
                  )
                    .then(reload)
                    .catch((caught: unknown) => {
                      setMessage(errorMessage(caught));
                    });
                }}
              >
                {provider.isActive ? 'Désactiver' : 'Réactiver'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
