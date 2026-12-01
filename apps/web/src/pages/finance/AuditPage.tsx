import {
  ACTION_PRIORITIES,
  ACTION_PRIORITY_LABELS,
  ACTION_STATUS_LABELS,
  ACTION_STATUSES,
  AUDIT_LEVEL_LABELS,
  centsToInput,
  computeAuditScore,
  financeAuditDetailSchema,
  formatBasisPoints,
  formatEuros,
  itemOutcome,
  parseEurosToCents,
  type ActionPriority,
  type ActionStatus,
  type AuditAnswer,
  type AuditAnswers,
  type AuditItem,
  type FinanceAuditDetail,
} from '@portail/shared';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Link, useParams } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { useAction } from '../interventions/useAction';
import { FinanceNav } from './FinanceNav';
import { formatDay, LEVEL_TONE, today } from './finance-utils';
import { useRecordRecent } from '../home/recent';

const EMPTY: AuditAnswer = { value: null, amountCents: null, comment: null };
const AUTOSAVE_MS = 800;

export function AuditPage() {
  const { id = '' } = useParams();
  const { data, error, reload } = useApi(`/finance-audits/${id}`, financeAuditDetailSchema);
  useRecordRecent(
    data && {
      type: 'audit',
      resourceId: id,
      label: `Audit ${data.number}`,
      link: `/finance/audits/${id}`,
    },
  );
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;
  return (
    <section aria-labelledby="titre-audit" className="page">
      <FinanceNav />
      <p>
        <Link to="/finance/audits">← Tous les audits</Link>
      </p>
      <div className="page-header">
        <h1 id="titre-audit">Audit {data.number}</h1>
        <a
          className="button-secondary button-link"
          href={`/finance-audits/${id}/report.pdf`}
          target="_blank"
          rel="noopener"
        >
          Rapport PDF
        </a>
      </div>
      <p className="muted">
        {data.store.gescode} – {data.store.name} · {formatDay(data.auditDate)} · {data.auditor} ·
        modèle « {data.modelName} » (version {data.modelVersion})
      </p>
      {data.canEdit ? (
        <AuditEditor detail={data} onValidated={reload} />
      ) : (
        <AuditResult detail={data} onChange={reload} />
      )}
    </section>
  );
}

// ─── Saisie ─────────────────────────────────────────────────────────────────────────────────────

