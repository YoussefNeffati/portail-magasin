import { auditListResponseSchema } from '@portail/shared';
import { useState } from 'react';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { formatDate } from './labels';

const OUTCOME_LABELS = { SUCCESS: 'Réussite', DENIED: 'Refus', FAILURE: 'Échec' } as const;

/** Consultation du journal d'audit (lecture seule ; la consultation est elle-même tracée). */
export function AuditPage() {
  const [actor, setActor] = useState('');
  const [action, setAction] = useState('');
  const [outcome, setOutcome] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: '50' });
  for (const [key, value] of Object.entries({ actor, action, outcome, from, to }))
    if (value) params.set(key, value);
  const { data, error } = useApi(`/admin/audit?${params.toString()}`, auditListResponseSchema);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filter =
    (setter: (value: string) => void) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setter(event.target.value);
      setPage(1);
    };

  return (
    <section aria-labelledby="titre-journal" className="page">
      <h1 id="titre-journal">Journal d’audit</h1>
      <form
        className="filters"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <div className="field">
          <label htmlFor="j-auteur">Auteur</label>
          <input id="j-auteur" value={actor} onChange={filter(setActor)} />
        </div>
        <div className="field">
          <label htmlFor="j-action">Action (début)</label>
          <input
            id="j-action"
            value={action}
            placeholder="auth., user."
            onChange={filter(setAction)}
          />
        </div>
        <div className="field">
          <label htmlFor="j-resultat">Résultat</label>
          <select id="j-resultat" value={outcome} onChange={filter(setOutcome)}>
            <option value="">Tous</option>
            {Object.entries(OUTCOME_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="j-du">Du</label>
          <input id="j-du" type="date" value={from} onChange={filter(setFrom)} />
        </div>
        <div className="field">
          <label htmlFor="j-au">Au</label>
          <input id="j-au" type="date" value={to} onChange={filter(setTo)} />
        </div>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <p className="muted" aria-live="polite">
            {data.total} entrée(s)
          </p>
          <ul className="list" aria-label="Entrées du journal">
            {data.items.map((entry) => (
              <li key={entry.id} className="list-item">
                <details>
                  <summary>
                    <span className="list-title">{entry.action}</span>
                    <span className={`badge ${entry.outcome === 'SUCCESS' ? '' : 'badge-warning'}`}>
                      {OUTCOME_LABELS[entry.outcome]}
                    </span>
                    <span className="list-meta">
                      {formatDate(entry.occurredAt)} · {entry.actorLabel ?? 'anonyme'}
                      {entry.resourceType
                        ? ` · ${entry.resourceType} ${entry.resourceId ?? ''}`
                        : ''}
                    </span>
                  </summary>
                  <dl className="details">
                    <dt>Adresse IP</dt>
                    <dd>{entry.ip ?? '—'}</dd>
                    <dt>Navigateur</dt>
                    <dd>{entry.userAgent ?? '—'}</dd>
                    {entry.before !== null && (
                      <>
                        <dt>Avant</dt>
                        <dd>
                          <pre>{JSON.stringify(entry.before, null, 2)}</pre>
                        </dd>
                      </>
                    )}
                    {entry.after !== null && (
                      <>
                        <dt>Après</dt>
                        <dd>
                          <pre>{JSON.stringify(entry.after, null, 2)}</pre>
                        </dd>
                      </>
                    )}
                    {entry.metadata !== null && (
                      <>
                        <dt>Détails</dt>
                        <dd>
                          <pre>{JSON.stringify(entry.metadata, null, 2)}</pre>
                        </dd>
                      </>
                    )}
                  </dl>
                </details>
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
