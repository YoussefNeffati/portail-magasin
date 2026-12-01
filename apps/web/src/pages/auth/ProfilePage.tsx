import { ROLE_LABELS, SPACE_LABELS } from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';

export function ProfilePage() {
  const { session, refresh } = useAuth();
  const navigate = useNavigate();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [result, setResult] = useState<{
    tone: 'success' | 'error';
    text: string;
    error?: ApiClientError;
  }>();
  if (!session) return null;
  const { user } = session;

  async function changePassword(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api('/auth/password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      });
      setCurrent('');
      setNext('');
      setResult({
        tone: 'success',
        text: 'Mot de passe modifié. Vos autres sessions ont été fermées.',
      });
    } catch (caught) {
      setResult({
        tone: 'error',
        text: errorMessage(caught),
        ...(caught instanceof ApiClientError ? { error: caught } : {}),
      });
    }
  }

  async function logoutEverywhere() {
    await api('/auth/logout-all', { method: 'POST' });
    await refresh();
    void navigate('/connexion', { replace: true });
  }

  return (
    <section aria-labelledby="titre-profil" className="page">
      <h1 id="titre-profil">Mon compte</h1>
      <p>
        <Link to="/profil/notifications">Mes préférences de notification</Link>
      </p>
      <div className="grid-2">
        <div className="card">
          <h2>Identité</h2>
          <dl className="details">
            <dt>Identifiant</dt>
            <dd>{user.login}</dd>
            {user.kind === 'PERSON' && (
              <>
                <dt>Nom</dt>
                <dd>
                  {user.firstName} {user.lastName}
                </dd>
              </>
            )}
            <dt>Profil</dt>
            <dd>{ROLE_LABELS[user.role]}</dd>
            {session.spaces.length > 0 && (
              <>
                <dt>Espaces</dt>
                <dd>{session.spaces.map((space) => SPACE_LABELS[space]).join(', ')}</dd>
              </>
            )}
            <dt>Fin de session au plus tard</dt>
            <dd>{new Date(session.expiresAt).toLocaleString('fr-FR')}</dd>
          </dl>
        </div>

        {user.kind === 'PERSON' && (
          <div className="card">
            <h2>Double authentification</h2>
            {user.mfaEnabled ? (
              <p>Activée.</p>
            ) : (
              <>
                <p>{user.mfaRequired ? 'Obligatoire pour votre profil.' : 'Recommandée.'}</p>
                <Link
                  className="button-secondary button-link"
                  to="/securite/double-authentification"
                >
                  Activer
                </Link>
              </>
            )}
          </div>
        )}

        {user.kind === 'PERSON' && (
          <form className="card form" onSubmit={(event) => void changePassword(event)} noValidate>
            <h2>Changer de mot de passe</h2>
            {result && <Alert tone={result.tone}>{result.text}</Alert>}
            <Field
              label="Mot de passe actuel"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => {
                setCurrent(event.target.value);
              }}
              error={result?.error?.fieldMessage('currentPassword')}
            />
            <Field
              label="Nouveau mot de passe"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => {
                setNext(event.target.value);
              }}
              hint="12 caractères minimum."
              error={result?.error?.fieldMessage('newPassword')}
            />
            <button type="submit" className="button-primary">
              Enregistrer
            </button>
          </form>
        )}

        <div className="card">
          <h2>Sessions</h2>
          <p>Fermez toutes vos sessions ouvertes, sur tous les appareils.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => void logoutEverywhere()}
          >
            Se déconnecter partout
          </button>
        </div>
      </div>
    </section>
  );
}
