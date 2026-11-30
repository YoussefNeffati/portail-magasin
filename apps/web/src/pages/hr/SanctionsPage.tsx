import {
  formatEuros,
  SANCTION_ACTION_LABELS,
  SANCTION_DECISION_LABELS,
  SANCTION_DECISIONS,
  SANCTION_STATUS_LABELS,
  SANCTION_STATUSES,
  sanctionDetailSchema,
  sanctionEventSchema,
  sanctionEventsResponseSchema,
  sanctionListResponseSchema,
  sanctionStatusItemSchema,
  type SanctionAction,
  type SanctionDecision,
  type SanctionDetail,
  type SanctionEvent,
  type SanctionStatus,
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
import { formatDay, today } from '../finance/finance-utils';
import { formatDateTime } from '../interventions/labels';
import { useAction } from '../interventions/useAction';
import { HrNav } from './HrNav';
import { sanctionTone, useMisconducts } from './hr-utils';

const statusListSchema = z.object({ items: z.array(sanctionStatusItemSchema) });
const statusDetailSchema = sanctionStatusItemSchema.extend({
  events: z.array(sanctionEventSchema),
  canReply: z.boolean(),
  canUpload: z.boolean(),
});

/** Suivi des demandes (RH, MR/DR) : la consultation est tracée par le serveur. */
export function SanctionsPage() {
  const { hasPermission } = useAuth();
  const { label } = useMisconducts();
  const [statuses, setStatuses] = useState<SanctionStatus[]>([]);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: '30' });
  if (statuses.length) params.set('statuses', statuses.join(','));
  if (q.trim()) params.set('q', q.trim());
  const { data, error } = useApi(`/hr/sanctions?${params.toString()}`, sanctionListResponseSchema);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <section aria-labelledby="titre-sanctions" className="page">
      <HrNav />
      <div className="page-header">
        <h1 id="titre-sanctions">Demandes de sanction</h1>
        {hasPermission('hr.sanction.create') && (
          <Link className="button-primary button-link" to="/rh/sanctions/nouvelle">
            Nouvelle demande
          </Link>
        )}
      </div>
      <div className="stage-chips" role="group" aria-label="Filtrer par stade">
        {SANCTION_STATUSES.map((status) => {
          const active = statuses.includes(status);
          return (
            <button
              key={status}
              type="button"
              className={`stage-chip ${sanctionTone(status)}`}
              aria-pressed={active}
              onClick={() => {
                setStatuses(
                  active ? statuses.filter((item) => item !== status) : [...statuses, status],
                );
                setPage(1);
              }}
            >
              {SANCTION_STATUS_LABELS[status]}
            </button>
          );
        })}
      </div>
      <div className="field">
        <label htmlFor="ds-recherche">Rechercher (numéro, magasin, nom)</label>
        <input
          id="ds-recherche"
          type="search"
          value={q}
          onChange={(event) => {
            setQ(event.target.value);
            setPage(1);
          }}
        />
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <p className="muted">{data.total} demande(s)</p>
          <ul className="list" aria-label="Demandes de sanction">
            {data.items.map((item) => (
              <li key={item.id} className="list-item">
                <Link className="list-link" to={`/rh/sanctions/${item.id}`}>
                  <span className="list-title">
                    {item.number} – {item.store.gescode} {item.store.name}
                  </span>
                  <span className="list-meta">
                    {item.employeeName} · {item.misconductCodes.map(label).join(', ')} · faits du{' '}
                    {formatDay(item.factsDate)}
                  </span>
                  <span className="badges">
                    <span className={`badge ${sanctionTone(item.status)}`}>
                      {SANCTION_STATUS_LABELS[item.status]}
                    </span>
                    {item.seriousMisconduct && (
                      <span className="badge badge-danger">Faute grave</span>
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

/** Dépôt et statut : la liste d'un compte magasin (docs/06, A8). */
export function SanctionStatusesPage() {
  const { data, error } = useApi('/hr/sanction-statuses', statusListSchema);
  return (
    <section aria-labelledby="titre-mes-demandes" className="page">
      <HrNav />
      <div className="page-header">
        <h1 id="titre-mes-demandes">Mes demandes de sanction</h1>
        <Link className="button-primary button-link" to="/rh/sanctions/nouvelle">
          Nouvelle demande
        </Link>
      </div>
      <p className="muted">
        Le magasin suit le statut de ses demandes ; le détail est traité par la RH.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucune demande.</p>}
      <ul className="list" aria-label="Mes demandes">
        {data?.items.map((item) => (
          <li key={item.id} className="list-item">
            <Link className="list-link" to={`/rh/sanctions/${item.id}`}>
              <span className="list-title">{item.number}</span>
              <span className="list-meta">Déposée le {formatDateTime(item.createdAt)}</span>
              <span className="badges">
                <span className={`badge ${sanctionTone(item.status)}`}>
                  {SANCTION_STATUS_LABELS[item.status]}
                </span>
                {item.awaitingReply && (
                  <span className="badge badge-warning">Réponse attendue</span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Fiche : détail (RH, MR/DR) ou statut seul (compte magasin), selon les droits. */
export function SanctionPage() {
  const { hasPermission } = useAuth();
  const { id = '' } = useParams();
  const location = useLocation();
  const created = (location.state as { created?: string } | null)?.created;
  const detailed = hasPermission('hr.sanction.view', 'hr.sanction.process');
  return (
    <section aria-labelledby="titre-dossier" className="page">
      <HrNav />
      {created && <Alert tone="success">Demande {created} envoyée à la RH.</Alert>}
      {detailed ? <SanctionDetailView id={id} /> : <SanctionStatusView id={id} />}
    </section>
  );
}

function Timeline({ title, events }: { title: string; events: SanctionEvent[] }) {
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
              <p className="timeline-title">{SANCTION_STATUS_LABELS[event.status]}</p>
            )}
            {event.text && <p className="timeline-text">{event.text}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function ReplyAndUpload({
  id,
  canReply,
  canUpload,
  onDone,
}: {
  id: string;
  canReply: boolean;
  canUpload: boolean;
  onDone: () => void;
}) {
  const { session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [text, setText] = useState('');
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const { run, busy, message, fieldError } = useAction(onDone);
  if (!canReply && !canUpload) return null;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(
      () =>
        api(`/hr/sanctions/${id}/reply`, {
          method: 'POST',
          body: { text, ...(isStore ? { declarant } : {}) },
        }),
      () => {
        setText('');
      },
    );
  };
  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h2>{canReply ? 'Répondre à la RH' : 'Compléter le dossier'}</h2>
      {message && <Alert tone="error">{message}</Alert>}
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
      {canReply && (
        <>
          <div className="field">
            <label htmlFor="ds-reponse">Réponse</label>
            <textarea
              id="ds-reponse"
              rows={3}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          </div>
          <button type="submit" className="button-primary" disabled={busy}>
            Envoyer la réponse
          </button>
        </>
      )}
      {canUpload && (
        <div className="field">
          <label htmlFor="ds-piece-ajout">Ajouter une pièce (PDF ou photo)</label>
          <input
            id="ds-piece-ajout"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              const query = isStore ? `?${declarantQuery(declarant)}` : '';
              if (file)
                void run(() =>
                  api(`/hr/sanctions/${id}/attachments${query}`, { method: 'POST', file }),
                );
            }}
          />
        </div>
      )}
    </form>
  );
}

function SanctionStatusView({ id }: { id: string }) {
  const { data, error, reload } = useApi(`/hr/sanction-statuses/${id}`, statusDetailSchema);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;
  return (
    <>
      <div className="page-header">
        <h1 id="titre-dossier">Demande {data.number}</h1>
        <span className={`badge badge-large ${sanctionTone(data.status)}`}>
          {SANCTION_STATUS_LABELS[data.status]}
        </span>
      </div>
      <p className="muted">
        Déposée le {formatDateTime(data.createdAt)}. Le détail du dossier est traité par la RH.
      </p>
      {data.canReply && <Alert tone="info">La RH attend une réponse de votre part.</Alert>}
      <ReplyAndUpload id={id} canReply={data.canReply} canUpload={data.canUpload} onDone={reload} />
      <Timeline title="Suivi" events={data.events} />
    </>
  );
}

const eventsSchema = sanctionEventsResponseSchema;

function SanctionDetailView({ id }: { id: string }) {
  const { hasPermission } = useAuth();
  const { label } = useMisconducts();
  const detail = useApi(`/hr/sanctions/${id}`, sanctionDetailSchema);
  const visible = useApi(`/hr/sanctions/${id}/events`, eventsSchema);
  const internal = useApi(
    hasPermission('hr.sanction.process') ? `/hr/sanctions/${id}/internal-events` : null,
    eventsSchema,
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
    [
      'Salarié',
      `${data.employee.firstName} ${data.employee.lastName} – ${data.employee.jobTitle}${data.employee.employeeNumber ? ` (matricule ${data.employee.employeeNumber})` : ''}`,
    ],
    ['Manquement(s)', data.misconductCodes.map(label).join(', ')],
    ['Faits', `du ${formatDay(data.factsDate)}, constatés le ${formatDay(data.findingDate)}`],
    ['Montant', data.amountCents === null ? '—' : formatEuros(data.amountCents)],
    ['Faute grave', data.seriousMisconduct ? 'Oui' : 'Non'],
    ['Description', data.description ?? '—'],
    [
      'Déposée par',
      data.declarantName
        ? `${data.declarantName}${data.declarantRole ? ` (${data.declarantRole})` : ''}${data.viaSharedAccount ? ', compte magasin' : ''}`
        : '—',
    ],
  ];
  if (data.convocationDate) rows.push(['Convocation', formatDay(data.convocationDate)]);
  if (data.interviewDate)
    rows.push([
      'Entretien',
      `${formatDay(data.interviewDate)}${data.interviewCompanion ? `, accompagné(e) de ${data.interviewCompanion}` : ''}`,
    ]);
  if (data.interviewSummary) rows.push(['Compte rendu', data.interviewSummary]);
  if (data.proposedSanction) rows.push(['Sanction proposée', data.proposedSanction]);
  if (data.decision)
    rows.push([
      'Décision',
      `${SANCTION_DECISION_LABELS[data.decision]}${data.decisionDetail ? ` – ${data.decisionDetail}` : ''}${data.notifiedAt ? `, notifiée le ${formatDay(data.notifiedAt)}` : ''}`,
    ]);
  if (data.closureReason) rows.push(['Motif du classement', data.closureReason]);
  return (
    <>
      <div className="page-header">
        <h1 id="titre-dossier">Demande {data.number}</h1>
        <span className={`badge badge-large ${sanctionTone(data.status)}`}>
          {SANCTION_STATUS_LABELS[data.status]}
        </span>
      </div>
      {data.anonymized && (
        <Alert tone="info">
          Dossier anonymisé (durée de conservation atteinte ou exercice des droits).
        </Alert>
      )}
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
                      href={`/hr/sanctions/${id}/attachments/${file.id}`}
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
          <ReplyAndUpload
            id={id}
            canReply={data.canReply}
            canUpload={data.canUpload}
            onDone={reload}
          />
          {visible.data && (
            <Timeline title="Suivi visible du magasin" events={visible.data.items} />
          )}
          {internal.data && (
            <Timeline title="Chronologie interne RH" events={internal.data.items} />
          )}
        </div>
        {data.allowedActions.length > 0 && (
          <aside className="detail-side" aria-label="Traitement RH">
            <Treatment detail={data} onDone={reload} />
          </aside>
        )}
      </div>
    </>
  );
}

function Treatment({ detail, onDone }: { detail: SanctionDetail; onDone: () => void }) {
  const [action, setAction] = useState<SanctionAction>(
    detail.allowedActions[0] ?? 'START_ANALYSIS',
  );
  const [form, setForm] = useState({
    message: '',
    convocationDate: today(),
    interviewDate: today(),
    interviewCompanion: '',
    interviewSummary: '',
    proposedSanction: '',
    decision: 'WARNING' as SanctionDecision,
    decisionDetail: '',
    notifiedAt: today(),
  });
  const [note, setNote] = useState('');
  const step = useAction(onDone);
  const noteAction = useAction(onDone);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => {
    setForm({ ...form, [key]: event.target.value });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body: Record<string, string> = { action };
    if (form.message) body.message = form.message;
    if (action === 'SEND_CONVOCATION') body.convocationDate = form.convocationDate;
    if (action === 'RECORD_INTERVIEW')
      Object.assign(body, {
        interviewDate: form.interviewDate,
        interviewCompanion: form.interviewCompanion,
        interviewSummary: form.interviewSummary,
        proposedSanction: form.proposedSanction,
      });
    if (action === 'NOTIFY_DECISION')
      Object.assign(body, {
        decision: form.decision,
        decisionDetail: form.decisionDetail,
        notifiedAt: form.notifiedAt,
      });
    void step.run(
      () => api(`/hr/sanctions/${detail.id}/transition`, { method: 'POST', body }),
      () => {
        setForm({ ...form, message: '' });
      },
    );
  };
  const messageLabel =
    action === 'REQUEST_INFO'
      ? 'Compléments demandés (visibles du déposant)'
      : action === 'CLOSE_NO_ACTION'
        ? 'Motif du classement (interne)'
        : 'Note interne (facultative)';
  return (
    <div className="stack">
      <form className="card form" onSubmit={submit} noValidate>
        <h2>Traitement RH</h2>
        {step.message && <Alert tone="error">{step.message}</Alert>}
        <div className="field">
          <label htmlFor="ds-action">Étape</label>
          <select
            id="ds-action"
            value={action}
            onChange={(event) => {
              setAction(event.target.value as SanctionAction);
            }}
          >
            {detail.allowedActions.map((value) => (
              <option key={value} value={value}>
                {SANCTION_ACTION_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        {action === 'SEND_CONVOCATION' && (
          <div className="field">
            <label htmlFor="ds-convocation">Date de la convocation</label>
            <input
              id="ds-convocation"
              type="date"
              value={form.convocationDate}
              onChange={set('convocationDate')}
            />
          </div>
        )}
        {action === 'RECORD_INTERVIEW' && (
          <>
            <div className="field">
              <label htmlFor="ds-entretien">Date de l’entretien</label>
              <input
                id="ds-entretien"
                type="date"
                value={form.interviewDate}
                onChange={set('interviewDate')}
              />
            </div>
            <div className="field">
              <label htmlFor="ds-accompagnant">Accompagnant(e) (facultatif)</label>
              <input
                id="ds-accompagnant"
                value={form.interviewCompanion}
                onChange={set('interviewCompanion')}
              />
            </div>
            <div className="field">
              <label htmlFor="ds-cr">Compte rendu de l’entretien</label>
              <textarea
                id="ds-cr"
                rows={5}
                value={form.interviewSummary}
                onChange={set('interviewSummary')}
              />
            </div>
            <div className="field">
              <label htmlFor="ds-proposee">Sanction proposée</label>
              <input
                id="ds-proposee"
                value={form.proposedSanction}
                onChange={set('proposedSanction')}
              />
            </div>
          </>
        )}
        {action === 'NOTIFY_DECISION' && (
          <>
            <div className="field">
              <label htmlFor="ds-decision">Décision</label>
              <select id="ds-decision" value={form.decision} onChange={set('decision')}>
                {SANCTION_DECISIONS.map((value) => (
                  <option key={value} value={value}>
                    {SANCTION_DECISION_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ds-precision">Précision</label>
              <input
                id="ds-precision"
                value={form.decisionDetail}
                onChange={set('decisionDetail')}
              />
            </div>
            <div className="field">
              <label htmlFor="ds-notifiee">Notifiée le</label>
              <input
                id="ds-notifiee"
                type="date"
                value={form.notifiedAt}
                onChange={set('notifiedAt')}
              />
            </div>
          </>
        )}
        <div className="field">
          <label htmlFor="ds-message">{messageLabel}</label>
          <textarea id="ds-message" rows={3} value={form.message} onChange={set('message')} />
        </div>
        <button type="submit" className="button-primary" disabled={step.busy}>
          Enregistrer l’étape
        </button>
      </form>
      <form
        className="card form"
        onSubmit={(event) => {
          event.preventDefault();
          void noteAction.run(
            () => api(`/hr/sanctions/${detail.id}/notes`, { method: 'POST', body: { text: note } }),
            () => {
              setNote('');
            },
          );
        }}
        noValidate
      >
        <h2>Note interne</h2>
        {noteAction.message && <Alert tone="error">{noteAction.message}</Alert>}
        <div className="field">
          <label htmlFor="ds-note">Note (jamais visible du magasin)</label>
          <textarea
            id="ds-note"
            rows={2}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-secondary" disabled={noteAction.busy}>
          Ajouter la note
        </button>
      </form>
    </div>
  );
}