function AuditEditor({
  detail,
  onValidated,
}: {
  detail: FinanceAuditDetail;
  onValidated: () => void;
}) {
  const [answers, setAnswers] = useState<AuditAnswers>(detail.answers);
  const [comment, setComment] = useState(detail.generalComment ?? '');
  const [index, setIndex] = useState(0);
  const [saveState, setSaveState] = useState<string>();
  const [error, setError] = useState<ApiClientError | string>();
  const dirty = useRef<{ answers: AuditAnswers; generalComment: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const sections = detail.sections;
  const section = sections[index];
  const last = index === sections.length - 1;

  // Sauvegarde automatique du brouillon, regroupée pour ne pas appeler l'API à chaque frappe.
  useEffect(() => {
    if (!dirty.current) return;
    const pending = dirty.current;
    const timer = setTimeout(() => {
      dirty.current = null;
      setSaveState('Enregistrement…');
      api(`/finance-audits/${detail.id}/draft`, { method: 'PUT', body: pending })
        .then(() => {
          setSaveState(
            `Brouillon enregistré à ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`,
          );
        })
        .catch((caught: unknown) => {
          setSaveState(`Échec de l’enregistrement : ${errorMessage(caught)}`);
        });
    }, AUTOSAVE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [answers, comment, detail.id]);

  const update = (key: string, patch: Partial<AuditAnswer>) => {
    const next = { ...answers, [key]: { ...EMPTY, ...answers[key], ...patch } };
    setAnswers(next);
    dirty.current = { answers: next, generalComment: comment };
  };
  const preview = computeAuditScore(sections, answers, detail.thresholds);

  const goTo = (target: number) => {
    setIndex(target);
    heading.current?.focus();
  };

  const validate = async () => {
    setError(undefined);
    try {
      await api(`/finance-audits/${detail.id}/draft`, {
        method: 'PUT',
        body: { answers, generalComment: comment },
      });
      dirty.current = null;
      await api(`/finance-audits/${detail.id}/validate`, { method: 'POST', body: {} });
      onValidated();
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
    }
  };

  if (!section) return null;
  return (
    <div className="stack">
      <nav aria-label="Sections de l’audit" className="stage-chips">
        {sections.map((item, position) => {
          const answered = item.items.filter(
            (entry) => itemOutcome(entry, answers[entry.key]) !== 'MISSING',
          ).length;
          return (
            <button
              key={item.key}
              type="button"
              className="stage-chip"
              aria-current={position === index ? 'step' : undefined}
              aria-pressed={position === index}
              onClick={() => {
                goTo(position);
              }}
            >
              {position + 1}. {item.title} ({answered}/{item.items.length})
            </button>
          );
        })}
      </nav>
      <div className="card form">
        <h2 ref={heading} tabIndex={-1}>
          Section {index + 1} sur {sections.length} : {section.title}
        </h2>
        {section.items.map((item) => (
          <AuditItemField
            key={item.key}
            item={item}
            answer={answers[item.key] ?? EMPTY}
            onChange={(patch) => {
              update(item.key, patch);
            }}
          />
        ))}
        {last && (
          <div className="field">
            <label htmlFor="audit-commentaire">Commentaire général</label>
            <textarea
              id="audit-commentaire"
              rows={3}
              value={comment}
              onChange={(event) => {
                setComment(event.target.value);
                dirty.current = { answers, generalComment: event.target.value };
              }}
            />
          </div>
        )}
        <p role="status" className="muted">
          {saveState ?? 'Le brouillon est enregistré automatiquement.'}
        </p>
        <div className="actions">
          {index > 0 && (
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                goTo(index - 1);
              }}
            >
              Section précédente
            </button>
          )}
          {!last && (
            <button
              type="button"
              className="button-primary"
              onClick={() => {
                goTo(index + 1);
              }}
            >
              Section suivante
            </button>
          )}
        </div>
      </div>
      <div className="card">
        <h2>Résultat provisoire</h2>
        <p>
          Score {formatBasisPoints(preview.scoreBp)} ·{' '}
          {preview.level ? AUDIT_LEVEL_LABELS[preview.level] : '—'}
          {preview.criticalFailures.length > 0
            ? ` · ${String(preview.criticalFailures.length)} item(s) critique(s) non conforme(s)`
            : ''}
          {preview.missing > 0 ? ` · ${String(preview.missing)} sans réponse` : ''}
        </p>
        <p className="hint">
          Le score et le niveau définitifs sont calculés par le serveur à la validation.
        </p>
        {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
        {error instanceof ApiClientError && error.details.length > 0 && (
          <ul>
            {error.details.map((issue) => (
              <li key={issue.path}>{issue.message}</li>
            ))}
          </ul>
        )}
        <button type="button" className="button-primary" onClick={() => void validate()}>
          Valider l’audit
        </button>
      </div>
    </div>
  );
}

function AuditItemField({
  item,
  answer,
  onChange,
}: {
  item: AuditItem;
  answer: AuditAnswer;
  onChange: (patch: Partial<AuditAnswer>) => void;
}) {
  const name = `item-${item.key}`;
  const [amount, setAmount] = useState(centsToInput(answer.amountCents));
  const [amountError, setAmountError] = useState<string>();
  const choices: [string, string][] =
    item.type === 'COMPLIANCE'
      ? [
          ['COMPLIANT', 'Conforme'],
          ['NON_COMPLIANT', 'Non conforme'],
          ['NA', 'N/A'],
        ]
      : item.type === 'YES_NO'
        ? [
            ['YES', 'Oui'],
            ['NO', 'Non'],
          ]
        : item.options.map((option) => [option, option]);
  return (
    <fieldset className="fieldset audit-item">
      <legend>
        {item.label}
        {item.critical && <span className="badge badge-warning"> Critique</span>}
      </legend>
      {item.help && <p className="hint">{item.help}</p>}
      {(item.type === 'COMPLIANCE' || item.type === 'YES_NO' || item.type === 'CHOICE') && (
        <div className="choice-row">
          {choices.map(([value, label]) => (
            <label key={value} className="choice">
              <input
                type="radio"
                name={name}
                checked={answer.value === value}
                onChange={() => {
                  onChange({ value });
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}
      {item.type === 'AMOUNT' && (
        <div className="field">
          <label htmlFor={`${name}-montant`}>
            Montant (€)
            {item.expectedCents !== null ? ` – attendu ${formatEuros(item.expectedCents)}` : ''}
          </label>
          <input
            id={`${name}-montant`}
            inputMode="decimal"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              const cents = parseEurosToCents(event.target.value);
              if (cents === undefined) setAmountError('Montant invalide (deux décimales au plus).');
              else {
                setAmountError(undefined);
                onChange({ amountCents: cents });
              }
            }}
          />
          {amountError && <p className="field-error">{amountError}</p>}
        </div>
      )}
      {item.type === 'TEXT' && (
        <div className="field">
          <label htmlFor={`${name}-texte`}>Réponse</label>
          <textarea
            id={`${name}-texte`}
            rows={2}
            value={answer.value ?? ''}
            onChange={(event) => {
              onChange({ value: event.target.value });
            }}
          />
        </div>
      )}
      {item.type !== 'TEXT' && (
        <div className="field">
          <label htmlFor={`${name}-commentaire`}>Commentaire (facultatif)</label>
          <input
            id={`${name}-commentaire`}
            value={answer.comment ?? ''}
            onChange={(event) => {
              onChange({ comment: event.target.value });
            }}
          />
        </div>
      )}
    </fieldset>
  );
}

// ─── Résultat ───────────────────────────────────────────────────────────────────────────────────

function answerLabel(item: AuditItem, answer: AuditAnswer | undefined): string {
  if (!answer) return '—';
  if (item.type === 'AMOUNT') return formatEuros(answer.amountCents);
  const labels: Record<string, string> = {
    COMPLIANT: 'Conforme',
    NON_COMPLIANT: 'Non conforme',
    NA: 'N/A',
    YES: 'Oui',
    NO: 'Non',
  };
  return answer.value ? (labels[answer.value] ?? answer.value) : '—';
}

function AuditResult({ detail, onChange }: { detail: FinanceAuditDetail; onChange: () => void }) {
  const { hasPermission, session } = useAuth();
  const canManage = hasPermission('finance.audit.create') && session?.user.kind !== 'STORE_ACCOUNT';
  return (
    <div className="stack">
      {detail.status === 'DRAFT' ? (
        <Alert tone="info">Audit en cours de saisie par {detail.auditor}.</Alert>
      ) : (
        <dl className="kpis">
          <div className="kpi">
            <dt>Score</dt>
            <dd>{formatBasisPoints(detail.scoreBp)}</dd>
          </div>
          <div className="kpi">
            <dt>Niveau</dt>
            <dd>
              {detail.level ? (
                <span className={`badge badge-large ${LEVEL_TONE[detail.level]}`}>
                  {AUDIT_LEVEL_LABELS[detail.level]}
                </span>
              ) : (
                '—'
              )}
            </dd>
          </div>
          <div className="kpi">
            <dt>Conformes / non conformes</dt>
            <dd>
              {detail.compliant} / {detail.nonCompliant}
            </dd>
          </div>
        </dl>
      )}
      {detail.criticalItems.length > 0 && (
        <Alert tone="error">
          Item(s) critique(s) non conforme(s) : le niveau « Satisfaisant » ne peut pas être atteint.
        </Alert>
      )}
      {detail.generalComment && (
        <div className="card">
          <h2>Commentaire général</h2>
          <p>{detail.generalComment}</p>
        </div>
      )}
      {detail.sections.map((section) => (
        <div key={section.key} className="card">
          <h2>{section.title}</h2>
          <ul className="list">
            {section.items.map((item) => {
              const answer = detail.answers[item.key];
              const outcome = itemOutcome(item, answer);
              return (
                <li key={item.key} className="list-item row">
                  <span>
                    {item.label}
                    {item.critical && <span className="badge badge-warning"> Critique</span>}
                    {answer?.comment && <span className="muted block">{answer.comment}</span>}
                  </span>
                  <span
                    className={`badge ${outcome === 'NON_COMPLIANT' ? 'badge-danger' : outcome === 'COMPLIANT' ? 'tone-done' : 'badge-muted'}`}
                  >
                    {answerLabel(item, answer)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {detail.actionPlans && (
        <ActionPlans detail={detail} canManage={canManage} onChange={onChange} />
      )}
    </div>
  );
}

function ActionPlans({
  detail,
  canManage,
  onChange,
}: {
  detail: FinanceAuditDetail;
  canManage: boolean;
  onChange: () => void;
}) {
  const [action, setAction] = useState('');
  const [priority, setPriority] = useState<ActionPriority>('MEDIUM');
  const [dueDate, setDueDate] = useState(today());
  const [owner, setOwner] = useState('');
  const { run, busy, message } = useAction(onChange);
  const plans = detail.actionPlans ?? [];
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(
      () =>
        api(`/finance-audits/${detail.id}/action-plans`, {
          method: 'POST',
          body: { action, priority, dueDate, owner },
        }),
      () => {
        setAction('');
        setOwner('');
      },
    );
  };
  return (
    <div className="card">
      <h2>Plans d’action</h2>
      {message && <Alert tone="error">{message}</Alert>}
      {plans.length === 0 && <p className="muted">Aucun plan d’action.</p>}
      <ul className="list" aria-label="Plans d’action">
        {plans.map((plan) => (
          <li key={plan.id} className="list-item row">
            <span>
              {plan.action}
              <span className="muted block">
                {plan.owner} · {ACTION_PRIORITY_LABELS[plan.priority]} · échéance{' '}
                {formatDay(plan.dueDate)}
              </span>
              {plan.overdue && <span className="badge badge-danger">En retard</span>}
            </span>
            {canManage ? (
              <label className="inline-field">
                <span className="visually-hidden">Statut de « {plan.action} »</span>
                <select
                  value={plan.status}
                  disabled={busy}
                  onChange={(event) => {
                    const status = event.target.value as ActionStatus;
                    void run(() =>
                      api(`/finance-audits/${detail.id}/action-plans/${plan.id}`, {
                        method: 'PATCH',
                        body: { status },
                      }),
                    );
                  }}
                >
                  {ACTION_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {ACTION_STATUS_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="badge badge-muted">{ACTION_STATUS_LABELS[plan.status]}</span>
            )}
          </li>
        ))}
      </ul>
      {canManage && (
        <form className="form" onSubmit={submit} noValidate>
          <h3>Nouveau plan d’action</h3>
          <div className="field">
            <label htmlFor="plan-action">Action</label>
            <textarea
              id="plan-action"
              rows={2}
              value={action}
              onChange={(event) => {
                setAction(event.target.value);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="plan-priorite">Priorité</label>
            <select
              id="plan-priorite"
              value={priority}
              onChange={(event) => {
                setPriority(event.target.value as ActionPriority);
              }}
            >
              {ACTION_PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {ACTION_PRIORITY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="plan-echeance">Échéance</label>
            <input
              id="plan-echeance"
              type="date"
              value={dueDate}
              onChange={(event) => {
                setDueDate(event.target.value);
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="plan-responsable">Responsable</label>
            <input
              id="plan-responsable"
              value={owner}
              onChange={(event) => {
                setOwner(event.target.value);
              }}
            />
          </div>
          <button type="submit" className="button-primary" disabled={busy}>
            Ajouter le plan d’action
          </button>
        </form>
      )}
    </div>
  );
}
