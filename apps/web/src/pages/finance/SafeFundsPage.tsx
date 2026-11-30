import {
  formatEuros,
  parseEurosToCents,
  SAFE_FUND_MOVEMENT_LABELS,
  SAFE_FUND_MOVEMENT_TYPES,
  safeFundDetailSchema,
  safeFundSummarySchema,
  type SafeFundMovementType,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { useAction } from '../interventions/useAction';
import { FinanceNav } from './FinanceNav';
import { formatDay, today } from './finance-utils';

const listSchema = z.object({ items: z.array(safeFundSummarySchema) });
const CURRENT_YEAR = new Date().getFullYear();

/** Fonds de coffre par magasin et par année ; le magasin voit son fonds de référence. */
export function SafeFundsPage() {
  const { hasPermission, session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const canEdit = hasPermission('finance.safefund.edit');
  const [year, setYear] = useState(CURRENT_YEAR);
  const [q, setQ] = useState('');
  const params = new URLSearchParams({ year: String(year) });
  if (q.trim()) params.set('q', q.trim());
  const { data, error, reload } = useApi(`/safe-funds?${params.toString()}`, listSchema);
  const archive = useAction(reload);
  const years = Array.from({ length: 5 }, (_, index) => CURRENT_YEAR - index);

  return (
    <section aria-labelledby="titre-fonds" className="page">
      <FinanceNav />
      <div className="page-header">
        <h1 id="titre-fonds">Fonds de coffre</h1>
        <div className="actions">
          {!isStore && (
            <a
              className="button-secondary button-link"
              href={`/exports/safe-funds.xlsx?${params.toString()}`}
              download
            >
              Exporter
            </a>
          )}
          {canEdit && (
            <Link className="button-secondary button-link" to="/referentiels/import">
              Importer les références
            </Link>
          )}
        </div>
      </div>
      <div className="filters card">
        <div className="field">
          <label htmlFor="fonds-annee">Année</label>
          <select
            id="fonds-annee"
            value={year}
            onChange={(event) => {
              setYear(Number(event.target.value));
            }}
          >
            {years.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        {!isStore && (
          <div className="field">
            <label htmlFor="fonds-recherche">Rechercher un magasin</label>
            <input
              id="fonds-recherche"
              type="search"
              placeholder="Gescode ou nom"
              value={q}
              onChange={(event) => {
                setQ(event.target.value);
              }}
            />
          </div>
        )}
      </div>
      {canEdit && <ReferenceForm year={year} onDone={reload} />}
      {canEdit && year < CURRENT_YEAR && (
        <div className="card">
          {archive.message && <Alert tone="error">{archive.message}</Alert>}
          <p className="muted">
            Archiver l’année {year} la rend consultable uniquement (plus aucun mouvement).
          </p>
          <button
            type="button"
            className="button-secondary"
            disabled={archive.busy}
            onClick={() =>
              void archive.run(() => api('/safe-funds/archive', { method: 'POST', body: { year } }))
            }
          >
            Archiver l’année {year}
          </button>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucun fonds de référence pour {year}.</p>}
      {data && data.items.length > 0 && (
        <div className="table-wrapper">
          <table>
            <caption className="visually-hidden">Fonds de coffre {year}</caption>
            <thead>
              <tr>
                <th scope="col">Magasin</th>
                <th scope="col">Référence</th>
                {!isStore && <th scope="col">Montant courant</th>}
                {!isStore && <th scope="col">Écart</th>}
                <th scope="col">État</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => (
                <tr key={item.id}>
                  <td>
                    {isStore ? (
                      `${item.store.gescode} – ${item.store.name}`
                    ) : (
                      <Link to={`/finance/fonds/${item.id}`}>
                        {item.store.gescode} – {item.store.name}
                      </Link>
                    )}
                  </td>
                  <td>{formatEuros(item.referenceCents)}</td>
                  {!isStore && <td>{formatEuros(item.currentCents)}</td>}
                  {!isStore && (
                    <td className={(item.gapCents ?? 0) < 0 ? 'negative' : undefined}>
                      {formatEuros(item.gapCents)}
                    </td>
                  )}
                  <td>{item.archivedAt ? 'Archivé' : 'En cours'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReferenceForm({ year, onDone }: { year: number; onDone: () => void }) {
  const [store, setStore] = useState<StoreOption>();
  const [amount, setAmount] = useState('');
  const [localError, setLocalError] = useState<string>();
  const { run, busy, message } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cents = parseEurosToCents(amount);
    if (!store || cents === undefined || cents === null || cents < 0) {
      setLocalError('Choisissez le magasin et un montant positif (deux décimales au plus).');
      return;
    }
    setLocalError(undefined);
    void run(
      () =>
        api('/safe-funds', {
          method: 'PUT',
          body: { storeId: store.id, year, referenceCents: cents },
        }),
      () => {
        setAmount('');
      },
    );
  };
  return (
    <details className="card action-block">
      <summary>Définir un fonds de référence ({year})</summary>
      <form className="form" onSubmit={submit} noValidate>
        {(localError ?? message) && <Alert tone="error">{localError ?? message}</Alert>}
        <StoreSelector
          label="Magasin"
          onSelect={setStore}
          {...(store ? { hint: `Choisi : ${storeLabel(store)}` } : {})}
        />
        <div className="field">
          <label htmlFor="fonds-reference">Montant de référence (€)</label>
          <input
            id="fonds-reference"
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-primary" disabled={busy}>
          Enregistrer
        </button>
      </form>
    </details>
  );
}

export function SafeFundDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const { data, error, reload } = useApi(`/safe-funds/${id}`, safeFundDetailSchema);
  const [type, setType] = useState<SafeFundMovementType>('CHANGE_ORDER');
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [comment, setComment] = useState('');
  const [localError, setLocalError] = useState<string>();
  const { run, busy, message, fieldError } = useAction(reload);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;
  const canEdit = hasPermission('finance.safefund.edit') && !data.archivedAt;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cents = parseEurosToCents(amount);
    if (cents === undefined || cents === null || cents <= 0) {
      setLocalError('Montant invalide : un nombre positif, deux décimales au plus.');
      return;
    }
    setLocalError(undefined);
    void run(
      () =>
        api(`/safe-funds/${id}/movements`, {
          method: 'POST',
          body: { type, date, amountCents: cents, comment },
        }),
      () => {
        setAmount('');
        setComment('');
      },
    );
  };

  return (
    <section aria-labelledby="titre-fonds-detail" className="page page-narrow">
      <FinanceNav />
      <p>
        <button type="button" className="button-ghost" onClick={() => void navigate(-1)}>
          ← Retour
        </button>
      </p>
      <h1 id="titre-fonds-detail">
        Fonds de coffre {data.year} – {data.store.gescode} {data.store.name}
      </h1>
      {data.archivedAt && <Alert tone="info">Année archivée : consultation seulement.</Alert>}
      <dl className="kpis">
        <div className="kpi">
          <dt>Référence</dt>
          <dd>{formatEuros(data.referenceCents)}</dd>
        </div>
        <div className="kpi">
          <dt>Montant courant</dt>
          <dd>{formatEuros(data.currentCents)}</dd>
        </div>
        <div className="kpi">
          <dt>Écart</dt>
          <dd>{formatEuros(data.gapCents)}</dd>
        </div>
      </dl>
      {canEdit && (
        <form className="card form" onSubmit={submit} noValidate>
          <h2>Nouveau mouvement</h2>
          {(localError ?? message) && <Alert tone="error">{localError ?? message}</Alert>}
          <div className="field">
            <label htmlFor="mvt-type">Mouvement</label>
            <select
              id="mvt-type"
              value={type}
              onChange={(event) => {
                setType(event.target.value as SafeFundMovementType);
              }}
            >
              {SAFE_FUND_MOVEMENT_TYPES.map((value) => (
                <option key={value} value={value}>
                  {SAFE_FUND_MOVEMENT_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="mvt-date">Date</label>
            <input
              id="mvt-date"
              type="date"
              min={`${String(data.year)}-01-01`}
              max={today()}
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
              }}
            />
            {fieldError('date') && <p className="field-error">{fieldError('date')}</p>}
          </div>
          <div className="field">
            <label htmlFor="mvt-montant">Montant (€)</label>
            <input
              id="mvt-montant"
              inputMode="decimal"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="mvt-commentaire">Commentaire</label>
            <input
              id="mvt-commentaire"
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
              }}
            />
          </div>
          <button type="submit" className="button-primary" disabled={busy}>
            Enregistrer le mouvement
          </button>
        </form>
      )}
      <div className="card">
        <h2>Historique</h2>
        {data.movements?.length === 0 && <p className="muted">Aucun mouvement.</p>}
        <ul className="list" aria-label="Mouvements">
          {data.movements?.map((movement) => (
            <li key={movement.id} className="list-item row">
              <span>
                {formatDay(movement.date)} · {SAFE_FUND_MOVEMENT_LABELS[movement.type]}
                {movement.comment ? ` · ${movement.comment}` : ''}
                <span className="muted block">{movement.author}</span>
              </span>
              <strong className={movement.signedCents < 0 ? 'negative' : undefined}>
                {formatEuros(movement.signedCents)}
              </strong>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
