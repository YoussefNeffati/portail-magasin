import {
  attachmentSchema,
  CLOSED_STATUSES,
  formatEuros,
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_SERVICES,
  INTERVENTION_STATUS_LABELS,
  PRE_REQUEST_STATUSES,
  providerSchema,
  TREATMENT_STATUSES,
  type InterventionDetail,
  type InterventionService,
  type InterventionStatus,
} from '@portail/shared';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { centsToInput, formatDateTime, formatDay, parseEuros } from './labels';
import { useAction } from './useAction';
import { useInterventionSettings } from './useInterventionSettings';

interface Props {
  detail: InterventionDetail;
  onDone: () => void;
}

/** Actions du siège, regroupées par bloc repliable ; chaque bloc n'apparaît qu'avec la permission. */
export function HeadquartersActions({ detail, onDone }: Props) {
  const { hasPermission } = useAuth();
  const preRequest = PRE_REQUEST_STATUSES.includes(detail.status);
  const inTreatment = !preRequest && !CLOSED_STATUSES.includes(detail.status);
  const canEdit = hasPermission('di.edit');
  return (
    <div className="stack">
      {hasPermission('di.qualify') &&
        (detail.status === 'NEW' || detail.status === 'TO_CLARIFY') && (
          <Qualification detail={detail} onDone={onDone} />
        )}
      {hasPermission('di.comment') && <Comment detail={detail} onDone={onDone} />}
      {canEdit && inTreatment && <StatusChange detail={detail} onDone={onDone} />}
      {canEdit && inTreatment && <Treatment detail={detail} onDone={onDone} />}
      {canEdit && inTreatment && <WorkOrders detail={detail} onDone={onDone} />}
      {canEdit && <Quotes detail={detail} onDone={onDone} editable={inTreatment} />}
      {(canEdit || hasPermission('pay.1') || hasPermission('pay.2')) && (
        <Invoices detail={detail} onDone={onDone} editable={canEdit && !preRequest} />
      )}
      {canEdit && <Reminders detail={detail} onDone={onDone} />}
      {canEdit && <Upload detail={detail} onDone={onDone} />}
      {hasPermission('di.reassign') && !CLOSED_STATUSES.includes(detail.status) && (
        <Reassign detail={detail} onDone={onDone} />
      )}
    </div>
  );
}

