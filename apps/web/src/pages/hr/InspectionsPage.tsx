import {
  INSPECTION_STATUS_LABELS,
  inspectionSchema,
  receiptSchema,
  sanctionStatsSchema,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { EMPTY_DECLARANT } from '../../components/declarant';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { formatDay, today } from '../finance/finance-utils';
import { formatDateTime } from '../interventions/labels';
import { useAction } from '../interventions/useAction';
import { HrNav } from './HrNav';

const listSchema = z.object({ items: z.array(inspectionSchema) });

/** Déclaration d'une visite de l'inspection du travail (commentaire obligatoire). */
export function InspectionCreatePage() {
  const { session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [store, setStore] = useState<StoreOption>();
  const [visitDate, setVisitDate] = useState(today());
  const [visitTime, setVisitTime] = useState('');
  const [inspectorName, setInspectorName] = useState('');
  const [comment, setComment] = useState('');
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const [error, setError] = useState<ApiClientError | string>();
  const [receipt, setReceipt] = useState<string>();
  const [busy, setBusy] = useState(false);
  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    api('/hr/inspections', {
      method: 'POST',
      schema: receiptSchema,
      body: {
        ...(store ? { storeId: store.id } : {}),
        visitDate,
        visitTime,
        inspectorName,
        comment,
        ...(isStore ? { declarant } : {}),
      },
    })
      .then((created) => {
        setReceipt(created.number);
      })
      .catch((caught: unknown) => {
        setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (receipt)
    return (
      <section aria-labelledby="titre-visite" className="page page-narrow">
        <HrNav />
        <h1 id="titre-visite">Visite déclarée</h1>
        <Alert tone="success">
          Visite {receipt} transmise à la RH, avec copie au chargé RH et au MR.
        </Alert>
      </section>
    );

  return (
    <section aria-labelledby="titre-visite" className="page page-narrow">
      <HrNav />
      <h1 id="titre-visite">Déclarer une visite de l’inspection du travail</h1>
      <form className="card form" onSubmit={submit} noValidate>
        {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
        {!isStore && (
          <StoreSelector
            label="Magasin"
            activeOnly
            onSelect={setStore}
            hint={store ? `Choisi : ${storeLabel(store)}` : 'Saisissez le Gescode ou le nom.'}
          />
        )}
        <div className="field">
          <label htmlFor="it-date">Date de la visite</label>
          <input
            id="it-date"
            type="date"
            max={today()}
            value={visitDate}
            onChange={(event) => {
              setVisitDate(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="it-heure">Heure</label>
          <input
            id="it-heure"
            type="time"
            value={visitTime}
            onChange={(event) => {
              setVisitTime(event.target.value);
            }}
            aria-invalid={fieldError('visitTime') ? true : undefined}
          />
          {fieldError('visitTime') && <p className="field-error">{fieldError('visitTime')}</p>}
        </div>
        <div className="field">
          <label htmlFor="it-inspecteur">Inspecteur ou inspectrice</label>
          <input
            id="it-inspecteur"
            value={inspectorName}
            onChange={(event) => {
              setInspectorName(event.target.value);
            }}
          />
          {fieldError('inspectorName') && (
            <p className="field-error">{fieldError('inspectorName')}</p>
          )}
        </div>
        <div className="field">
          <label htmlFor="it-commentaire">Commentaire (obligatoire)</label>
          <textarea
            id="it-commentaire"
            rows={4}
            value={comment}
            onChange={(event) => {
              setComment(event.target.value);
            }}
            aria-invalid={fieldError('comment') ? true : undefined}
          />
          {fieldError('comment') && <p className="field-error">{fieldError('comment')}</p>}
        </div>
        {isStore && (
          <DeclarantFields
            value={declarant}
            onChange={setDeclarant}
            errors={{
              firstName: fieldError('declarant.firstName'),
              lastName: fieldError('declarant.lastName'),
              jobTitle: fieldError('declarant.jobTitle'),
            }}
          />
        )}
        <button type="submit" className="button-primary" disabled={busy}>
          Transmettre à la RH
        </button>
      </form>
    </section>
  );
}

export function InspectionsPage() {
  const { data, error } = useApi('/hr/inspections', listSchema);
  return (
    <section aria-labelledby="titre-inspections" className="page">
      <HrNav />
      <h1 id="titre-inspections">Visites de l’inspection du travail</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucune visite.</p>}
      <ul className="list" aria-label="Visites">
        {data?.items.map((item) => (
          <li key={item.id} className="list-item">
            <Link className="list-link" to={`/rh/inspections/${item.id}`}>
              <span className="list-title">
                {item.number} – {item.store.gescode} {item.store.name}
              </span>
              <span className="list-meta">
                {formatDay(item.visitDate)} à {item.visitTime} · {item.inspectorName}
              </span>
              <span className="badges">
                <span className="badge">{INSPECTION_STATUS_LABELS[item.status]}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function InspectionDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const { data, error, reload } = useApi(`/hr/inspections/${id}`, inspectionSchema);
  const [status, setStatus] = useState<'IN_FOLLOW_UP' | 'CLOSED'>('IN_FOLLOW_UP');
  const [text, setText] = useState('');
  const { run, busy, message } = useAction(reload);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;
  return (
    <section aria-labelledby="titre-inspection" className="page page-narrow">
      <HrNav />
      <h1 id="titre-inspection">Visite {data.number}</h1>
      <div className="card">
        <dl className="definition-list">
          <div>
            <dt>Magasin</dt>
            <dd>
              {data.store.gescode} – {data.store.name}
            </dd>
          </div>
          <div>
            <dt>Date et heure</dt>
            <dd>
              {formatDay(data.visitDate)} à {data.visitTime}
            </dd>
          </div>
          <div>
            <dt>Inspecteur</dt>
            <dd>{data.inspectorName}</dd>
          </div>
          <div>
            <dt>Commentaire</dt>
            <dd>{data.comment}</dd>
          </div>
          <div>
            <dt>Déclarée par</dt>
            <dd>
              {data.declarantName ?? '—'}
              {data.declarantRole ? ` (${data.declarantRole})` : ''}
            </dd>
          </div>
          <div>
            <dt>Statut</dt>
            <dd>{INSPECTION_STATUS_LABELS[data.status]}</dd>
          </div>
        </dl>
      </div>
      <div className="card">
        <h2>Suivi RH</h2>
        {data.followUps.length === 0 && <p className="muted">Pas encore de suivi.</p>}
        <ol className="timeline">
          {data.followUps.map((item) => (
            <li key={item.id} className="timeline-item">
              <p className="timeline-meta">
                <strong>{item.author}</strong> · {formatDateTime(item.createdAt)} ·{' '}
                {INSPECTION_STATUS_LABELS[item.status]}
              </p>
              <p className="timeline-text">{item.text}</p>
            </li>
          ))}
        </ol>
      </div>
      {hasPermission('hr.inspection.process') && data.status !== 'CLOSED' && (
        <form
          className="card form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                api(`/hr/inspections/${id}/follow-up`, { method: 'POST', body: { status, text } }),
              () => {
                setText('');
              },
            );
          }}
          noValidate
        >
          <h2>Ajouter un suivi</h2>
          {message && <Alert tone="error">{message}</Alert>}
          <div className="field">
            <label htmlFor="it-statut">Statut</label>
            <select
              id="it-statut"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as typeof status);
              }}
            >
              <option value="IN_FOLLOW_UP">En suivi RH</option>
              <option value="CLOSED">Close</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="it-suite">Suite donnée</label>
            <textarea
              id="it-suite"
              rows={3}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          </div>
          <button type="submit" className="button-primary" disabled={busy}>
            Enregistrer le suivi
          </button>
        </form>
      )}
    </section>
  );
}

/** Statistiques RH : agrégats sans donnée nominative. */
export function HrStatsPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const { data, error } = useApi(`/hr/sanctions-stats?${params.toString()}`, sanctionStatsSchema);
  const bars = (title: string, rows: { key: string; label: string; count: number }[]) => {
    const max = Math.max(1, ...rows.map((row) => row.count));
    return (
      <div className="card">
        <h2>{title}</h2>
        {rows.length === 0 && <p className="muted">Aucune donnée.</p>}
        <ul className="bars">
          {rows.map((row) => (
            <li key={row.key}>
              <span className="bar-label">{row.label}</span>
              <span className="bar-track" aria-hidden="true">
                <span
                  className="bar-fill"
                  style={{ width: `${String((row.count / max) * 100)}%` }}
                />
              </span>
              <span className="bar-value">{row.count}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  };
  return (
    <section aria-labelledby="titre-rh-stats" className="page">
      <HrNav />
      <div className="page-header">
        <h1 id="titre-rh-stats">Demandes de sanction – statistiques</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/hr-sanctions-stats.pdf?${params.toString()}`}
            download
          >
            Rapport PDF
          </a>
          <a
            className="button-secondary button-link"
            href={`/exports/hr-sanctions-stats.xlsx?${params.toString()}`}
            download
          >
            Excel avec graphiques
          </a>
        </div>
      </div>
      <p className="muted">Agrégats sans donnée nominative.</p>
      <div className="filters card">
        <div className="field">
          <label htmlFor="rh-du">Du</label>
          <input
            id="rh-du"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="rh-au">Au</label>
          <input
            id="rh-au"
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          />
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <dl className="kpis">
            <div className="kpi">
              <dt>Demandes</dt>
              <dd>{data.count}</dd>
            </div>
            <div className="kpi">
              <dt>En cours</dt>
              <dd>{data.open}</dd>
            </div>
            <div className="kpi">
              <dt>Clôturées</dt>
              <dd>{data.closed}</dd>
            </div>
            <div className="kpi">
              <dt>Fautes graves signalées</dt>
              <dd>{data.seriousMisconduct}</dd>
            </div>
            <div className="kpi">
              <dt>Délai moyen de clôture</dt>
              <dd>{data.avgDaysToClose === null ? '—' : `${String(data.avgDaysToClose)} j`}</dd>
            </div>
            <div className="kpi">
              <dt>Délai constat → dépôt</dt>
              <dd>
                {data.avgDaysFindingToFiling === null
                  ? '—'
                  : `${String(data.avgDaysFindingToFiling)} j`}
              </dd>
            </div>
          </dl>
          <div className="grid-2">
            {bars('Par manquement', data.byMisconduct)}
            {bars('Par issue', data.byOutcome)}
            {bars('Par stade', data.byStatus)}
            {bars('Par mois de dépôt', data.byMonth)}
          </div>
        </>
      )}
    </section>
  );
}
