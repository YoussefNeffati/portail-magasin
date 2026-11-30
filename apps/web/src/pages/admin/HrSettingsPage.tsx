import {
  ALERT_BASE_DATE_LABELS,
  ALERT_BASE_DATES,
  hrAdminSettingsSchema,
  SANCTION_STATUS_LABELS,
  SANCTION_STATUSES,
  type AlertRule,
  type HrAdminSettings,
  type Misconduct,
} from '@portail/shared';
import { useState } from 'react';
import { z } from 'zod';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { useAction } from '../interventions/useAction';
import { useReferentials } from './referentials';

/** Paramètres RH (administrateur) : manquements, règles d'alerte validées, conservation, destinataires. */
export function HrSettingsPage() {
  const { data, error, reload } = useApi('/admin/settings/hr', hrAdminSettingsSchema);
  return (
    <section aria-labelledby="titre-parametres-rh" className="page page-narrow">
      <h1 id="titre-parametres-rh">Paramètres RH</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {data && <SettingsForm initial={data} onDone={reload} />}
    </section>
  );
}

const newRule = (index: number): AlertRule => ({
  id: `regle-${String(index + 1)}`,
  label: '',
  baseDate: 'FINDING',
  days: 0,
  whileStatuses: ['NEW', 'HR_ANALYSIS'],
  source: '',
  isActive: false,
});

