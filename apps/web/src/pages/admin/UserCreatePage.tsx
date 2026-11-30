import { createUserResponseSchema, type CreateUserRequest } from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { OneTimeSecret } from '../../components/OneTimeSecret';
import { AttachmentFields, type Attachments } from './AttachmentFields';
import { useReferentials } from './referentials';

export function UserCreatePage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const fullManager = hasPermission('users.manage');
  const { stores } = useReferentials();
  const [kind, setKind] = useState<'PERSON' | 'STORE_ACCOUNT'>('PERSON');
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [attachments, setAttachments] = useState<Attachments>({
    role: 'HQ_TECH',
    legalEntityIds: [],
    personId: null,
    spaces: undefined,
  });
  const [storeId, setStoreId] = useState('');
  const [error, setError] = useState<ApiClientError | string>();
  const [created, setCreated] = useState<{ id: string; accessCode: string }>();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const body: CreateUserRequest =
      kind === 'PERSON'
        ? {
            kind,
            email,
            firstName,
            lastName,
            role: attachments.role === 'STORE' ? 'HQ_TECH' : attachments.role,
            legalEntityIds: attachments.legalEntityIds,
            ...(attachments.personId ? { personId: attachments.personId } : {}),
            ...(attachments.spaces ? { spaces: attachments.spaces } : {}),
          }
        : { kind, storeId };
    try {
      const result = await api('/admin/users', {
        method: 'POST',
        body,
        schema: createUserResponseSchema,
      });
      if (result.accessCode) {
        setCreated({ id: result.user.id, accessCode: result.accessCode });
      } else {
        void navigate(`/admin/utilisateurs/${result.user.id}`, { state: { created: true } });
      }
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
    }
  }

  if (created) {
    return (
      <section aria-labelledby="titre-creation" className="page page-narrow">
        <h1 id="titre-creation">Compte magasin créé</h1>
        <div className="card form">
          <OneTimeSecret label="Code d’accès du magasin :" values={[created.accessCode]} />
          <p className="hint">
            Transmettez-le par le canal convenu, jamais par un fichier envoyé par e-mail.
          </p>
          <Link className="button-primary button-link" to={`/admin/utilisateurs/${created.id}`}>
            Voir le compte
          </Link>
        </div>
      </section>
    );
  }

  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;
  return (
    <section aria-labelledby="titre-creation" className="page page-narrow">
      <h1 id="titre-creation">Nouveau compte</h1>
      <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
        <fieldset className="fieldset">
          <legend>Type de compte</legend>
          <label className="checkbox">
            <input
              type="radio"
              name="type"
              checked={kind === 'PERSON'}
              onChange={() => {
                setKind('PERSON');
              }}
            />
            Personne (siège, MR / DR, direction, administrateur)
          </label>
          <label className="checkbox">
            <input
              type="radio"
              name="type"
              checked={kind === 'STORE_ACCOUNT'}
              onChange={() => {
                setKind('STORE_ACCOUNT');
              }}
            />
            Compte partagé d’un magasin
          </label>
        </fieldset>

        {kind === 'PERSON' ? (
          <>
            <Field
              label="Adresse e-mail professionnelle"
              type="email"
              autoComplete="off"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
              error={fieldError('email')}
              hint="Un lien d’activation à usage unique y sera envoyé."
            />
            <Field
              label="Prénom"
              required
              value={firstName}
              onChange={(event) => {
                setFirstName(event.target.value);
              }}
              error={fieldError('firstName')}
            />
            <Field
              label="Nom"
              required
              value={lastName}
              onChange={(event) => {
                setLastName(event.target.value);
              }}
              error={fieldError('lastName')}
            />
            <AttachmentFields
              value={attachments}
              onChange={setAttachments}
              allowProtectedRoles={fullManager}
              allowSpaces={fullManager}
            />
          </>
        ) : (
          <div className="field">
            <label htmlFor="champ-magasin">Magasin</label>
            <select
              id="champ-magasin"
              required
              value={storeId}
              onChange={(event) => {
                setStoreId(event.target.value);
              }}
            >
              <option value="">Choisir un magasin</option>
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.gescode} – {store.name}
                </option>
              ))}
            </select>
            <p className="hint">
              Le code d’accès est généré par le serveur et affiché une seule fois.
            </p>
          </div>
        )}
        <button type="submit" className="button-primary">
          Créer le compte
        </button>
      </form>
    </section>
  );
}
