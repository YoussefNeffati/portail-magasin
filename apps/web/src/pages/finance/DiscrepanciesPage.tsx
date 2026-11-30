import {
  BANNER_LABELS,
  BANNERS,
  DISCREPANCY_REASON_LABELS,
  DISCREPANCY_REASONS,
  discrepancyListResponseSchema,
  discrepancySchema,
  discrepancyStatsSchema,
  formatEuros,
  sanctionPrefillSchema,
  type Banner,
  type DiscrepancyReason,
  type DiscrepancyStatRow,
  type SanctionPrefill,
} from '@portail/shared';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { usePeople } from '../referentials/usePeople';
import { FinanceNav } from './FinanceNav';
import { formatDay } from './finance-utils';

const MAIL_STATUS = {
  PENDING: 'En file',
  SENDING: 'En cours',
  SENT: 'Envoyé',
  FAILED: 'Échec d’envoi',
} as const;

/** Filtres communs à la liste et aux statistiques (le serveur applique le périmètre). */
function useFilters() {
  const { people } = usePeople();
  const [state, setState] = useState({
    q: '',
    from: '',
    to: '',
    banner: '' as Banner | '',
    reason: '' as DiscrepancyReason | '',
    sign: '' as '' | 'positive' | 'negative',
    manager: '',
    director: '',
  });
  const [store, setStore] = useState<StoreOption>();
  const params = new URLSearchParams();
  const entries: [string, string][] = [
    ['q', state.q.trim()],
    ['from', state.from],
    ['to', state.to],
    ['banner', state.banner],
    ['reason', state.reason],
    ['sign', state.sign],
    ['regionalManagerId', state.manager],
    ['regionalDirectorId', state.director],
    ['storeIds', store?.id ?? ''],
  ];
  for (const [key, value] of entries) if (value) params.set(key, value);
  const set = (key: keyof typeof state) => (event: { target: { value: string } }) => {
    setState({ ...state, [key]: event.target.value });
  };

  const panel = (
    <details className="card filter-panel">
      <summary>Filtres</summary>
      <div className="filters">
        <div className="field">
          <label htmlFor="ec-q">Rechercher</label>
          <input
            id="ec-q"
            type="search"
            placeholder="Numéro, magasin, commentaire"
            value={state.q}
            onChange={set('q')}
          />
        </div>
        <div className="field">
          <label htmlFor="ec-du">Du</label>
          <input id="ec-du" type="date" value={state.from} onChange={set('from')} />
        </div>
        <div className="field">
          <label htmlFor="ec-au">Au</label>
          <input id="ec-au" type="date" value={state.to} onChange={set('to')} />
        </div>
        <StoreSelector
          label="Magasin"
          onSelect={setStore}
          {...(store ? { hint: `Filtré : ${storeLabel(store)}` } : {})}
        />
        {store && (
          <button
            type="button"
            className="button-ghost"
            onClick={() => {
              setStore(undefined);
            }}
          >
            Tous les magasins
          </button>
        )}
        <div className="field">
          <label htmlFor="ec-enseigne">Enseigne</label>
          <select id="ec-enseigne" value={state.banner} onChange={set('banner')}>
            <option value="">Toutes</option>
            {BANNERS.map((value) => (
              <option key={value} value={value}>
                {BANNER_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ec-motif">Motif</label>
          <select id="ec-motif" value={state.reason} onChange={set('reason')}>
            <option value="">Tous</option>
            {DISCREPANCY_REASONS.map((value) => (
              <option key={value} value={value}>
                {DISCREPANCY_REASON_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ec-sens">Sens</label>
          <select id="ec-sens" value={state.sign} onChange={set('sign')}>
            <option value="">Tous</option>
            <option value="negative">Manques</option>
            <option value="positive">Excédents</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="ec-mr">MR</label>
          <select id="ec-mr" value={state.manager} onChange={set('manager')}>
            <option value="">Tous</option>
            {people
              .filter((person) => person.role === 'REGIONAL_MANAGER')
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.firstName} {person.lastName}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ec-dr">DR</label>
          <select id="ec-dr" value={state.director} onChange={set('director')}>
            <option value="">Tous</option>
            {people
              .filter((person) => person.role === 'REGIONAL_DIRECTOR')
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.firstName} {person.lastName}
                </option>
              ))}
          </select>
        </div>
      </div>
    </details>
  );
  return { params, panel };
}

export function DiscrepanciesPage() {
  const { hasPermission } = useAuth();
  const { params, panel } = useFilters();
  const [sort, setSort] = useState('date:desc');
  const [page, setPage] = useState(1);
  const listParams = new URLSearchParams(params);
  listParams.set('sort', sort.split(':')[0] ?? 'date');
  listParams.set('order', sort.split(':')[1] ?? 'desc');
  listParams.set('page', String(page));
  listParams.set('pageSize', '30');
  const { data, error } = useApi(
    `/cash-discrepancies?${listParams.toString()}`,
    discrepancyListResponseSchema,
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section aria-labelledby="titre-ecarts" className="page">
      <FinanceNav />
      <div className="page-header">
        <h1 id="titre-ecarts">Écarts de caisse</h1>
        <div className="actions">
          <Link className="button-secondary button-link" to="/finance/ecarts/statistiques">
            Statistiques
          </Link>
          <a
            className="button-secondary button-link"
            href={`/exports/cash-discrepancies.xlsx?${params.toString()}`}
            download
          >
            Exporter
          </a>
          {hasPermission('finance.discrepancy.create') && (
            <Link className="button-primary button-link" to="/finance/ecarts/nouveau">
              Déclarer un écart
            </Link>
          )}
        </div>
      </div>
      {panel}
      <div className="field">
        <label htmlFor="ec-tri">Trier par</label>
        <select
          id="ec-tri"
          value={sort}
          onChange={(event) => {
            setSort(event.target.value);
            setPage(1);
          }}
        >
          <option value="date:desc">Date (récentes d’abord)</option>
          <option value="date:asc">Date (anciennes d’abord)</option>
          <option value="amount:asc">Montant (manques d’abord)</option>
          <option value="amount:desc">Montant (excédents d’abord)</option>
          <option value="store:asc">Magasin</option>
        </select>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <p className="muted" aria-live="polite">
            {data.total} écart(s) · cumul {formatEuros(data.totalCents)}
          </p>
          <ul className="list" aria-label="Écarts">
            {data.items.map((item) => (
              <li key={item.id} className="list-item">
                <Link className="list-link" to={`/finance/ecarts/${item.id}`}>
                  <span className="list-title">
                    {item.number} – {item.store.gescode} {item.store.name}
                  </span>
                  <span className="list-meta">
                    {formatDay(item.date)} · {DISCREPANCY_REASON_LABELS[item.reason]}
                    {item.declarantName ? ` · ${item.declarantName}` : ''}
                  </span>
                  <span className="badges">
                    <span
                      className={`badge ${item.amountCents < 0 ? 'badge-danger' : 'tone-done'}`}
                    >
                      {formatEuros(item.amountCents)}
                    </span>
                    {item.mailStatus === 'FAILED' && (
                      <span className="badge badge-warning">{MAIL_STATUS.FAILED}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav className="pagination" aria-label="Pagination">
              <button
                type="button"
                className="button-secondary"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                Précédent
              </button>
              <span>
                Page {page} sur {pages}
              </span>
              <button
                type="button"
                className="button-secondary"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                Suivant
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export function DiscrepancyDetailPage() {
  const { id = '' } = useParams();
  const { data, error } = useApi(`/cash-discrepancies/${id}`, discrepancySchema);
  const [prefill, setPrefill] = useState<SanctionPrefill>();
  const [prefillError, setPrefillError] = useState<string>();

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;

  const loadPrefill = () => {
    setPrefillError(undefined);
    api(`/cash-discrepancies/${id}/sanction-prefill`, { schema: sanctionPrefillSchema })
      .then(setPrefill)
      .catch((caught: unknown) => {
        setPrefillError(errorMessage(caught));
      });
  };
  const rows: [string, string][] = [
    ['Magasin', `${data.store.gescode} – ${data.store.name}`],
    ['Date', formatDay(data.date)],
    [
      'Montant',
      `${formatEuros(data.amountCents)} (${data.amountCents < 0 ? 'manque' : 'excédent'})`,
    ],
    ['Motif', DISCREPANCY_REASON_LABELS[data.reason]],
    ['Commentaire', data.comment ?? '—'],
    [
      'Déclarant',
      data.declarantName
        ? `${data.declarantName}${data.declarantRole ? ` (${data.declarantRole})` : ''}${data.viaSharedAccount ? ', compte magasin' : ''}`
        : '—',
    ],
    ['Envoyé à', data.recipients.join(', ')],
    ['Copie', data.copies.join(', ') || '—'],
    ['Envoi', MAIL_STATUS[data.mailStatus]],
  ];
  return (
    <section aria-labelledby="titre-ecart-detail" className="page page-narrow">
      <FinanceNav />
      <p>
        <Link to="/finance/ecarts">← Tous les écarts</Link>
      </p>
      <h1 id="titre-ecart-detail">Écart {data.number}</h1>
      <div className="card">
        <dl className="definition-list">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="card">
        <h2>Documents</h2>
        <ul className="list">
          <li className="list-item row">
            <span>Récapitulatif PDF envoyé</span>
            <a
              className="button-secondary button-link"
              href={`/cash-discrepancies/${id}/files/summary`}
              target="_blank"
              rel="noopener"
            >
              Ouvrir
            </a>
          </li>
          {data.attachments.map((file) => (
            <li key={file.id} className="list-item row">
              <span>{file.fileName}</span>
              <a
                className="button-secondary button-link"
                href={`/cash-discrepancies/${id}/files/${file.id}`}
                target="_blank"
                rel="noopener"
              >
                Ouvrir
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="card">
        <h2>Suite RH</h2>
        <p className="muted">
          Pré-remplit une demande de sanction à partir de cet écart. Le formulaire RH arrive avec le
          module RH.
        </p>
        <button type="button" className="button-secondary" onClick={loadPrefill}>
          Créer une demande de sanction
        </button>
        {prefillError && <Alert tone="error">{prefillError}</Alert>}
        {prefill && (
          <Alert tone="info">
            Demande pré-remplie : faits du {formatDay(prefill.factsDate)} – {prefill.summary} Elle
            pourra être complétée et envoyée depuis le module RH.
          </Alert>
        )}
      </div>
    </section>
  );
}

function StatBars({ title, rows }: { title: string; rows: DiscrepancyStatRow[] }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <div className="card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="muted">Aucune donnée.</p>
      ) : (
        <ul className="bars">
          {rows.slice(0, 12).map((row) => (
            <li key={row.key}>
              <span className="bar-label">{row.label}</span>
              <span className="bar-track" aria-hidden="true">
                <span
                  className="bar-fill"
                  style={{ width: `${String((row.count / max) * 100)}%` }}
                />
              </span>
              <span className="bar-value">
                {row.count} · {formatEuros(row.totalCents)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DiscrepancyStatsPage() {
  const { params, panel } = useFilters();
  const { data, error } = useApi(
    `/cash-discrepancies-stats?${params.toString()}`,
    discrepancyStatsSchema,
  );
  return (
    <section aria-labelledby="titre-ecarts-stats" className="page">
      <FinanceNav />
      <div className="page-header">
        <h1 id="titre-ecarts-stats">Écarts de caisse – statistiques</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/cash-discrepancies-stats.pdf?${params.toString()}`}
            download
          >
            Rapport PDF
          </a>
          <a
            className="button-secondary button-link"
            href={`/exports/cash-discrepancies.xlsx?${params.toString()}`}
            download
          >
            Excel avec graphiques
          </a>
        </div>
      </div>
      {panel}
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <dl className="kpis">
            <div className="kpi">
              <dt>Écarts</dt>
              <dd>{data.count}</dd>
            </div>
            <div className="kpi">
              <dt>Montant cumulé</dt>
              <dd>{formatEuros(data.totalCents)}</dd>
            </div>
            <div className="kpi">
              <dt>Excédents</dt>
              <dd>{formatEuros(data.positiveCents)}</dd>
            </div>
            <div className="kpi">
              <dt>Manques</dt>
              <dd>{formatEuros(data.negativeCents)}</dd>
            </div>
          </dl>
          <div className="grid-2">
            <StatBars title="Par motif" rows={data.byReason} />
            <StatBars title="Par mois" rows={data.byMonth} />
            <StatBars title="Par magasin" rows={data.byStore} />
            <StatBars title="Par MR" rows={data.byManager} />
            <StatBars title="Par DR" rows={data.byDirector} />
          </div>
        </>
      )}
    </section>
  );
}
