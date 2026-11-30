import {
  DISCREPANCY_MAX_ATTACHMENTS,
  DISCREPANCY_REASON_LABELS,
  DISCREPANCY_REASONS,
  discrepancyReceiptSchema,
  formatEuros,
  parseEurosToCents,
  type DiscrepancyReason,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import type { z } from 'zod';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { EMPTY_DECLARANT } from '../../components/declarant';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { formatBytes } from '../../utils/images';
import { FinanceNav } from './FinanceNav';
import { prepareAttachment, toBase64, today } from './finance-utils';

type Receipt = z.infer<typeof discrepancyReceiptSchema>;

/** Déclaration d'un écart de caisse : envoyée au service Flux financier, avec copie MR et DR. */
export function DiscrepancyCreatePage() {
  const { session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [store, setStore] = useState<StoreOption>();
  const [date, setDate] = useState(today());
  const [direction, setDirection] = useState<'negative' | 'positive'>('negative');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState<DiscrepancyReason | ''>('');
  const [comment, setComment] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const [error, setError] = useState<ApiClientError | string>();
  const [busy, setBusy] = useState<string>();
  const [receipt, setReceipt] = useState<Receipt & { amountCents: number }>();

  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;

  async function addFiles(list: FileList | null) {
    if (!list) return;
    setError(undefined);
    setBusy('Préparation des pièces…');
    const next = [...files];
    for (const file of [...list]) {
      if (next.length >= DISCREPANCY_MAX_ATTACHMENTS) {
        setError('Deux pièces jointes au maximum.');
        break;
      }
      const prepared = await prepareAttachment(file);
      if (typeof prepared === 'string') setError(prepared);
      else next.push(prepared);
    }
    setFiles(next);
    setBusy(undefined);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const cents = parseEurosToCents(amount);
    if (cents === undefined || cents === null || cents <= 0) {
      setError(
        'Montant invalide : un nombre positif avec deux décimales au plus (exemple : 12,50).',
      );
      return;
    }
    if (!reason) {
      setError('Choisissez le motif.');
      return;
    }
    const amountCents = direction === 'negative' ? -cents : cents;
    try {
      setBusy('Envoi de la déclaration…');
      const attachments = await Promise.all(
        files.map(async (file) => ({ fileName: file.name, contentBase64: await toBase64(file) })),
      );
      const result = await api('/cash-discrepancies', {
        method: 'POST',
        schema: discrepancyReceiptSchema,
        body: {
          ...(store ? { storeId: store.id } : {}),
          date,
          amountCents,
          reason,
          comment,
          attachments,
          ...(isStore ? { declarant } : {}),
        },
      });
      setReceipt({ ...result, amountCents });
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
    } finally {
      setBusy(undefined);
    }
  }

  if (receipt) {
    return (
      <section aria-labelledby="titre-ecart-envoye" className="page page-narrow">
        <FinanceNav />
        <h1 id="titre-ecart-envoye">Écart déclaré</h1>
        <Alert tone="success">
          Écart {receipt.number} ({formatEuros(receipt.amountCents)}) envoyé au service Flux
          financier{receipt.copies.length > 0 ? ', avec copie au MR et au DR' : ''}.
        </Alert>
        <p className="muted">
          Destinataires : {[...receipt.recipients, ...receipt.copies].join(', ')}
        </p>
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setReceipt(undefined);
            setAmount('');
            setComment('');
            setFiles([]);
            setReason('');
          }}
        >
          Déclarer un autre écart
        </button>
      </section>
    );
  }

  return (
    <section aria-labelledby="titre-ecart" className="page page-narrow">
      <FinanceNav />
      <h1 id="titre-ecart">Déclarer un écart de caisse</h1>
      <form className="card form" onSubmit={(event) => void submit(event)} noValidate>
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
          <label htmlFor="ecart-date">Date de l’écart</label>
          <input
            id="ecart-date"
            type="date"
            max={today()}
            required
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
            }}
            aria-invalid={fieldError('date') ? true : undefined}
          />
          {fieldError('date') && <p className="field-error">{fieldError('date')}</p>}
        </div>
        <fieldset className="fieldset">
          <legend>Sens de l’écart</legend>
          <label className="checkbox">
            <input
              type="radio"
              name="sens"
              checked={direction === 'negative'}
              onChange={() => {
                setDirection('negative');
              }}
            />
            <span>Manque (caisse inférieure au montant attendu)</span>
          </label>
          <label className="checkbox">
            <input
              type="radio"
              name="sens"
              checked={direction === 'positive'}
              onChange={() => {
                setDirection('positive');
              }}
            />
            <span>Excédent (caisse supérieure au montant attendu)</span>
          </label>
        </fieldset>
        <div className="field">
          <label htmlFor="ecart-montant">Montant (€)</label>
          <input
            id="ecart-montant"
            inputMode="decimal"
            autoComplete="off"
            required
            placeholder="12,50"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
            }}
          />
        </div>
        <fieldset className="fieldset">
          <legend>Motif</legend>
          {DISCREPANCY_REASONS.map((value) => (
            <label key={value} className="checkbox">
              <input
                type="radio"
                name="motif"
                checked={reason === value}
                onChange={() => {
                  setReason(value);
                }}
              />
              <span>{DISCREPANCY_REASON_LABELS[value]}</span>
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor="ecart-commentaire">Commentaire</label>
          <textarea
            id="ecart-commentaire"
            rows={3}
            value={comment}
            onChange={(event) => {
              setComment(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="ecart-pieces">
            Pièces jointes (2 au maximum, 3 Mo chacune, PDF ou photo)
          </label>
          <input
            id="ecart-pieces"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            multiple
            disabled={files.length >= DISCREPANCY_MAX_ATTACHMENTS || busy !== undefined}
            onChange={(event) => {
              void addFiles(event.target.files);
              event.target.value = '';
            }}
          />
          {files.length > 0 && (
            <ul className="chips" aria-label="Pièces ajoutées">
              {files.map((file, index) => (
                <li key={`${file.name}-${String(index)}`} className="chip">
                  <span>
                    {file.name} ({formatBytes(file.size)})
                  </span>
                  <button
                    type="button"
                    className="chip-remove"
                    aria-label={`Retirer ${file.name}`}
                    onClick={() => {
                      setFiles(files.filter((_, i) => i !== index));
                    }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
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
        {busy && (
          <p role="status" className="muted">
            {busy}
          </p>
        )}
        <button type="submit" className="button-primary" disabled={busy !== undefined}>
          Envoyer au service Flux financier
        </button>
      </form>
    </section>
  );
}
