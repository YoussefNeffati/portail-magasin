import { useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';

/** Lit le jeton dans le fragment (#jeton=…), puis l'efface de la barre d'adresse. */
function readTokenFromHash(): string {
  const token = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('jeton') ?? '';
  if (token) window.history.replaceState(null, '', window.location.pathname);
  return token;
}

const PASSWORD_HINT =
  '12 caractères minimum. Une phrase de plusieurs mots est simple à retenir et solide.';

/** Activation d'un compte ou réinitialisation du mot de passe, par lien à usage unique. */
export function SetPasswordPage({ mode }: { mode: 'activation' | 'reset' }) {
  const [token] = useState(readTokenFromHash);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<ApiClientError | string>();
  const [done, setDone] = useState(false);
  const title = mode === 'activation' ? 'Activer votre compte' : 'Choisir un nouveau mot de passe';

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    if (password !== confirmation) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    try {
      await api(mode === 'activation' ? '/auth/activate' : '/auth/password-reset/confirm', {
        method: 'POST',
        body: { token, password },
      });
      setDone(true);
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
    }
  }

  const message = typeof error === 'string' ? error : error?.message;
  return (
    <section aria-labelledby="titre-mdp" className="page page-narrow">
      <h1 id="titre-mdp">{title}</h1>
      <div className="card form">
        {done ? (
          <>
            <Alert tone="success">
              {mode === 'activation'
                ? 'Votre compte est activé.'
                : 'Votre mot de passe est modifié. Vos autres sessions ont été fermées.'}
            </Alert>
            <Link to="/connexion" className="button-primary button-link">
              Se connecter
            </Link>
          </>
        ) : !token ? (
          <Alert tone="error">
            Ce lien est incomplet. Ouvrez le lien reçu par e-mail, ou{' '}
            <Link to="/mot-de-passe-oublie">demandez-en un nouveau</Link>.
          </Alert>
        ) : (
          <form className="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
            {message && <Alert tone="error">{message}</Alert>}
            <Field
              label="Nouveau mot de passe"
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              hint={PASSWORD_HINT}
              error={error instanceof ApiClientError ? error.fieldMessage('password') : undefined}
            />
            <Field
              label="Confirmer le mot de passe"
              type="password"
              autoComplete="new-password"
              required
              value={confirmation}
              onChange={(event) => {
                setConfirmation(event.target.value);
              }}
            />
            <button type="submit" className="button-primary">
              Enregistrer
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
