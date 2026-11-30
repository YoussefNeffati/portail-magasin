import {
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_SERVICES,
  interventionSettingsSchema,
  mailboxSettingsSchema,
  type InterventionService,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import type { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { centsToInput, parseEuros } from '../interventions/labels';
import { useAction } from '../interventions/useAction';
import { useReferentials } from './referentials';

type Settings = z.infer<typeof interventionSettingsSchema>;
type Mailboxes = z.infer<typeof mailboxSettingsSchema>;

/** Paramètres des demandes d'intervention (administrateur) : seuils, types de panne, boîtes d'envoi. */
export function InterventionSettingsPage() {
  const settings = useApi('/settings/interventions', interventionSettingsSchema);
  const mailboxes = useApi('/admin/settings/mailboxes', mailboxSettingsSchema);
  return (
    <section aria-labelledby="titre-parametres" className="page page-narrow">
      <h1 id="titre-parametres">Paramètres des demandes d’intervention</h1>
      {settings.error && <Alert tone="error">{settings.error}</Alert>}
      {settings.data && <SettingsForm initial={settings.data} onDone={settings.reload} />}
      {mailboxes.error && <Alert tone="error">{mailboxes.error}</Alert>}
      {mailboxes.data && <MailboxForm initial={mailboxes.data} onDone={mailboxes.reload} />}
    </section>
  );
}

function SettingsForm({ initial, onDone }: { initial: Settings; onDone: () => void }) {
  const [blockThreshold, setBlockThreshold] = useState(String(initial.blockThreshold));
  const [step2, setStep2] = useState(centsToInput(initial.paymentStep2ThresholdCents));
  const [photoMax, setPhotoMax] = useState(String(Math.round(initial.photoMaxBytes / 1000)));
  const [types, setTypes] = useState<Record<InterventionService, string>>(
    () =>
      Object.fromEntries(
        INTERVENTION_SERVICES.map((service) => [
          service,
          initial.breakdownTypes[service].join('\n'),
        ]),
      ) as Record<InterventionService, string>,
  );
  const [saved, setSaved] = useState(false);
  const [localError, setLocalError] = useState<string>();
  const { run, busy, message } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    const threshold = parseEuros(step2);
    if (threshold === undefined) {
      setLocalError('Seuil de paiement invalide (exemple : 1500 ou 1500,00).');
      return;
    }
    setLocalError(undefined);
    const body: Settings = {
      blockThreshold: Number(blockThreshold),
      paymentStep2ThresholdCents: threshold,
      photoMaxBytes: Number(photoMax) * 1000,
      breakdownTypes: Object.fromEntries(
        INTERVENTION_SERVICES.map((service) => [
          service,
          types[service]
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean),
        ]),
      ) as Settings['breakdownTypes'],
    };
    void run(
      () => api('/admin/settings/interventions', { method: 'PUT', body }),
      () => {
        setSaved(true);
      },
    );
  };

  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h2>Seuils et listes</h2>
      {(localError ?? message) && <Alert tone="error">{localError ?? message}</Alert>}
      {saved && <Alert tone="success">Paramètres enregistrés.</Alert>}
      <div className="field">
        <label htmlFor="param-seuil">
          Demandes ouvertes au-delà desquelles un magasin est bloqué
        </label>
        <input
          id="param-seuil"
          type="number"
          min={1}
          max={100}
          value={blockThreshold}
          onChange={(event) => {
            setBlockThreshold(event.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="param-paiement">
          Montant HT (€) au-delà duquel la 2ᵉ validation de paiement est exigée
        </label>
        <input
          id="param-paiement"
          inputMode="decimal"
          value={step2}
          onChange={(event) => {
            setStep2(event.target.value);
          }}
        />
        <p className="hint">
          Vide : la 2ᵉ validation est toujours exigée (choix prudent en attendant la décision, C1).
        </p>
      </div>
      <div className="field">
        <label htmlFor="param-photo">Taille maximale d’une photo après réduction (Ko)</label>
        <input
          id="param-photo"
          type="number"
          min={200}
          max={10000}
          value={photoMax}
          onChange={(event) => {
            setPhotoMax(event.target.value);
          }}
        />
      </div>
      {INTERVENTION_SERVICES.map((service) => (
        <div key={service} className="field">
          <label htmlFor={`param-types-${service}`}>
            Types de panne – {INTERVENTION_SERVICE_LABELS[service]} (un par ligne)
          </label>
          <textarea
            id={`param-types-${service}`}
            rows={5}
            value={types[service]}
            onChange={(event) => {
              setTypes({ ...types, [service]: event.target.value });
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

function MailboxForm({ initial, onDone }: { initial: Mailboxes; onDone: () => void }) {
  const { entities } = useReferentials();
  const [noReply, setNoReply] = useState(initial.noReply ?? '');
  const [values, setValues] = useState(
    initial.mailboxes.map((mailbox) => ({ ...mailbox, email: mailbox.email ?? '' })),
  );
  const [saved, setSaved] = useState(false);
  const { run, busy, message, fieldError } = useAction(onDone);
  const entityName = (id: string) => entities.find((entity) => entity.id === id)?.name ?? '—';

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaved(false);
    void run(
      () =>
        api('/admin/settings/mailboxes', {
          method: 'PUT',
          body: {
            noReply: noReply.trim() || null,
            mailboxes: values.map((mailbox) => ({
              ...mailbox,
              email: mailbox.email.trim() || null,
            })),
          },
        }),
      () => {
        setSaved(true);
      },
    );
  };

  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h2>Boîtes d’envoi des bons</h2>
      <p className="hint">
        Par service et par entité juridique (F2). Une boîte vide utilise l’adresse sans réponse.
      </p>
      {message && <Alert tone="error">{message}</Alert>}
      {saved && <Alert tone="success">Boîtes d’envoi enregistrées.</Alert>}
      <div className="field">
        <label htmlFor="param-noreply">Adresse sans réponse</label>
        <input
          id="param-noreply"
          type="email"
          value={noReply}
          onChange={(event) => {
            setNoReply(event.target.value);
          }}
        />
        {fieldError('noReply') && <p className="field-error">{fieldError('noReply')}</p>}
      </div>
      {values.map((mailbox, index) => (
        <div key={`${mailbox.legalEntityId}-${mailbox.service}`} className="field">
          <label htmlFor={`param-boite-${String(index)}`}>
            {entityName(mailbox.legalEntityId)} – {INTERVENTION_SERVICE_LABELS[mailbox.service]}
          </label>
          <input
            id={`param-boite-${String(index)}`}
            type="email"
            value={mailbox.email}
            onChange={(event) => {
              setValues(
                values.map((item, i) =>
                  i === index ? { ...item, email: event.target.value } : item,
                ),
              );
            }}
          />
          {fieldError(`mailboxes.${String(index)}.email`) && (
            <p className="field-error">{fieldError(`mailboxes.${String(index)}.email`)}</p>
          )}
        </div>
      ))}
      <button type="submit" className="button-primary" disabled={busy}>
        Enregistrer
      </button>
    </form>
  );
}
