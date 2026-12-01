import {
  centsToInput,
  formatEuros,
  HYGIENE_LEVEL_LABELS,
  HYGIENE_LEVELS,
  LEGAL_KIND_LABELS,
  LEGAL_KINDS,
  legalAnalyticsSchema,
  legalDetailSchema,
  legalEventsResponseSchema,
  legalListResponseSchema,
  legalStatusLabel,
  legalStoreCaseSchema,
  legalSummarySchema,
  parseEurosToCents,
  type LegalDetail,
  type LegalEvent,
  type LegalKind,
  type LegalStatus,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { declarantQuery, EMPTY_DECLARANT } from '../../components/declarant';
import { formatDay } from '../finance/finance-utils';
import { formatDateTime } from '../interventions/labels';
import { useAction } from '../interventions/useAction';
import { LegalNav } from './LegalNav';
import { useRecordRecent } from '../home/recent';

function statusTone(status: LegalStatus): string {
  if (status === 'DECLARED') return 'tone-pending';
  if (status === 'CLOSED' || status === 'COMPENSATED') return 'tone-done';
  if (status === 'DEDUCTIBLE_NO_ACTION') return 'tone-stopped';
  return 'tone-progress';
}

function Timeline({
  title,
  events,
  kind,
}: {
  title: string;
  events: LegalEvent[];
  kind: LegalKind;
}) {
  return (
    <div className="card">
      <h2>{title}</h2>
      {events.length === 0 && <p className="muted">Aucun événement.</p>}
      <ol className="timeline">
        {[...events].reverse().map((event) => (
          <li key={event.id} className="timeline-item">
            <p className="timeline-meta">
              <strong>{event.declarantName ?? event.authorLabel}</strong>
              {event.declarantRole ? ` (${event.declarantRole})` : ''} ·{' '}
              {formatDateTime(event.createdAt)}
            </p>
            {event.status && (
              <p className="timeline-title">{legalStatusLabel(kind, event.status)}</p>
            )}
            {event.text && <p className="timeline-text">{event.text}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Suivi des déclarations (siège juridique, direction, administrateur ; MR/DR en lecture). */
export function LegalCasesPage() {
  const [kind, setKind] = useState<LegalKind | ''>('');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState('createdAt:desc');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({
    page: String(page),
    pageSize: '30',
    sort: sort.split(':')[0] ?? 'createdAt',
    order: sort.split(':')[1] ?? 'desc',
  });
  const filters = new URLSearchParams();
  if (kind) filters.set('kind', kind);
  if (q.trim()) filters.set('q', q.trim());
  if (from) filters.set('from', from);
  if (to) filters.set('to', to);
  for (const [key, value] of filters) params.set(key, value);
  const { data, error } = useApi(`/legal/cases?${params.toString()}`, legalListResponseSchema);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <section aria-labelledby="titre-dossiers" className="page">
      <LegalNav />
      <div className="page-header">
        <h1 id="titre-dossiers">Déclarations juridiques</h1>
        <a
          className="button-secondary button-link"
          href={`/exports/legal-cases.xlsx?${filters.toString()}`}
          download
        >
          Exporter
        </a>
      </div>
      <div className="filters card">
        <div className="field">
          <label htmlFor="jur-type">Type</label>
          <select
            id="jur-type"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as LegalKind | '');
              setPage(1);
            }}
          >
            <option value="">Tous</option>
            {LEGAL_KINDS.map((value) => (
              <option key={value} value={value}>
                {LEGAL_KIND_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="jur-q">Rechercher</label>
          <input
            id="jur-q"
            type="search"
            placeholder="Numéro, magasin"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="jur-du">Du</label>
          <input
            id="jur-du"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="jur-au">Au</label>
          <input
            id="jur-au"
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="jur-tri">Trier par</label>
          <select
            id="jur-tri"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
            }}
          >
            <option value="createdAt:desc">Plus récentes</option>
            <option value="eventDate:desc">Date des faits</option>
            <option value="number:asc">Numéro</option>
            <option value="store:asc">Magasin</option>
            <option value="status:asc">Statut</option>
          </select>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <p className="muted">{data.total} déclaration(s)</p>
          <ul className="list" aria-label="Déclarations">
            {data.items.map((item) => (
              <li key={item.id} className="list-item">
                <Link className="list-link" to={`/juridique/dossiers/${item.id}`}>
                  <span className="list-title">
                    {item.number} – {item.store.gescode} {item.store.name}
                  </span>
                  <span className="list-meta">
                    {item.subtype} · {formatDay(item.eventDate)}
                  </span>
                  <span className="badges">
                    <span className={`badge ${statusTone(item.status)}`}>{item.statusLabel}</span>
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

export function LegalCasePage() {
  const { id = '' } = useParams();
  const detail = useApi(`/legal/cases/${id}`, legalDetailSchema);
  useRecordRecent(
    detail.data && {
      type: 'legal',
      resourceId: id,
      label: `Dossier ${detail.data.number}`,
      link: `/juridique/dossiers/${id}`,
    },
  );
  const visible = useApi(`/legal/cases/${id}/events`, legalEventsResponseSchema);
  const internal = useApi(
    detail.data?.canEdit ? `/legal/cases/${id}/internal-events` : null,
    legalEventsResponseSchema,
  );
  const reload = () => {
    detail.reload();
    visible.reload();
    internal.reload();
  };
  if (detail.error) return <Alert tone="error">{detail.error}</Alert>;
  const data = detail.data;
  if (!data) return <p className="muted">Chargement…</p>;
  const rows: [string, string][] = [
    ['Magasin', `${data.store.gescode} – ${data.store.name}`],
    ['Type', LEGAL_KIND_LABELS[data.kind]],
    ['Date', formatDay(data.eventDate)],
    ...data.fields.map((field): [string, string] => [field.label, field.value]),
    [
      'Déclaré par',
      data.declarantName
        ? `${data.declarantName}${data.declarantRole ? ` (${data.declarantRole})` : ''}${data.viaSharedAccount ? ', compte magasin' : ''}`
        : '—',
    ],
  ];
  if (data.kind === 'CLAIM') {
    rows.push(
      ['Référence assureur', data.insurerReference ?? '—'],
      ['Constat d’huissier', data.bailiffReport ? 'Oui' : 'Non'],
      ['Indemnisation', formatEuros(data.compensationCents)],
    );
    if (data.deductibleCents !== undefined)
      rows.push(['Franchise', formatEuros(data.deductibleCents)]);
  }
  if (data.closureReason) rows.push(['Motif', data.closureReason]);
  return (
    <section aria-labelledby="titre-dossier-jur" className="page">
      <LegalNav />
      <p>
        <Link to="/juridique/dossiers">← Toutes les déclarations</Link>
      </p>
      <div className="page-header">
        <h1 id="titre-dossier-jur">Dossier {data.number}</h1>
        <span className={`badge badge-large ${statusTone(data.status)}`}>{data.statusLabel}</span>
      </div>
      <div className="detail-grid">
        <div className="detail-main">
          <div className="card">
            <dl className="definition-list">
              {rows.map(([title, value]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          {data.attachments.length > 0 && (
            <div className="card">
              <h2>Pièces jointes</h2>
              <ul className="list">
                {data.attachments.map((file) => (
                  <li key={file.id} className="list-item row">
                    <span>{file.fileName}</span>
                    <a
                      className="button-secondary button-link"
                      href={`/legal/cases/${id}/attachments/${file.id}`}
                      target="_blank"
                      rel="noopener"
                    >
                      Ouvrir
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {visible.data && (
            <Timeline
              title="Suivi visible du magasin"
              events={visible.data.items}
              kind={data.kind}
            />
          )}
          {internal.data && (
            <Timeline title="Chronologie interne" events={internal.data.items} kind={data.kind} />
          )}
        </div>
        {data.canEdit && (
          <aside className="detail-side" aria-label="Traitement juridique">
            <Treatment detail={data} onDone={reload} />
          </aside>
        )}
      </div>
    </section>
  );
}

function Treatment({ detail, onDone }: { detail: LegalDetail; onDone: () => void }) {
  const [status, setStatus] = useState<LegalStatus | ''>(detail.allowedStatuses[0] ?? '');
  const [reason, setReason] = useState('');
  const [storeMessage, setStoreMessage] = useState('');
  const [note, setNote] = useState('');
  const [insurer, setInsurer] = useState(detail.insurerReference ?? '');
  const [compensation, setCompensation] = useState(centsToInput(detail.compensationCents));
  const [deductible, setDeductible] = useState(centsToInput(detail.deductibleCents));
  const [bailiff, setBailiff] = useState(detail.bailiffReport);
  const [level, setLevel] = useState<(typeof HYGIENE_LEVELS)[number]>('NOT_ANNOUNCED');
  const [localError, setLocalError] = useState<string>();
  const step = useAction(onDone);
  const update = useAction(onDone);
  const notes = useAction(onDone);
  const closed = detail.status === 'CLOSED';

  const changeStatus = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!status) return;
    void step.run(
      () =>
        api(`/legal/cases/${detail.id}/status`, {
          method: 'POST',
          body: { status, reason, storeMessage },
        }),
      () => {
        setReason('');
        setStoreMessage('');
      },
    );
  };
  const saveFollowUp = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body: Record<string, unknown> = {};
    if (detail.kind === 'CLAIM') {
      const comp = parseEurosToCents(compensation);
      const ded = parseEurosToCents(deductible);
      if (comp === undefined || ded === undefined || (comp ?? 0) < 0 || (ded ?? 0) < 0) {
        setLocalError('Montants invalides (positifs, deux décimales au plus).');
        return;
      }
      Object.assign(body, {
        insurerReference: insurer,
        compensationCents: comp,
        deductibleCents: ded,
        bailiffReport: bailiff,
      });
    } else if (detail.kind === 'HYGIENE') {
      Object.assign(body, { announcedLevel: level });
    } else {
      body.insurerReference = insurer;
    }
    setLocalError(undefined);
    void update.run(() => api(`/legal/cases/${detail.id}`, { method: 'PATCH', body }));
  };

  return (
    <div className="stack">
      {detail.allowedStatuses.length > 0 && (
        <form className="card form" onSubmit={changeStatus} noValidate>
          <h2>Changer le statut</h2>
          {step.message && <Alert tone="error">{step.message}</Alert>}
          <div className="field">
            <label htmlFor="jur-statut">Nouveau statut</label>
            <select
              id="jur-statut"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as LegalStatus);
              }}
            >
              {detail.allowedStatuses.map((value) => (
                <option key={value} value={value}>
                  {legalStatusLabel(detail.kind, value)}
                </option>
              ))}
            </select>
          </div>
          {status === 'DEDUCTIBLE_NO_ACTION' && (
            <div className="field">
              <label htmlFor="jur-motif">Motif (obligatoire, interne)</label>
              <textarea
                id="jur-motif"
                rows={2}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                }}
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="jur-message">Message au magasin (facultatif)</label>
            <textarea
              id="jur-message"
              rows={2}
              value={storeMessage}
              onChange={(event) => {
                setStoreMessage(event.target.value);
              }}
            />
          </div>
          <button type="submit" className="button-primary" disabled={step.busy}>
            Enregistrer le statut
          </button>
        </form>
      )}
      {!closed && (
        <form className="card form" onSubmit={saveFollowUp} noValidate>
          <h2>Suivi</h2>
          {(localError ?? update.message) && (
            <Alert tone="error">{localError ?? update.message}</Alert>
          )}
          {detail.kind !== 'HYGIENE' && (
            <div className="field">
              <label htmlFor="jur-assureur">Référence assureur</label>
              <input
                id="jur-assureur"
                value={insurer}
                onChange={(event) => {
                  setInsurer(event.target.value);
                }}
              />
            </div>
          )}
          {detail.kind === 'CLAIM' && (
            <>
              <div className="field">
                <label htmlFor="jur-indemnisation">Montant indemnisé (€)</label>
                <input
                  id="jur-indemnisation"
                  inputMode="decimal"
                  value={compensation}
                  onChange={(event) => {
                    setCompensation(event.target.value);
                  }}
                />
              </div>
              <div className="field">
                <label htmlFor="jur-franchise">Franchise (€)</label>
                <input
                  id="jur-franchise"
                  inputMode="decimal"
                  value={deductible}
                  onChange={(event) => {
                    setDeductible(event.target.value);
                  }}
                />
              </div>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={bailiff}
                  onChange={(event) => {
                    setBailiff(event.target.checked);
                  }}
                />
                <span>Constat d’huissier réalisé</span>
              </label>
            </>
          )}
          {detail.kind === 'HYGIENE' && (
            <div className="field">
              <label htmlFor="jur-niveau-maj">Niveau d’hygiène</label>
              <select
                id="jur-niveau-maj"
                value={level}
                onChange={(event) => {
                  setLevel(event.target.value as typeof level);
                }}
              >
                {HYGIENE_LEVELS.map((value) => (
                  <option key={value} value={value}>
                    {HYGIENE_LEVEL_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button type="submit" className="button-secondary" disabled={update.busy}>
            Enregistrer le suivi
          </button>
        </form>
      )}
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          void notes.run(
            () => api(`/legal/cases/${detail.id}/notes`, { method: 'POST', body: { text: note } }),
            () => {
              setNote('');
            },
          );
        }}
        noValidate
      >
        <h2>Note interne</h2>
        {notes.message && <Alert tone="error">{notes.message}</Alert>}
        <div className="field">
          <label htmlFor="jur-note">Note (jamais visible du magasin)</label>
          <textarea
            id="jur-note"
            rows={2}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-secondary" disabled={notes.busy}>
          Ajouter la note
        </button>
      </form>
    </div>
  );
}

const ownListSchema = z.object({ items: z.array(legalSummarySchema) });

/** Vue magasin (E3) : ses déclarations et leur statut. */
export function MyLegalCasesPage() {
  const { data, error } = useApi('/legal/my-cases', ownListSchema);
  return (
    <section aria-labelledby="titre-mes-declarations" className="page">
      <LegalNav />
      <div className="page-header">
        <h1 id="titre-mes-declarations">Mes déclarations</h1>
        <Link className="button-primary button-link" to="/juridique/declarer">
          Déclarer
        </Link>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucune déclaration.</p>}
      <ul className="list" aria-label="Mes déclarations">
        {data?.items.map((item) => (
          <li key={item.id} className="list-item">
            <Link className="list-link" to={`/juridique/mes-declarations/${item.id}`}>
              <span className="list-title">
                {item.number} – {item.subtype}
              </span>
              <span className="list-meta">{formatDay(item.eventDate)}</span>
              <span className="badges">
                <span className={`badge ${statusTone(item.status)}`}>{item.statusLabel}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MyLegalCasePage() {
  const { id = '' } = useParams();
  const { session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const location = useLocation();
  const created = (location.state as { created?: string } | null)?.created;
  const { data, error, reload } = useApi(`/legal/my-cases/${id}`, legalStoreCaseSchema);
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const { run, busy, message } = useAction(reload);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;
  return (
    <section aria-labelledby="titre-ma-declaration" className="page page-narrow">
      <LegalNav />
      {created && (
        <Alert tone="success">Déclaration {created} transmise au service juridique.</Alert>
      )}
      <div className="page-header">
        <h1 id="titre-ma-declaration">Déclaration {data.number}</h1>
        <span className={`badge badge-large ${statusTone(data.status)}`}>{data.statusLabel}</span>
      </div>
      <p className="muted">
        {data.subtype} · {formatDay(data.eventDate)}
      </p>
      {data.canUpload && (
        <div className="card form">
          <h2>Ajouter une pièce</h2>
          {message && <Alert tone="error">{message}</Alert>}
          {isStore && <DeclarantFields value={declarant} onChange={setDeclarant} />}
          <div className="field">
            <label htmlFor="jur-piece-ajout">Pièce (PDF ou photo)</label>
            <input
              id="jur-piece-ajout"
              type="file"
              accept="application/pdf,image/jpeg,image/png"
              capture="environment"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                const query = isStore ? `?${declarantQuery(declarant)}` : '';
                if (file)
                  void run(() =>
                    api(`/legal/cases/${id}/attachments${query}`, { method: 'POST', file }),
                  );
              }}
            />
          </div>
        </div>
      )}
      <Timeline title="Suivi" events={data.events} kind={data.kind} />
    </section>
  );
}

/** Analyses juridiques (siège juridique, direction, administrateur). */
export function LegalAnalyticsPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const { data, error } = useApi(`/legal/analytics?${params.toString()}`, legalAnalyticsSchema);
  const bars = (
    title: string,
    rows: { key: string; label: string; count: number }[],
    extra?: (key: string) => string,
  ) => {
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
              <span className="bar-value">
                {row.count}
                {extra ? ` · ${extra(row.key)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  };
  return (
    <section aria-labelledby="titre-analyses-jur" className="page">
      <LegalNav />
      <div className="page-header">
        <h1 id="titre-analyses-jur">Analyses juridiques</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/legal-analytics.pdf?${params.toString()}`}
            download
          >
            Rapport PDF
          </a>
          <a
            className="button-secondary button-link"
            href={`/exports/legal-analytics.xlsx?${params.toString()}`}
            download
          >
            Excel avec graphiques
          </a>
        </div>
      </div>
      <div className="filters card">
        <div className="field">
          <label htmlFor="ja-du">Du</label>
          <input
            id="ja-du"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="ja-au">Au</label>
          <input
            id="ja-au"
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
              <dt>Déclarations</dt>
              <dd>{data.count}</dd>
            </div>
            <div className="kpi">
              <dt>En cours</dt>
              <dd>{data.open}</dd>
            </div>
            <div className="kpi">
              <dt>Montants indemnisés</dt>
              <dd>{formatEuros(data.compensationCents)}</dd>
            </div>
            {data.deductibleCents !== undefined && (
              <div className="kpi">
                <dt>Franchises</dt>
                <dd>{formatEuros(data.deductibleCents)}</dd>
              </div>
            )}
          </dl>
          <div className="grid-2">
            {bars('Par type', data.byKind, (key) => {
              const days = data.byKind.find((row) => row.key === key)?.avgDaysToClose;
              return days === null || days === undefined
                ? 'délai —'
                : `délai moyen ${String(days)} j`;
            })}
            {bars('Sinistres par type', data.claimsByType, (key) =>
              formatEuros(data.claimsByType.find((row) => row.key === key)?.compensationCents),
            )}
            {bars('Niveaux d’hygiène annoncés', data.hygieneLevels)}
            {bars('Services de contrôle', data.hygieneAuthorities)}
          </div>
        </>
      )}
    </section>
  );
}