function SettingsForm({ initial, onDone }: { initial: HrAdminSettings; onDone: () => void }) {
  const { entities } = useReferentials();
  const [misconducts, setMisconducts] = useState<Misconduct[]>(initial.misconducts);
  const [rules, setRules] = useState<AlertRule[]>(initial.compliance.alertRules);
  const [alertHour, setAlertHour] = useState(String(initial.compliance.alertHour));
  const [sanctionMonths, setSanctionMonths] = useState(
    initial.compliance.sanctionRetentionMonths?.toString() ?? '',
  );
  const [inspectionMonths, setInspectionMonths] = useState(
    initial.compliance.inspectionRetentionMonths?.toString() ?? '',
  );
  const [notify, setNotify] = useState(initial.compliance.notify);
  const [mailboxes, setMailboxes] = useState(
    initial.compliance.hrMailboxes.map((item) => ({ ...item, text: item.recipients.join(', ') })),
  );
  const [saved, setSaved] = useState(false);
  const { run, busy, message } = useAction(onDone);
  const entityName = (id: string) => entities.find((entity) => entity.id === id)?.name ?? '—';
  const months = (value: string) => (value.trim() === '' ? null : Number(value));
  const updateMisconduct = (index: number, patch: Partial<Misconduct>) => {
    setMisconducts(misconducts.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  const updateRule = (index: number, patch: Partial<AlertRule>) => {
    setRules(rules.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const save = () => {
    setSaved(false);
    const body: HrAdminSettings = {
      misconducts,
      compliance: {
        alertRules: rules,
        alertHour: Number(alertHour),
        sanctionRetentionMonths: months(sanctionMonths),
        inspectionRetentionMonths: months(inspectionMonths),
        notify,
        hrMailboxes: mailboxes.map((item) => ({
          legalEntityId: item.legalEntityId,
          recipients: item.text.split(/[,;\s]+/).filter(Boolean),
        })),
      },
    };
    void run(
      () => api('/admin/settings/hr', { method: 'PUT', body }),
      () => {
        setSaved(true);
      },
    );
  };

  const notifyLabels: Record<keyof typeof notify, string> = {
    hrService: 'Service RH (boîtes ci-dessous)',
    hrOfficer: 'Chargé(e) RH du magasin',
    store: 'Magasin (adresse du référentiel)',
    regionalManager: 'MR',
    regionalDirector: 'DR',
  };

  return (
    <div className="stack">
      {message && <Alert tone="error">{message}</Alert>}
      {saved && <Alert tone="success">Paramètres enregistrés.</Alert>}

      <div className="card form">
        <h2>Manquements</h2>
        <p className="hint">
          Les pièces demandées s’affichent dans le formulaire de dépôt quand le manquement est
          choisi.
        </p>
        {misconducts.map((item, index) => (
          <fieldset key={item.code} className="fieldset">
            <legend>{item.code}</legend>
            <div className="field">
              <label htmlFor={`mq-${item.code}`}>Libellé</label>
              <input
                id={`mq-${item.code}`}
                value={item.label}
                onChange={(event) => {
                  updateMisconduct(index, { label: event.target.value });
                }}
              />
            </div>
            <div className="field">
              <label htmlFor={`mq-docs-${item.code}`}>Pièces demandées (une par ligne)</label>
              <textarea
                id={`mq-docs-${item.code}`}
                rows={3}
                value={item.documents.join('\n')}
                onChange={(event) => {
                  updateMisconduct(index, {
                    documents: event.target.value
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean),
                  });
                }}
              />
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={item.withAmount}
                onChange={(event) => {
                  updateMisconduct(index, { withAmount: event.target.checked });
                }}
              />
              <span>Demander un montant</span>
            </label>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={item.isActive}
                onChange={(event) => {
                  updateMisconduct(index, { isActive: event.target.checked });
                }}
              />
              <span>Proposé au dépôt</span>
            </label>
          </fieldset>
        ))}
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setMisconducts([
              ...misconducts,
              {
                code: `AUTRE_${String(misconducts.length + 1)}`,
                label: 'Nouveau manquement',
                documents: [],
                withAmount: false,
                isActive: true,
              },
            ]);
          }}
        >
          Ajouter un manquement
        </button>
      </div>

      <div className="card form">
        <h2>Règles d’alerte de délai</h2>
        <Alert tone="info">
          Aucun délai légal n’est écrit dans le portail : saisissez seulement des règles validées
          par la RH et le juridique, et indiquez qui les a validées.
        </Alert>
        {rules.map((rule, index) => (
          <fieldset key={index} className="fieldset">
            <legend>Règle {index + 1}</legend>
            <div className="field">
              <label htmlFor={`regle-id-${String(index)}`}>Identifiant</label>
              <input
                id={`regle-id-${String(index)}`}
                value={rule.id}
                onChange={(event) => {
                  updateRule(index, { id: event.target.value });
                }}
              />
            </div>
            <div className="field">
              <label htmlFor={`regle-libelle-${String(index)}`}>Libellé de l’alerte</label>
              <input
                id={`regle-libelle-${String(index)}`}
                value={rule.label}
                onChange={(event) => {
                  updateRule(index, { label: event.target.value });
                }}
              />
            </div>
            <div className="filters">
              <div className="field">
                <label htmlFor={`regle-jours-${String(index)}`}>Jours</label>
                <input
                  id={`regle-jours-${String(index)}`}
                  type="number"
                  min={0}
                  value={rule.days}
                  onChange={(event) => {
                    updateRule(index, { days: Number(event.target.value) });
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor={`regle-base-${String(index)}`}>Après</label>
                <select
                  id={`regle-base-${String(index)}`}
                  value={rule.baseDate}
                  onChange={(event) => {
                    updateRule(index, { baseDate: event.target.value as AlertRule['baseDate'] });
                  }}
                >
                  {ALERT_BASE_DATES.map((value) => (
                    <option key={value} value={value}>
                      {ALERT_BASE_DATE_LABELS[value]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <fieldset className="fieldset">
              <legend>Si le dossier est encore au stade</legend>
              {SANCTION_STATUSES.map((status) => (
                <label key={status} className="checkbox">
                  <input
                    type="checkbox"
                    checked={rule.whileStatuses.includes(status)}
                    onChange={(event) => {
                      updateRule(index, {
                        whileStatuses: event.target.checked
                          ? [...rule.whileStatuses, status]
                          : rule.whileStatuses.filter((item) => item !== status),
                      });
                    }}
                  />
                  <span>{SANCTION_STATUS_LABELS[status]}</span>
                </label>
              ))}
            </fieldset>
            <div className="field">
              <label htmlFor={`regle-source-${String(index)}`}>Validée par (source)</label>
              <input
                id={`regle-source-${String(index)}`}
                value={rule.source}
                onChange={(event) => {
                  updateRule(index, { source: event.target.value });
                }}
              />
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={rule.isActive}
                onChange={(event) => {
                  updateRule(index, { isActive: event.target.checked });
                }}
              />
              <span>Active</span>
            </label>
            <button
              type="button"
              className="button-ghost"
              onClick={() => {
                setRules(rules.filter((_, i) => i !== index));
              }}
            >
              Retirer la règle
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setRules([...rules, newRule(rules.length)]);
          }}
        >
          Ajouter une règle
        </button>
        <div className="field">
          <label htmlFor="rh-heure">Heure de la vérification quotidienne (Paris)</label>
          <input
            id="rh-heure"
            type="number"
            min={0}
            max={23}
            value={alertHour}
            onChange={(event) => {
              setAlertHour(event.target.value);
            }}
          />
        </div>
      </div>

      <div className="card form">
        <h2>Conservation</h2>
        <p className="hint">
          Vide : aucune purge tant que la durée n’est pas fixée par la RH et le DPO. À l’échéance,
          le dossier est anonymisé et la trace conservée dans le journal.
        </p>
        <div className="field">
          <label htmlFor="rh-conservation">Demandes de sanction : mois après la clôture</label>
          <input
            id="rh-conservation"
            type="number"
            min={1}
            value={sanctionMonths}
            onChange={(event) => {
              setSanctionMonths(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="rh-conservation-it">Visites d’inspection : mois après la clôture</label>
          <input
            id="rh-conservation-it"
            type="number"
            min={1}
            value={inspectionMonths}
            onChange={(event) => {
              setInspectionMonths(event.target.value);
            }}
          />
        </div>
      </div>

      <div className="card form">
        <h2>Destinataires des mails</h2>
        <p className="hint">
          Les mails ne contiennent qu’un numéro et un lien : jamais le nom du salarié ni les faits.
        </p>
        {(Object.keys(notifyLabels) as (keyof typeof notify)[]).map((key) => (
          <label key={key} className="checkbox">
            <input
              type="checkbox"
              checked={notify[key]}
              onChange={(event) => {
                setNotify({ ...notify, [key]: event.target.checked });
              }}
            />
            <span>{notifyLabels[key]}</span>
          </label>
        ))}
        {mailboxes.map((item, index) => (
          <div key={item.legalEntityId} className="field">
            <label htmlFor={`rh-boite-${String(index)}`}>
              Service RH – {entityName(item.legalEntityId)} (adresses séparées par des virgules)
            </label>
            <input
              id={`rh-boite-${String(index)}`}
              value={item.text}
              onChange={(event) => {
                setMailboxes(
                  mailboxes.map((entry, i) =>
                    i === index ? { ...entry, text: event.target.value } : entry,
                  ),
                );
              }}
            />
          </div>
        ))}
      </div>
      <button type="button" className="button-primary" disabled={busy} onClick={save}>
        Enregistrer
      </button>
    </div>
  );
}

const personsSchema = z.object({
  items: z.array(
    z.object({
      firstName: z.string(),
      lastName: z.string(),
      employeeNumber: z.string().nullable(),
      requests: z.array(z.string()),
    }),
  ),
});

/** Exercice des droits d'un salarié : recherche, export, anonymisation (administrateur). */
export function PersonRightsPage() {
  const [q, setQ] = useState('');
  const [result, setResult] = useState<z.infer<typeof personsSchema>>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const search = () => {
    setError(undefined);
    api(`/admin/hr/persons?${new URLSearchParams({ q }).toString()}`, { schema: personsSchema })
      .then(setResult)
      .catch((caught: unknown) => {
        setError(caught instanceof ApiClientError ? caught.message : errorMessage(caught));
      });
  };
  const criteria = (person: {
    firstName: string;
    lastName: string;
    employeeNumber: string | null;
  }) => ({
    firstName: person.firstName,
    lastName: person.lastName,
    employeeNumber: person.employeeNumber,
  });
  const exportData = (person: {
    firstName: string;
    lastName: string;
    employeeNumber: string | null;
  }) => {
    api('/admin/hr/persons/export', { method: 'POST', body: criteria(person) })
      .then((data) => {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        );
        const link = document.createElement('a');
        link.href = url;
        link.download = 'export-donnees-salarie.json';
        link.click();
        URL.revokeObjectURL(url);
      })
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
      });
  };
  const anonymize = (person: {
    firstName: string;
    lastName: string;
    employeeNumber: string | null;
  }) => {
    if (
      !window.confirm(
        `Anonymiser définitivement les dossiers de ${person.firstName} ${person.lastName} ?`,
      )
    )
      return;
    api('/admin/hr/persons/anonymize', {
      method: 'POST',
      body: criteria(person),
      schema: z.object({ anonymized: z.number() }),
    })
      .then((done) => {
        setNotice(`${String(done.anonymized)} dossier(s) anonymisé(s).`);
        search();
      })
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
      });
  };
  return (
    <section aria-labelledby="titre-droits" className="page page-narrow">
      <h1 id="titre-droits">Droits des personnes (RH)</h1>
      <p className="muted">
        Recherche d’un salarié cité dans des demandes de sanction, pour répondre à une demande
        d’accès ou d’effacement. Chaque action est tracée.
      </p>
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          search();
        }}
        noValidate
      >
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        <div className="field">
          <label htmlFor="droits-q">Nom, prénom ou matricule</label>
          <input
            id="droits-q"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-primary">
          Rechercher
        </button>
      </form>
      {result && (
        <ul className="list" aria-label="Personnes trouvées">
          {result.items.length === 0 && <li className="muted">Aucun résultat.</li>}
          {result.items.map((person) => (
            <li
              key={`${person.firstName}-${person.lastName}-${person.employeeNumber ?? ''}`}
              className="list-item row"
            >
              <span>
                {person.firstName} {person.lastName}
                {person.employeeNumber ? ` (matricule ${person.employeeNumber})` : ''}
                <span className="muted block">{person.requests.join(', ')}</span>
              </span>
              <span className="actions">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => {
                    exportData(person);
                  }}
                >
                  Exporter
                </button>
                <button
                  type="button"
                  className="button-ghost"
                  onClick={() => {
                    anonymize(person);
                  }}
                >
                  Anonymiser
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
