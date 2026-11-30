import { useState, type SubmitEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { errorMessage } from '../../api/client';
import { pathForStage, useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';

/** Connexion : e-mail + mot de passe (personnes) ou Gescode + code d'accès (comptes magasin). */
export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const isStore = identifier.trim() !== '' && !identifier.includes('@');
  const from = (location.state as { from?: string } | null)?.from;

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    try {
      const stage = await login(identifier, secret);
      setSecret('');
      void navigate(stage === 'ACTIVE' ? (from ?? '/') : pathForStage(stage), { replace: true });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="titre-connexion" className="page page-narrow">
      <h1 id="titre-connexion">Connexion</h1>
      <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field
          label="Identifiant"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={identifier}
          onChange={(event) => {
            setIdentifier(event.target.value);
          }}
          hint="Adresse e-mail professionnelle, ou Gescode pour un compte magasin."
        />
        <Field
          label={isStore ? 'Code d’accès du magasin' : 'Mot de passe'}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={secret}
          onChange={(event) => {
            setSecret(event.target.value);
          }}
        />
        <button type="submit" className="button-primary" disabled={pending}>
          {pending ? 'Connexion…' : 'Se connecter'}
        </button>
        <p className="form-links">
          <Link to="/mot-de-passe-oublie">Mot de passe oublié ?</Link>
        </p>
        <p className="hint">
          Compte magasin : en cas de perte du code, contactez l’administrateur ou la DRH.
        </p>
      </form>
    </section>
  );
}