function Block({
  title,
  open = false,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  // Ouverture choisie à l'affichage seulement : un rechargement ne replie pas le bloc en cours.
  const [initiallyOpen] = useState(open);
  return (
    <details className="card action-block" open={initiallyOpen}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function Qualification({ detail, onDone }: Props) {
  const [decision, setDecision] = useState<'ACCEPT' | 'CLARIFY' | 'REFUSE'>('ACCEPT');
  const [message, setMessage] = useState('');
  const { run, busy, message: error, fieldError } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(() =>
      api(`/interventions/${detail.id}/qualification`, {
        method: 'POST',
        body: { decision, message },
      }),
    );
  };
  const labels = {
    ACCEPT: 'Accepter',
    CLARIFY: 'Demander des précisions',
    REFUSE: 'Refuser',
  } as const;
  return (
    <Block title="Qualifier la demande" open>
      <form className="form" onSubmit={submit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <fieldset className="fieldset">
          <legend>Décision</legend>
          {(['ACCEPT', 'CLARIFY', 'REFUSE'] as const).map((value) => (
            <label key={value} className="checkbox">
              <input
                type="radio"
                name="decision"
                checked={decision === value}
                onChange={() => {
                  setDecision(value);
                }}
              />
              <span>{labels[value]}</span>
            </label>
          ))}
        </fieldset>
        {decision !== 'ACCEPT' && (
          <div className="field">
            <label htmlFor="di-motif">
              {decision === 'REFUSE' ? 'Motif du refus' : 'Question au magasin'}
            </label>
            <textarea
              id="di-motif"
              rows={2}
              value={message}
              onChange={(event) => {
                setMessage(event.target.value);
              }}
            />
            {fieldError('message') && <p className="field-error">{fieldError('message')}</p>}
          </div>
        )}
        <button type="submit" className="button-primary" disabled={busy}>
          Valider
        </button>
      </form>
    </Block>
  );
}

function Comment({ detail, onDone }: Props) {
  const [text, setText] = useState('');
  const [visible, setVisible] = useState(false);
  const { run, busy, message } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(
      () =>
        api(`/interventions/${detail.id}/comments`, {
          method: 'POST',
          body: { text, visibleToStore: visible },
        }),
      () => {
        setText('');
      },
    );
  };
  return (
    <Block title="Commenter">
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="di-commentaire-siege">Commentaire</label>
          <textarea
            id="di-commentaire-siege"
            rows={3}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={visible}
            onChange={(event) => {
              setVisible(event.target.checked);
            }}
          />
          <span>Visible du magasin (sinon interne au siège)</span>
        </label>
        <button type="submit" className="button-primary" disabled={busy}>
          Ajouter
        </button>
      </form>
    </Block>
  );
}

function StatusChange({ detail, onDone }: Props) {
  const [status, setStatus] = useState<InterventionStatus>(detail.status);
  const [note, setNote] = useState('');
  const [visible, setVisible] = useState(true);
  const { run, busy, message } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(
      () =>
        api(`/interventions/${detail.id}/status`, {
          method: 'POST',
          body: { status, note, visibleToStore: visible },
        }),
      () => {
        setNote('');
      },
    );
  };
  return (
    <Block title="Changer le stade" open>
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="di-stade">Stade</label>
          <select
            id="di-stade"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as InterventionStatus);
            }}
          >
            {TREATMENT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {INTERVENTION_STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="di-stade-note">Note (facultatif)</label>
          <textarea
            id="di-stade-note"
            rows={2}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={visible}
            onChange={(event) => {
              setVisible(event.target.checked);
            }}
          />
          <span>Visible du magasin</span>
        </label>
        <button
          type="submit"
          className="button-primary"
          disabled={busy || status === detail.status}
        >
          Enregistrer le stade
        </button>
      </form>
    </Block>
  );
}

const providersSchema = z.object({ items: z.array(providerSchema) });

