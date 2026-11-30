import {
  ACTION_PRIORITY_LABELS,
  AUDIT_LEVEL_LABELS,
  AUDIT_LEVELS,
  financeAuditListResponseSchema,
  financeAuditStatsSchema,
  formatBasisPoints,
  type AuditLevel,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { FinanceNav } from './FinanceNav';
import { formatDay, LEVEL_TONE, today } from './finance-utils';

/** Audits de magasin : liste (le magasin ne voit que ses audits validés), nouvel audit. */
export function AuditsPage() {
  const { hasPermission, session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [level, setLevel] = useState<AuditLevel | ''>('');
  const [status, setStatus] = useState<'' | 'DRAFT' | 'VALIDATED'>('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: '30' });
  if (level) params.set('level', level);
  if (status) params.set('status', status);
  const { data, error } = useApi(
    `/finance-audits?${params.toString()}`,
    financeAuditListResponseSchema,
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section aria-labelledby="titre-audits" className="page">
      <FinanceNav />
      <div className="page-header">
        <h1 id="titre-audits">Audits de magasin</h1>
        {!isStore && hasPermission('stats') && (
          <div className="actions">
            <Link className="button-secondary button-link" to="/finance/audits/statistiques">
              Statistiques
            </Link>
          </div>
        )}
      </div>
      {hasPermission('finance.audit.create') && <NewAudit />}
      {!isStore && (
        <div className="filters card">
          <div className="field">
            <label htmlFor="audit-niveau">Niveau</label>
            <select
              id="audit-niveau"
              value={level}
              onChange={(event) => {
                setLevel(event.target.value as AuditLevel | '');
                setPage(1);
              }}
            >
              <option value="">Tous</option>
              {AUDIT_LEVELS.map((value) => (
                <option key={value} value={value}>
                  {AUDIT_LEVEL_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="audit-statut">Statut</label>
            <select
              id="audit-statut"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as typeof status);
                setPage(1);
              }}
            >
              <option value="">Tous</option>
              <option value="DRAFT">Brouillons</option>
              <option value="VALIDATED">Validés</option>
            </select>
          </div>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucun audit.</p>}
      {data && (
        <ul className="list" aria-label="Audits">
          {data.items.map((item) => (
            <li key={item.id} className="list-item">
              <Link className="list-link" to={`/finance/audits/${item.id}`}>
                <span className="list-title">
                  {item.number} – {item.store.gescode} {item.store.name}
                </span>
                <span className="list-meta">
                  {formatDay(item.auditDate)} · {item.auditor}
                  {item.overdueActions ? ` · ${String(item.overdueActions)} plan(s) en retard` : ''}
                </span>
                <span className="badges">
                  {item.status === 'DRAFT' ? (
                    <span className="badge badge-muted">Brouillon</span>
                  ) : (
                    item.level && (
                      <span className={`badge ${LEVEL_TONE[item.level]}`}>
                        {AUDIT_LEVEL_LABELS[item.level]} · {formatBasisPoints(item.scoreBp)}
                      </span>
                    )
                  )}
                  {item.criticalFailures > 0 && (
                    <span className="badge badge-warning">{item.criticalFailures} critique(s)</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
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
    </section>
  );
}

function NewAudit() {
  const navigate = useNavigate();
  const [store, setStore] = useState<StoreOption>();
  const [date, setDate] = useState(today());
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!store) {
      setError('Choisissez le magasin audité.');
      return;
    }
    setBusy(true);
    setError(undefined);
    api('/finance-audits', {
      method: 'POST',
      body: { storeId: store.id, auditDate: date },
      schema: z.object({ id: z.string(), number: z.string() }),
    })
      .then((created) => navigate(`/finance/audits/${created.id}`))
      .catch((caught: unknown) => {
        setError(caught instanceof ApiClientError ? caught.message : errorMessage(caught));
        setBusy(false);
      });
  };
  return (
    <details className="card action-block">
      <summary>Nouvel audit</summary>
      <form className="form" onSubmit={submit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <StoreSelector
          label="Magasin audité"
          activeOnly
          onSelect={setStore}
          {...(store ? { hint: `Choisi : ${storeLabel(store)}` } : {})}
        />
        <div className="field">
          <label htmlFor="audit-date">Date de l’audit</label>
          <input
            id="audit-date"
            type="date"
            max={today()}
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-primary" disabled={busy}>
          Commencer l’audit
        </button>
      </form>
    </details>
  );
}

export function AuditStatsPage() {
  const [groupBy, setGroupBy] = useState<'banner' | 'manager' | 'director' | 'month'>('banner');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const params = new URLSearchParams({ groupBy });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const { data, error } = useApi(
    `/finance-audits-stats?${params.toString()}`,
    financeAuditStatsSchema,
  );
  const groupLabels = { banner: 'Enseigne', manager: 'MR', director: 'DR', month: 'Mois' } as const;

  return (
    <section aria-labelledby="titre-audits-stats" className="page">
      <FinanceNav />
      <div className="page-header">
        <h1 id="titre-audits-stats">Audits – statistiques</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/finance-audits-stats.pdf?${params.toString()}`}
            download
          >
            Rapport PDF
          </a>
          <a
            className="button-secondary button-link"
            href={`/exports/finance-audits.xlsx?${params.toString()}`}
            download
          >
            Excel avec graphiques
          </a>
        </div>
      </div>
      <div className="filters card">
        <div className="field">
          <label htmlFor="as-du">Du</label>
          <input
            id="as-du"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="as-au">Au</label>
          <input
            id="as-au"
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="as-groupe">Regrouper par</label>
          <select
            id="as-groupe"
            value={groupBy}
            onChange={(event) => {
              setGroupBy(event.target.value as typeof groupBy);
            }}
          >
            {Object.entries(groupLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <dl className="kpis">
            <div className="kpi">
              <dt>Audits validés</dt>
              <dd>{data.count}</dd>
            </div>
            <div className="kpi">
              <dt>Score moyen</dt>
              <dd>{formatBasisPoints(data.averageScoreBp)}</dd>
            </div>
            <div className="kpi">
              <dt>Plans d’action en retard</dt>
              <dd>{data.overdueActions.length}</dd>
            </div>
          </dl>
          <div className="grid-2">
            <div className="card">
              <h2>Par niveau</h2>
              <ul className="bars">
                {data.byLevel.map((row) => (
                  <li key={row.key}>
                    <span className="bar-label">{row.label}</span>
                    <span className="bar-track" aria-hidden="true">
                      <span
                        className="bar-fill"
                        style={{
                          width: `${String(data.count ? (row.count / data.count) * 100 : 0)}%`,
                        }}
                      />
                    </span>
                    <span className="bar-value">{row.count}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="card">
              <h2>Score moyen par {groupLabels[groupBy].toLowerCase()}</h2>
              <ul className="bars">
                {data.byGroup.map((row) => (
                  <li key={row.key}>
                    <span className="bar-label">{row.label}</span>
                    <span className="bar-track" aria-hidden="true">
                      <span
                        className="bar-fill"
                        style={{ width: `${String((row.averageScoreBp ?? 0) / 100)}%` }}
                      />
                    </span>
                    <span className="bar-value">
                      {formatBasisPoints(row.averageScoreBp)} ({row.count})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="card">
            <h2>Items les plus souvent non conformes</h2>
            {data.topNonCompliant.length === 0 && <p className="muted">Aucune non-conformité.</p>}
            <ol>
              {data.topNonCompliant.map((row) => (
                <li key={row.key}>
                  {row.label} – {row.count} audit(s){row.critical ? ' · critique' : ''}
                </li>
              ))}
            </ol>
          </div>
          <div className="card">
            <h2>Plans d’action en retard</h2>
            {data.overdueActions.length === 0 && <p className="muted">Aucun plan en retard.</p>}
            <ul className="list">
              {data.overdueActions.map((plan) => (
                <li key={plan.id} className="list-item row">
                  <span>
                    <Link to={`/finance/audits/${plan.auditId}`}>{plan.auditNumber}</Link> ·{' '}
                    {plan.store}
                    <span className="block">{plan.action}</span>
                    <span className="muted block">
                      {plan.owner} · {ACTION_PRIORITY_LABELS[plan.priority]} · échéance{' '}
                      {formatDay(plan.dueDate)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
