import {
  parseEurosToCents,
  receiptSchema,
  sanctionPrefillSchema,
  type SanctionPrefill,
} from '@portail/shared';
import { useEffect, useState, type SubmitEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { declarantQuery, EMPTY_DECLARANT } from '../../components/declarant';
import { Field } from '../../components/Field';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { formatBytes } from '../../utils/images';
import { centsToInput } from '../interventions/labels';
import { formatDay, today } from '../finance/finance-utils';
import { HrNav } from './HrNav';
import { useMisconducts } from './hr-utils';

const MAX_FILES = 5;

/**
 * Dépôt d'une demande de sanction (magasin ou MR), guidé par manquement : les pièces demandées
 * s'affichent selon les manquements choisis. Le salarié est décrit par le strict minimum.
 */
export function SanctionCreatePage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const sourceId = params.get('ecart');
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const { items: misconducts } = useMisconducts();
  const [store, setStore] = useState<StoreOption>();
  const [employee, setEmployee] = useState({
    firstName: '',
    lastName: '',
    jobTitle: '',
    employeeNumber: '',
  });
  const [codes, setCodes] = useState<string[]>([]);
  const [factsDate, setFactsDate] = useState(today());
  const [findingDate, setFindingDate] = useState(today());
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [serious, setSerious] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const [prefill, setPrefill] = useState<SanctionPrefill>();
  const [error, setError] = useState<ApiClientError | string>();
  const [busy, setBusy] = useState<string>();

  // Pré-remplissage depuis un écart de caisse (contrat de la phase 4).
  useEffect(() => {
    if (!sourceId) return;
    api(`/cash-discrepancies/${sourceId}/sanction-prefill`, { schema: sanctionPrefillSchema })
      .then((value) => {
        setPrefill(value);
        setCodes(['CASH_DISCREPANCY']);
        setFactsDate(value.factsDate);
        setAmount(centsToInput(Math.abs(value.amountCents)));
        setDescription(value.summary);
      })
      .catch((caught: unknown) => {
        setError(errorMessage(caught));
      });
  }, [sourceId]);

  const selected = misconducts.filter((item) => codes.includes(item.code));
  const documents = [...new Set(selected.flatMap((item) => item.documents))];
  const withAmount = selected.some((item) => item.withAmount);
  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;
  const setEmployeeField =
    (key: keyof typeof employee) => (event: { target: { value: string } }) => {
      setEmployee({ ...employee, [key]: event.target.value });
    };

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const cents = withAmount ? parseEurosToCents(amount) : null;
    if (withAmount && cents === undefined) {
      setError('Montant invalide : deux décimales au plus (exemple : 25,50).');
      return;
    }
    try {
      setBusy('Envoi de la demande…');
      const created = await api('/hr/sanctions', {
        method: 'POST',
        schema: receiptSchema,
        body: {
          ...(store ? { storeId: store.id } : prefill ? { storeId: prefill.storeId } : {}),
          employee,
          misconductCodes: codes,
          factsDate,
          findingDate,
          amountCents: cents === null || cents === undefined ? null : Math.abs(cents),
          description,
          seriousMisconduct: serious,
          ...(prefill ? { sourceDiscrepancyId: prefill.source.id } : {}),
          ...(isStore ? { declarant } : {}),
        },
      });
      for (const [index, file] of files.entries()) {
        setBusy(`Envoi de la pièce ${String(index + 1)} sur ${String(files.length)}…`);
        const query = isStore ? `?${declarantQuery(declarant)}` : '';
        await api(`/hr/sanctions/${created.id}/attachments${query}`, { method: 'POST', file });
      }
      void navigate(`/rh/sanctions/${created.id}`, { state: { created: created.number } });
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
      setBusy(undefined);
    }
  }

  return (
    <section aria-labelledby="titre-sanction" className="page page-narrow">
      <HrNav />
      <h1 id="titre-sanction">Demande de sanction</h1>
      <Alert tone="info">
        Données sensibles : indiquez seulement ce qui est utile à la RH. Le détail n’est visible que
        par la RH, le MR et le DR ; le magasin suit le statut.
      </Alert>
      {prefill && (
        <Alert tone="info">
          Pré-remplie depuis l’écart de caisse {prefill.source.number} du{' '}
          {formatDay(prefill.factsDate)}.
        </Alert>
      )}
      <form className="card form" onSubmit={(event) => void submit(event)} noValidate>
        {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
        {!isStore && !prefill && (
          <StoreSelector
            label="Magasin"
            activeOnly
            onSelect={setStore}
            hint={store ? `Choisi : ${storeLabel(store)}` : 'Saisissez le Gescode ou le nom.'}
          />
        )}
        <fieldset className="fieldset">
          <legend>Salarié concerné</legend>
          <Field
            label="Prénom du salarié"
            value={employee.firstName}
            onChange={setEmployeeField('firstName')}
            error={fieldError('employee.firstName')}
          />
          <Field
            label="Nom du salarié"
            value={employee.lastName}
            onChange={setEmployeeField('lastName')}
            error={fieldError('employee.lastName')}
          />
          <Field
            label="Fonction du salarié"
            value={employee.jobTitle}
            onChange={setEmployeeField('jobTitle')}
            error={fieldError('employee.jobTitle')}
          />
          <Field
            label="Matricule (facultatif)"
            value={employee.employeeNumber}
            onChange={setEmployeeField('employeeNumber')}
          />
        </fieldset>
        <fieldset className="fieldset">
          <legend>Manquement(s)</legend>
          {misconducts
            .filter((item) => item.isActive)
            .map((item) => (
              <label key={item.code} className="checkbox">
                <input
                  type="checkbox"
                  checked={codes.includes(item.code)}
                  onChange={(event) => {
                    setCodes(
                      event.target.checked
                        ? [...codes, item.code]
                        : codes.filter((value) => value !== item.code),
                    );
                  }}
                />
                <span>{item.label}</span>
              </label>
            ))}
          {fieldError('misconductCodes') && (
            <p className="field-error">{fieldError('misconductCodes')}</p>
          )}
        </fieldset>
        {documents.length > 0 && (
          <div className="card">
            <h2>Pièces demandées pour ce manquement</h2>
            <ul>
              {documents.map((document) => (
                <li key={document}>{document}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="field">
          <label htmlFor="ds-faits">Date des faits</label>
          <input
            id="ds-faits"
            type="date"
            max={today()}
            value={factsDate}
            onChange={(event) => {
              setFactsDate(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="ds-constat">Date du constat</label>
          <input
            id="ds-constat"
            type="date"
            min={factsDate}
            max={today()}
            value={findingDate}
            onChange={(event) => {
              setFindingDate(event.target.value);
            }}
          />
          {fieldError('findingDate') && <p className="field-error">{fieldError('findingDate')}</p>}
        </div>
        {withAmount && (
          <div className="field">
            <label htmlFor="ds-montant">Montant concerné (€)</label>
            <input
              id="ds-montant"
              inputMode="decimal"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
              }}
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="ds-faits-description">Description des faits</label>
          <textarea
            id="ds-faits-description"
            rows={5}
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
            aria-invalid={fieldError('description') ? true : undefined}
          />
          {fieldError('description') && <p className="field-error">{fieldError('description')}</p>}
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={serious}
            onChange={(event) => {
              setSerious(event.target.checked);
            }}
          />
          <span>Faute grave à signaler</span>
        </label>
        <div className="field">
          <label htmlFor="ds-pieces">Pièces jointes (PDF ou photo, {MAX_FILES} au maximum)</label>
          <input
            id="ds-pieces"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            multiple
            onChange={(event) => {
              setFiles(
                [...files, ...(event.target.files ? [...event.target.files] : [])].slice(
                  0,
                  MAX_FILES,
                ),
              );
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
          Envoyer la demande à la RH
        </button>
      </form>
    </section>
  );
}
