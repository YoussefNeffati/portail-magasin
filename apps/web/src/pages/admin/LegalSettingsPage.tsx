import { legalSettingsSchema, type LegalSettings } from '@portail/shared';
import { useState } from 'react';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { useAction } from '../interventions/useAction';
import { useReferentials } from './referentials';

/** Destinataires des déclarations juridiques, par entité (administrateur). */
export function LegalSettingsPage() {
  const { data, error, reload } = useApi('/admin/settings/legal', legalSettingsSchema);
  return (
    <section aria-labelledby="titre-parametres-jur" className="page page-narrow">
      <h1 id="titre-parametres-jur">Paramètres juridiques</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {data && <Form initial={data} onDone={reload} />}
    </section>
  );
}

function Form({ initial, onDone }: { initial: LegalSettings; onDone: () => void }) {
  const { entities } = useReferentials();
  const [rows, setRows] = useState(
    initial.recipients.map((item) => ({ ...item, text: item.emails.join(', ') })),
  );
  const [saved, setSaved] = useState(false);
  const { run, busy, message } = useAction(onDone);
  const entityName = (id: string) => entities.find((entity) => entity.id === id)?.name ?? '—';
  return (
    <form
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        setSaved(false);
        const body: LegalSettings = {
          recipients: rows.map((row) => ({
            legalEntityId: row.legalEntityId,
            emails: row.text.split(/[,;\s]+/).filter(Boolean),
          })),
        };
        void run(
          () => api('/admin/settings/legal', { method: 'PUT', body }),
          () => {
            setSaved(true);
          },
        );
      }}
      noValidate
    >
      <p className="hint">
        Prévenus à chaque déclaration, par un mail sans détail (numéro et lien).
      </p>
      {message && <Alert tone="error">{message}</Alert>}
      {saved && <Alert tone="success">Paramètres enregistrés.</Alert>}
      {rows.map((row, index) => (
        <div key={row.legalEntityId} className="field">
          <label htmlFor={`jur-dest-${String(index)}`}>
            Service juridique – {entityName(row.legalEntityId)}
          </label>
          <input
            id={`jur-dest-${String(index)}`}
            value={row.text}
            onChange={(event) => {
              setRows(
                rows.map((item, i) => (i === index ? { ...item, text: event.target.value } : item)),
              );
            }}
          />
        </div>
      ))}
      <button type="submit" className="button-primary" disabled={busy}>
        Enregistrer
      </button>
    </form>
  );
}
