import { financeSettingsSchema, type FinanceSettings } from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { useAction } from '../interventions/useAction';
import { useReferentials } from './referentials';

/** Paramètres du flux financier (administrateur) : destinataires, boîtes d'envoi, seuils d'audit. */
export function FinanceSettingsPage() {
  const { data, error, reload } = useApi('/admin/settings/finance', financeSettingsSchema);
  return (
    <section aria-labelledby="titre-parametres-finance" className="page page-narrow">
      <h1 id="titre-parametres-finance">Paramètres du flux financier</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {data && <SettingsForm initial={data} onDone={reload} />}
    </section>
  );
}

function SettingsForm({ initial, onDone }: { initial: FinanceSettings; onDone: () => void }) {
  const { entities } = useReferentials();
  const [rows, setRows] = useState(
    initial.discrepancy.entities.map((entity) => ({
      ...entity,
      recipientsText: entity.recipients.join(', '),
      senderText: entity.sender ?? '',
    })),
  );
  const [copy, setCopy] = useState(initial.discrepancy.copyRegionalManagers);
  const [satisfactory, setSatisfactory] = useState(
    String(initial.audit.thresholds.satisfactoryMinBp / 100),
  );
  const [toImprove, setToImprove] = useState(String(initial.audit.thresholds.toImproveMinBp / 100));
  const [storePlans, setStorePlans] = useState(initial.audit.storeSeesActionPlans);
  const [saved, setSaved] = useState(false);
  const { run, busy, message, fieldError } = useAction(onDone);
  const entityName = (id: string) => entities.find((entity) => entity.id === id)?.name ?? '—';
  const percentToBp = (value: string) => {
    const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
    if (!match) return Number.NaN;
    return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const body: FinanceSettings = {
      discrepancy: {
        entities: rows.map((row) => ({
          legalEntityId: row.legalEntityId,
          recipients: row.recipientsText
            .split(/[,;\s]+/)
            .map((item) => item.trim())
            .filter(Boolean),
          sender: row.senderText.trim() || null,
        })),
        copyRegionalManagers: copy,
      },
      audit: {
        thresholds: {
          satisfactoryMinBp: percentToBp(satisfactory),
          toImproveMinBp: percentToBp(toImprove),
        },
        storeSeesActionPlans: storePlans,
      },
    };
    void run(
      () => api('/admin/settings/finance', { method: 'PUT', body }),
      () => {
        setSaved(true);
      },
    );
  };

  return (
    <form className="card form" onSubmit={submit} noValidate>
      {message && <Alert tone="error">{message}</Alert>}
      {saved && <Alert tone="success">Paramètres enregistrés.</Alert>}
      <h2>Écarts de caisse</h2>
      <p className="hint">
        Sans destinataire pour l’entité du magasin, un écart ne peut pas être déclaré (il ne serait
        envoyé à personne).
      </p>
      {rows.map((row, index) => (
        <fieldset key={row.legalEntityId} className="fieldset">
          <legend>{entityName(row.legalEntityId)}</legend>
          <div className="field">
            <label htmlFor={`fin-dest-${String(index)}`}>
              Destinataires « Flux financier » (séparés par des virgules)
            </label>
            <input
              id={`fin-dest-${String(index)}`}
              value={row.recipientsText}
              onChange={(event) => {
                setRows(
                  rows.map((item, i) =>
                    i === index ? { ...item, recipientsText: event.target.value } : item,
                  ),
                );
              }}
            />
            {fieldError(`discrepancy.entities.${String(index)}.recipients`) && (
              <p className="field-error">Adresse invalide.</p>
            )}
          </div>
          <div className="field">
            <label htmlFor={`fin-exp-${String(index)}`}>
              Boîte d’envoi (vide : adresse sans réponse)
            </label>
            <input
              id={`fin-exp-${String(index)}`}
              type="email"
              value={row.senderText}
              onChange={(event) => {
                setRows(
                  rows.map((item, i) =>
                    i === index ? { ...item, senderText: event.target.value } : item,
                  ),
                );
              }}
            />
          </div>
        </fieldset>
      ))}
      <label className="checkbox">
        <input
          type="checkbox"
          checked={copy}
          onChange={(event) => {
            setCopy(event.target.checked);
          }}
        />
        <span>Copie au MR et au DR du magasin</span>
      </label>
      <h2>Audits</h2>
      <div className="field">
        <label htmlFor="fin-satisfaisant">« Satisfaisant » à partir de (%)</label>
        <input
          id="fin-satisfaisant"
          inputMode="decimal"
          value={satisfactory}
          onChange={(event) => {
            setSatisfactory(event.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="fin-ameliorer">« À améliorer » à partir de (%)</label>
        <input
          id="fin-ameliorer"
          inputMode="decimal"
          value={toImprove}
          onChange={(event) => {
            setToImprove(event.target.value);
          }}
        />
        <p className="hint">
          En dessous : « Non satisfaisant ». Un item critique non conforme empêche toujours «
          Satisfaisant ».
        </p>
        {fieldError('audit.thresholds.toImproveMinBp') && (
          <p className="field-error">{fieldError('audit.thresholds.toImproveMinBp')}</p>
        )}
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={storePlans}
          onChange={(event) => {
            setStorePlans(event.target.checked);
          }}
        />
        <span>Le magasin voit les plans d’action de ses audits</span>
      </label>
      <button type="submit" className="button-primary" disabled={busy}>
        Enregistrer
      </button>
    </form>
  );
}
