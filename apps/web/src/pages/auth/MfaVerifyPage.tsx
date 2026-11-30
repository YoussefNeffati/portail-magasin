import { useState, type SubmitEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { pathForStage, useAuth } from '../../auth/auth-context';
import { LoadingScreen } from '../../auth/guards';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';

/** Deuxième étape de connexion : code de l'application d'authentification ou code de secours. */
export function MfaVerifyPage() {
  const { status, session, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  if (status === 'loading') return <LoadingScreen />;
  if (!session) return <Navigate to="/connexion" replace />;
  if (session.stage !== 'MFA_REQUIRED')
    return <Navigate to={pathForStage(session.stage)} replace />;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    try {
      await api('/auth/mfa/verify', { method: 'POST', body: { code } });
      await refresh();
      void navigate('/', { replace: true });
    } catch (caught) {
      setError(errorMessage(caught));
      setCode('');
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="titre-code" className="page page-narrow">
      <h1 id="titre-code">Code de vérification</h1>
      <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="Code à 6 chiffres"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          required
          value={code}
          onChange={(event) => {
            setCode(event.target.value);
          }}
          hint="Ouvrez votre application d’authentification. Sans téléphone, saisissez un code de secours."
        />
        <button type="submit" className="button-primary" disabled={pending}>
          Valider
        </button>
        <button type="button" className="button-secondary" onClick={() => void logout()}>
          Annuler
        </button>
      </form>
    </section>
  );
}
