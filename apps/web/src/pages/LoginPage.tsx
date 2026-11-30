import { useState, type SubmitEvent } from 'react';

/**
 * Page de connexion factice (phase 0) : aucune vérification ni envoi d'identifiants.
 * L'authentification est faite uniquement côté serveur à partir de la phase 1 (docs/05).
 */
export function LoginPage() {
  const [submitted, setSubmitted] = useState(false);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
  }

  return (
    <section aria-labelledby="titre-connexion" className="page page-narrow">
      <h1 id="titre-connexion">Connexion</h1>
      <form className="card form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="identifiant">Identifiant</label>
          <input
            id="identifiant"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby="identifiant-aide"
          />
          <p id="identifiant-aide" className="hint">
            Adresse e-mail professionnelle, ou Gescode pour un compte magasin.
          </p>
        </div>
        <div className="field">
          <label htmlFor="secret">Mot de passe ou code d’accès</label>
          <input id="secret" name="password" type="password" autoComplete="current-password" />
        </div>
        <button type="submit" className="button-primary">
          Se connecter
        </button>
        <p role="status" className="notice" hidden={!submitted}>
          La connexion n’est pas encore disponible : elle arrive avec la prochaine version.
        </p>
      </form>
    </section>
  );
}