function Treatment({ detail, onDone }: Props) {
  const providerService = detail.service === 'IT' ? 'IT' : 'TECHNICAL';
  const { data: providers } = useApi(
    `/providers?service=${providerService}&status=active`,
    providersSchema,
  );
  const [form, setForm] = useState({
    providerId: detail.provider?.id ?? '',
    deadline: detail.deadline ?? '',
    activity: detail.activity ?? '',
    amount: centsToInput(detail.amountExcludingTaxCents),
    startDate: detail.startDate ?? '',
    endDate: detail.endDate ?? '',
    qualityRating: detail.qualityRating ? String(detail.qualityRating) : '',
    hqComment: detail.hqComment ?? '',
  });
  const [amountError, setAmountError] = useState<string>();
  const { run, busy, message, fieldError } = useAction(onDone);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => {
    setForm({ ...form, [key]: event.target.value });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = parseEuros(form.amount);
    if (amount === undefined) {
      setAmountError('Montant invalide (exemple : 1250,50).');
      return;
    }
    setAmountError(undefined);
    void run(() =>
      api(`/interventions/${detail.id}/treatment`, {
        method: 'PATCH',
        body: {
          providerId: form.providerId || null,
          deadline: form.deadline || null,
          activity: form.activity,
          amountExcludingTaxCents: amount,
          startDate: form.startDate || null,
          endDate: form.endDate || null,
          qualityRating: form.qualityRating ? Number(form.qualityRating) : null,
          hqComment: form.hqComment,
        },
      }),
    );
  };
  return (
    <Block title="Suivi du traitement" open>
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="di-prestataire">Prestataire</label>
          <select id="di-prestataire" value={form.providerId} onChange={set('providerId')}>
            <option value="">Aucun</option>
            {providers?.items.map((provider) => (
              <option key={provider.id} value={provider.id}>
                {provider.name}
              </option>
            ))}
          </select>
          {fieldError('providerId') && <p className="field-error">{fieldError('providerId')}</p>}
        </div>
        <div className="field">
          <label htmlFor="di-echeance">Échéance</label>
          <input id="di-echeance" type="date" value={form.deadline} onChange={set('deadline')} />
        </div>
        <div className="field">
          <label htmlFor="di-activite">Activité</label>
          <input id="di-activite" value={form.activity} onChange={set('activity')} />
        </div>
        <div className="field">
          <label htmlFor="di-montant">Montant HT (€)</label>
          <input
            id="di-montant"
            inputMode="decimal"
            value={form.amount}
            onChange={set('amount')}
            aria-invalid={amountError ? true : undefined}
          />
          {amountError && <p className="field-error">{amountError}</p>}
        </div>
        <div className="field">
          <label htmlFor="di-debut">Début d’intervention</label>
          <input id="di-debut" type="date" value={form.startDate} onChange={set('startDate')} />
        </div>
        <div className="field">
          <label htmlFor="di-fin">Fin d’intervention</label>
          <input id="di-fin" type="date" value={form.endDate} onChange={set('endDate')} />
        </div>
        <div className="field">
          <label htmlFor="di-qualite">Qualité de l’intervention</label>
          <select id="di-qualite" value={form.qualityRating} onChange={set('qualityRating')}>
            <option value="">Non notée</option>
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={value}>
                {value} / 5
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="di-commentaire-interne">Commentaire du siège (interne)</label>
          <textarea
            id="di-commentaire-interne"
            rows={2}
            value={form.hqComment}
            onChange={set('hqComment')}
          />
        </div>
        <button type="submit" className="button-primary" disabled={busy}>
          Enregistrer le suivi
        </button>
      </form>
    </Block>
  );
}

