import { useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';

/**
 * Mot de passe oublié, pour tous les comptes : adresse e-mail (personne) ou Gescode (magasin, le
 * lien part à l'adresse du magasin). Même réponse que le compte existe ou non.
 */
export function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState('');
  const [message, setMessage] = useState<string>();
  const [error, setError] = useState<string>();

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    try {
      const result = await api<{ message: string }>('/auth/password-reset/request', {
        method: 'POST',
        body: { identifier },
      });
      setMessage(result.message);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  return (
    <section aria-labelledby="titre-oubli" className="page page-narrow">
      <h1 id="titre-oubli">Mot de passe oublié</h1>
      <div className="card form">
        {message ? (
          <Alert tone="success">{message}</Alert>
        ) : (
          <form className="form" onSubmit={(event) => void handleSubmit(event)} noValidate>
            {error && <Alert tone="error">{error}</Alert>}
            <Field
              label="Adresse e-mail ou Gescode"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={identifier}
              onChange={(event) => {
                setIdentifier(event.target.value);
              }}
              hint="Compte magasin : saisissez le Gescode, le lien est envoyé à l’adresse e-mail du magasin."
            />
            <button type="submit" className="button-primary">
              Recevoir un lien
            </button>
          </form>
        )}
        <p className="form-links">
          <Link to="/connexion">Retour à la connexion</Link>
        </p>
      </div>
    </section>
  );
}
