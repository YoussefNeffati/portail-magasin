import {
  CONTACT_CATEGORIES,
  CONTACT_CATEGORY_LABELS,
  contactSchema,
  type ContactDto,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { useAction } from '../interventions/useAction';

const listSchema = z.object({ items: z.array(contactSchema) });
type Category = ContactDto['category'];

/** Contacts utiles, selon l'enseigne du magasin (le serveur filtre) ; version imprimable. */
export function ContactsPage() {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission('contacts.edit');
  const { data, error, reload } = useApi('/contacts', listSchema);
  const { run, busy, message } = useAction(reload);
  return (
    <section aria-labelledby="titre-contacts" className="page printable">
      <div className="page-header">
        <h1 id="titre-contacts">Contacts utiles</h1>
        <button
          type="button"
          className="button-secondary no-print"
          onClick={() => {
            window.print();
          }}
        >
          Imprimer
        </button>
      </div>
      {(error ?? message) && <Alert tone="error">{error ?? message}</Alert>}
      {CONTACT_CATEGORIES.map((category) => {
        const items = data?.items.filter((item) => item.category === category) ?? [];
        if (items.length === 0) return null;
        return (
          <section key={category} aria-labelledby={`contacts-${category}`} className="card">
            <h2 id={`contacts-${category}`}>{CONTACT_CATEGORY_LABELS[category]}</h2>
            <ul className="list">
              {items.map((item) => (
                <li key={item.id} className="list-item row">
                  <span>
                    <strong>{item.name}</strong>
                    {item.role && <span className="muted"> – {item.role}</span>}
                    <span className="block">
                      {item.phone && (
                        <a href={`tel:${item.phone.replace(/\s/g, '')}`}>{item.phone}</a>
                      )}
                      {item.phone && item.email && ' · '}
                      {item.email && <a href={`mailto:${item.email}`}>{item.email}</a>}
                    </span>
                  </span>
                  {canEdit && (
                    <button
                      type="button"
                      className="button-ghost no-print"
                      aria-label={`Supprimer ${item.name}`}
                      disabled={busy}
                      onClick={() => {
                        void run(() => api(`/contacts/${item.id}`, { method: 'DELETE' }));
                      }}
                    >
                      Supprimer
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {data?.items.length === 0 && <p className="muted">Aucun contact renseigné.</p>}
      {canEdit && <NewContact onDone={reload} />}
    </section>
  );
}

function NewContact({ onDone }: { onDone: () => void }) {
  const [category, setCategory] = useState<Category>('SUPPORT');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [banner, setBanner] = useState('');
  const { run, busy, message, fieldError } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(
      () =>
        api('/contacts', {
          method: 'PUT',
          body: {
            category,
            name,
            role,
            phone,
            email: email || null,
            banner: banner || null,
          },
        }),
      () => {
        setName('');
        setRole('');
        setPhone('');
        setEmail('');
      },
    );
  };
  return (
    <details className="card action-block no-print">
      <summary>Ajouter un contact</summary>
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="contact-categorie">Catégorie</label>
          <select
            id="contact-categorie"
            value={category}
            onChange={(event) => {
              setCategory(event.target.value as Category);
            }}
          >
            {CONTACT_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {CONTACT_CATEGORY_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <Field
          label="Nom ou service"
          value={name}
          error={fieldError('name')}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <Field
          label="Rôle (facultatif)"
          value={role}
          onChange={(event) => {
            setRole(event.target.value);
          }}
        />
        <Field
          label="Téléphone (facultatif)"
          type="tel"
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
        />
        <Field
          label="Courriel (facultatif)"
          type="email"
          value={email}
          error={fieldError('email')}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        <div className="field">
          <label htmlFor="contact-enseigne">Enseigne</label>
          <select
            id="contact-enseigne"
            value={banner}
            onChange={(event) => {
              setBanner(event.target.value);
            }}
          >
            <option value="">Toutes</option>
            <option value="FRANPRIX">Franprix</option>
            <option value="MONOP">Monop’</option>
          </select>
        </div>
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            Ajouter
          </button>
        </div>
      </form>
    </details>
  );
}