function WorkOrders({ detail, onDone }: Props) {
  const [note, setNote] = useState('');
  const { run, busy, message } = useAction(onDone);
  const orders = detail.workOrders ?? [];
  const previewUrl = `/interventions/${detail.id}/work-order/preview${note.trim() ? `?${new URLSearchParams({ message: note.trim() }).toString()}` : ''}`;
  const statusLabel = {
    QUEUED: 'En file d’envoi',
    SENT: 'Envoyé',
    FAILED: 'Échec d’envoi',
  } as const;
  return (
    <Block title="Bon d’intervention" open={orders.length === 0 && detail.provider !== null}>
      <div className="form">
        {message && <Alert tone="error">{message}</Alert>}
        {!detail.provider && (
          <p className="muted">Choisissez d’abord le prestataire dans le suivi.</p>
        )}
        {orders.length > 0 && (
          <ul className="list" aria-label="Bons envoyés">
            {orders.map((order) => (
              <li key={order.id} className="list-item row">
                <span>
                  {order.provider} · {order.recipients.join(', ')} ·{' '}
                  {formatDateTime(order.createdAt)}
                  <span
                    className={`badge ${order.status === 'FAILED' ? 'badge-danger' : order.status === 'SENT' ? 'tone-done' : 'badge-muted'}`}
                  >
                    {' '}
                    {statusLabel[order.status]}
                  </span>
                  {order.lastError && <span className="field-error block">{order.lastError}</span>}
                </span>
                {order.status !== 'SENT' && (
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        api(`/interventions/${detail.id}/work-orders/${order.id}/retry`, {
                          method: 'POST',
                        }),
                      )
                    }
                  >
                    Renvoyer
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {detail.provider && (
          <>
            <div className="field">
              <label htmlFor="di-bon-message">Message ajouté au bon (facultatif)</label>
              <textarea
                id="di-bon-message"
                rows={2}
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                }}
              />
            </div>
            <div className="actions">
              <a
                className="button-secondary button-link"
                href={previewUrl}
                target="_blank"
                rel="noopener"
              >
                Aperçu du bon
              </a>
              <button
                type="button"
                className="button-primary"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    api(`/interventions/${detail.id}/work-orders`, {
                      method: 'POST',
                      body: { message: note },
                    }),
                  )
                }
              >
                Envoyer le bon à {detail.provider.name}
              </button>
            </div>
          </>
        )}
      </div>
    </Block>
  );
}

/** Dépose d'abord le fichier (devis, facture), puis renvoie son identifiant pour l'enregistrement. */
async function uploadFile(requestId: string, kind: 'QUOTE' | 'INVOICE', file: File | undefined) {
  if (!file) return undefined;
  const attachment = await api(
    `/interventions/${requestId}/attachments?kind=${kind}&visibleToStore=false`,
    {
      method: 'POST',
      file,
      schema: attachmentSchema,
    },
  );
  return attachment.id;
}

function AmountForm({
  idPrefix,
  dateLabel,
  submitLabel,
  onSubmit,
  busy,
}: {
  idPrefix: string;
  dateLabel: string;
  submitLabel: string;
  busy: boolean;
  onSubmit: (value: {
    reference: string;
    amountCents: number;
    date: string;
    file: File | undefined;
  }) => Promise<boolean>;
}) {
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [file, setFile] = useState<File>();
  const [error, setError] = useState<string>();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cents = parseEuros(amount);
    if (cents === undefined || cents === null || !reference.trim()) {
      setError('Indiquez la référence et un montant valide (exemple : 1250,50).');
      return;
    }
    setError(undefined);
    void onSubmit({ reference, amountCents: cents, date, file }).then((ok) => {
      if (ok) {
        setReference('');
        setAmount('');
        setFile(undefined);
      }
    });
  };
  return (
    <form className="form" onSubmit={submit} noValidate>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="field">
        <label htmlFor={`${idPrefix}-ref`}>Référence</label>
        <input
          id={`${idPrefix}-ref`}
          value={reference}
          onChange={(event) => {
            setReference(event.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-montant`}>Montant HT (€)</label>
        <input
          id={`${idPrefix}-montant`}
          inputMode="decimal"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-date`}>{dateLabel}</label>
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={date}
          onChange={(event) => {
            setDate(event.target.value);
          }}
        />
      </div>
      <div className="field">
        <label htmlFor={`${idPrefix}-fichier`}>Fichier PDF (facultatif)</label>
        <input
          id={`${idPrefix}-fichier`}
          type="file"
          accept="application/pdf,image/*"
          onChange={(event) => {
            setFile(event.target.files?.[0]);
          }}
        />
      </div>
      <button type="submit" className="button-primary" disabled={busy}>
        {submitLabel}
      </button>
    </form>
  );
}

function Quotes({ detail, onDone, editable }: Props & { editable: boolean }) {
  const { run, busy, message } = useAction(onDone);
  const quotes = detail.quotes ?? [];
  const statusLabel = { PENDING: 'En attente', APPROVED: 'Validé', REJECTED: 'Refusé' } as const;
  if (!editable && quotes.length === 0) return null;
  return (
    <Block title={`Devis (${String(quotes.length)})`}>
      {message && <Alert tone="error">{message}</Alert>}
      <ul className="list" aria-label="Devis">
        {quotes.map((quote) => (
          <li key={quote.id} className="list-item row">
            <span>
              {quote.reference} · {formatEuros(quote.amountCents)} HT · reçu le{' '}
              {formatDay(quote.receivedAt)} · <strong>{statusLabel[quote.status]}</strong>
            </span>
            {quote.status === 'PENDING' && editable && (
              <span className="actions">
                <button
                  type="button"
                  className="button-secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      api(`/interventions/${detail.id}/quotes/${quote.id}/decision`, {
                        method: 'POST',
                        body: { decision: 'APPROVED' },
                      }),
                    )
                  }
                >
                  Valider
                </button>
                <button
                  type="button"
                  className="button-ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      api(`/interventions/${detail.id}/quotes/${quote.id}/decision`, {
                        method: 'POST',
                        body: { decision: 'REJECTED' },
                      }),
                    )
                  }
                >
                  Refuser
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {editable && (
        <AmountForm
          idPrefix="devis"
          dateLabel="Reçu le"
          submitLabel="Enregistrer le devis"
          busy={busy}
          onSubmit={({ reference, amountCents, date, file }) =>
            run(async () => {
              const attachmentId = await uploadFile(detail.id, 'QUOTE', file);
              await api(`/interventions/${detail.id}/quotes`, {
                method: 'POST',
                body: {
                  reference,
                  amountCents,
                  receivedAt: date,
                  ...(attachmentId ? { attachmentId } : {}),
                },
              });
            })
          }
        />
      )}
    </Block>
  );
}

