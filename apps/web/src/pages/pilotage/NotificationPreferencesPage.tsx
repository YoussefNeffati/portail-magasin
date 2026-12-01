import { notificationPreferencesSchema, type NotificationPreferences } from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { useAction } from '../interventions/useAction';

/**
 * Préférences de notification : mail à chaque notification, récapitulatif quotidien. Sans
 * choix personnel, les valeurs par défaut fixées par l'administrateur s'appliquent.
 */
export function NotificationPreferencesPage({ admin = false }: { admin?: boolean }) {
  const path = admin ? '/admin/settings/notifications' : '/me/notification-preferences';
  const { data, error } = useApi(path, notificationPreferencesSchema);
  return (
    <section aria-labelledby="titre-preferences" className="page">
      <h1 id="titre-preferences">
        {admin ? 'Notifications : réglages par défaut' : 'Mes notifications'}
      </h1>
      <p className="muted">
        {admin
          ? 'Ces réglages s’appliquent aux utilisateurs qui n’ont pas fait leur propre choix.'
          : 'La cloche du portail affiche toujours vos notifications ; vous choisissez ici les mails.'}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {data && <PreferencesForm key={JSON.stringify(data)} path={path} initial={data} />}
      {admin && <TestAlert />}
    </section>
  );
}

function PreferencesForm({ path, initial }: { path: string; initial: NotificationPreferences }) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { run, busy, message } = useAction(() => {
    setSaved(true);
  });
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    void run(() => api(path, { method: 'PUT', body: value }));
  };
  return (
    <form className="form card" onSubmit={submit}>
      {message && <Alert tone="error">{message}</Alert>}
      {saved && <Alert tone="success">Préférences enregistrées.</Alert>}
      <label className="inline-field">
        <input
          type="checkbox"
          checked={value.mail}
          onChange={(event) => {
            setValue({ ...value, mail: event.target.checked });
          }}
        />{' '}
        Recevoir un mail à chaque notification
      </label>
      <label className="inline-field">
        <input
          type="checkbox"
          checked={value.digest}
          onChange={(event) => {
            setValue({ ...value, digest: event.target.checked });
          }}
        />{' '}
        Recevoir un récapitulatif quotidien des notifications non lues
      </label>
      <p className="hint">
        Les mails ne contiennent jamais de donnée sensible : un numéro et un lien.
      </p>
      <div className="actions">
        <button type="submit" className="button-primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

/** Vérifie la chaîne d'alerte de bout en bout (recette, runbook « Alertes »). */
function TestAlert() {
  const [sent, setSent] = useState(false);
  const { run, busy, message } = useAction(() => {
    setSent(true);
  });
  return (
    <section aria-labelledby="titre-alerte-test" className="card">
      <h2 id="titre-alerte-test">Alertes d’exploitation</h2>
      <p className="hint">
        Envoie une alerte de test aux destinataires des alertes, pour vérifier qu’elles arrivent.
      </p>
      {message && <Alert tone="error">{message}</Alert>}
      {sent && <Alert tone="success">Alerte de test envoyée.</Alert>}
      <button
        type="button"
        className="button-secondary"
        disabled={busy}
        onClick={() => {
          setSent(false);
          void run(() => api('/admin/alerts/test', { method: 'POST' }));
        }}
      >
        Envoyer une alerte de test
      </button>
    </section>
  );
}