function Invoices({ detail, onDone, editable }: Props & { editable: boolean }) {
  const { hasPermission } = useAuth();
  const { run, busy, message } = useAction(onDone);
  const invoices = detail.invoices ?? [];
  if (!editable && invoices.length === 0) return null;
  return (
    <Block
      title={`Factures (${String(invoices.length)})`}
      open={detail.status === 'DONE_AWAITING_INVOICE'}
    >
      {message && <Alert tone="error">{message}</Alert>}
      <ul className="list" aria-label="Factures">
        {invoices.map((invoice) => (
          <li key={invoice.id} className="list-item row">
            <span>
              {invoice.reference} · {formatEuros(invoice.amountCents)} HT · du{' '}
              {formatDay(invoice.invoiceDate)}
              {invoice.validations.map((validation) => (
                <span key={validation.step} className="block muted">
                  Étape {validation.step} validée par {validation.validatedBy} le{' '}
                  {formatDateTime(validation.validatedAt)}
                </span>
              ))}
            </span>
            <span className="actions">
              {invoice.requiredSteps
                .filter(
                  (step) => !invoice.validations.some((validation) => validation.step === step),
                )
                .filter((step) => hasPermission(step === 1 ? 'pay.1' : 'pay.2'))
                .map((step) => (
                  <button
                    key={step}
                    type="button"
                    className="button-secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(() =>
                        api(`/interventions/${detail.id}/invoices/${invoice.id}/payments`, {
                          method: 'POST',
                          body: { step },
                        }),
                      )
                    }
                  >
                    Valider le paiement (étape {step})
                  </button>
                ))}
            </span>
          </li>
        ))}
      </ul>
      {editable && (
        <AmountForm
          idPrefix="facture"
          dateLabel="Date de facture"
          submitLabel="Enregistrer la facture"
          busy={busy}
          onSubmit={({ reference, amountCents, date, file }) =>
            run(async () => {
              const attachmentId = await uploadFile(detail.id, 'INVOICE', file);
              await api(`/interventions/${detail.id}/invoices`, {
                method: 'POST',
                body: {
                  reference,
                  amountCents,
                  invoiceDate: date,
                  ...(attachmentId ? { attachmentId } : {}),
                },
              });
            })
          }
        />
      )}
    </Block>
  );
}

function Reminders({ detail, onDone }: Props) {
  const [dueAt, setDueAt] = useState('');
  const [note, setNote] = useState('');
  const { run, busy, message } = useAction(onDone);
  const reminders = detail.reminders ?? [];
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dueAt) return;
    void run(
      () =>
        api(`/interventions/${detail.id}/reminders`, {
          method: 'POST',
          body: { dueAt: new Date(dueAt).toISOString(), note },
        }),
      () => {
        setNote('');
        setDueAt('');
      },
    );
  };
  return (
    <Block title={`Relances (${String(reminders.filter((reminder) => !reminder.doneAt).length)})`}>
      {message && <Alert tone="error">{message}</Alert>}
      <ul className="list" aria-label="Relances">
        {reminders.map((reminder) => (
          <li key={reminder.id} className="list-item row">
            <span>
              {formatDateTime(reminder.dueAt)} · {reminder.note}
              {reminder.overdue && <span className="badge badge-warning"> En retard</span>}
              {reminder.doneAt && <span className="badge badge-muted"> Traitée</span>}
            </span>
            {!reminder.doneAt && (
              <button
                type="button"
                className="button-secondary"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    api(`/interventions/${detail.id}/reminders/${reminder.id}/done`, {
                      method: 'POST',
                    }),
                  )
                }
              >
                Marquer traitée
              </button>
            )}
          </li>
        ))}
      </ul>
      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="di-relance-date">Date de relance</label>
          <input
            id="di-relance-date"
            type="datetime-local"
            required
            value={dueAt}
            onChange={(event) => {
              setDueAt(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="di-relance-note">Objet</label>
          <input
            id="di-relance-note"
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-primary" disabled={busy}>
          Programmer la relance
        </button>
      </form>
    </Block>
  );
}

function Upload({ detail, onDone }: Props) {
  const [kind, setKind] = useState<'PHOTO' | 'OTHER'>('OTHER');
  const [visible, setVisible] = useState(false);
  const { run, busy, message } = useAction(onDone);
  return (
    <Block title="Ajouter une pièce jointe">
      <div className="form">
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="di-piece-type">Type</label>
          <select
            id="di-piece-type"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as 'PHOTO' | 'OTHER');
            }}
          >
            <option value="OTHER">Document</option>
            <option value="PHOTO">Photo</option>
          </select>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={visible}
            onChange={(event) => {
              setVisible(event.target.checked);
            }}
          />
          <span>Visible du magasin</span>
        </label>
        <div className="field">
          <label htmlFor="di-piece">Fichier (PDF, JPEG ou PNG, 10 Mo au maximum)</label>
          <input
            id="di-piece"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file)
                void run(() =>
                  api(
                    `/interventions/${detail.id}/attachments?kind=${kind}&visibleToStore=${String(visible)}`,
                    { method: 'POST', file },
                  ),
                );
            }}
          />
        </div>
      </div>
    </Block>
  );
}

function Reassign({ detail, onDone }: Props) {
  const { data: settings } = useInterventionSettings();
  const [service, setService] = useState<InterventionService>(detail.service);
  const [breakdownType, setBreakdownType] = useState('');
  const [note, setNote] = useState('');
  const { run, busy, message } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(() =>
      api(`/interventions/${detail.id}/reassign`, {
        method: 'POST',
        body: { service, breakdownType, note },
      }),
    );
  };
  return (
    <Block title="Réaffecter">
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="di-reaffecter-service">Service</label>
          <select
            id="di-reaffecter-service"
            value={service}
            onChange={(event) => {
              setService(event.target.value as InterventionService);
              setBreakdownType('');
            }}
          >
            {INTERVENTION_SERVICES.map((value) => (
              <option key={value} value={value}>
                {INTERVENTION_SERVICE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="di-reaffecter-type">Type de panne</label>
          <select
            id="di-reaffecter-type"
            value={breakdownType}
            onChange={(event) => {
              setBreakdownType(event.target.value);
            }}
          >
            <option value="">Choisir</option>
            {(settings?.breakdownTypes[service] ?? []).map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="di-reaffecter-note">Note</label>
          <input
            id="di-reaffecter-note"
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-primary" disabled={busy || !breakdownType}>
          Réaffecter
        </button>
      </form>
    </Block>
  );
}
