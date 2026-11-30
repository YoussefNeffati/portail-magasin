import {
  CLAIM_TYPE_LABELS,
  CLAIM_TYPES,
  HYGIENE_AUTHORITIES,
  HYGIENE_AUTHORITY_LABELS,
  HYGIENE_CONTROL_TYPE_LABELS,
  HYGIENE_CONTROL_TYPES,
  HYGIENE_DOCUMENT_LABELS,
  HYGIENE_DOCUMENTS,
  HYGIENE_LEVEL_LABELS,
  HYGIENE_LEVELS,
  LEGAL_KIND_LABELS,
  LEGAL_KINDS,
  parseEurosToCents,
  receiptSchema,
  VICTIM_CATEGORIES,
  VICTIM_CATEGORY_LABELS,
  type ClaimType,
  type LegalKind,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { declarantQuery, EMPTY_DECLARANT } from '../../components/declarant';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { formatBytes } from '../../utils/images';
import { today } from '../finance/finance-utils';
import { LegalNav } from './LegalNav';

const MAX_FILES = 5;

function toggle<T>(list: T[], value: T, checked: boolean): T[] {
  return checked ? [...list, value] : list.filter((item) => item !== value);
}

/** Déclaration rapide (mobile d'abord) : contrôle, TIAC, sinistre (formulaire corporel dédié). */
export function LegalDeclarePage() {
  const { session } = useAuth();
  const navigate = useNavigate();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [kind, setKind] = useState<LegalKind>('HYGIENE');
  const [store, setStore] = useState<StoreOption>();
  const [eventDate, setEventDate] = useState(today());
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<ApiClientError | string>();
  const [busy, setBusy] = useState<string>();
  // Contrôle
  const [authority, setAuthority] = useState<(typeof HYGIENE_AUTHORITIES)[number]>('DDPP');
  const [authorityOther, setAuthorityOther] = useState('');
  const [inspectorName, setInspectorName] = useState('');
  const [controlTypes, setControlTypes] = useState<(typeof HYGIENE_CONTROL_TYPES)[number][]>([]);
  const [productsWithdrawn, setProductsWithdrawn] = useState('');
  const [documents, setDocuments] = useState<(typeof HYGIENE_DOCUMENTS)[number][]>([]);
  const [level, setLevel] = useState<(typeof HYGIENE_LEVELS)[number]>('NOT_ANNOUNCED');
  const [comment, setComment] = useState('');
  // TIAC
  const [affectedCount, setAffectedCount] = useState('1');
  const [suspectedProducts, setSuspectedProducts] = useState('');
  const [setAside, setSetAside] = useState(false);
  const [description, setDescription] = useState('');
  // Sinistre
  const [claimType, setClaimType] = useState<ClaimType>('WATER_DAMAGE');
  const [circumstances, setCircumstances] = useState('');
  const [estimate, setEstimate] = useState('');
  const [policeReport, setPoliceReport] = useState(false);
  const [victimCategory, setVictimCategory] = useState<(typeof VICTIM_CATEGORIES)[number] | ''>('');
  const [injuryNature, setInjuryNature] = useState('');
  const [emergency, setEmergency] = useState<'' | 'yes' | 'no'>('');
  const [witnesses, setWitnesses] = useState(false);

  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;
  const bodily = kind === 'CLAIM' && claimType === 'BODILY_INJURY';

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const estimatedAmountCents = estimate ? parseEurosToCents(estimate) : null;
    if (estimatedAmountCents === undefined) {
      setError('Montant estimé invalide (deux décimales au plus).');
      return;
    }
    const common = {
      ...(store ? { storeId: store.id } : {}),
      eventDate,
      ...(isStore ? { declarant } : {}),
    };
    const body =
      kind === 'HYGIENE'
        ? {
            kind,
            ...common,
            authority,
            authorityOther,
            inspectorName,
            controlTypes,
            productsWithdrawn,
            documentsReceived: documents,
            announcedLevel: level,
            comment,
          }
        : kind === 'TIAC'
          ? {
              kind,
              ...common,
              affectedCount: Number(affectedCount),
              suspectedProducts,
              productsSetAside: setAside,
              description,
            }
          : {
              kind,
              ...common,
              claimType,
              circumstances,
              estimatedAmountCents,
              policeReportFiled: policeReport,
              ...(bodily
                ? {
                    ...(victimCategory ? { victimCategory } : {}),
                    injuryNature,
                    ...(emergency ? { emergencyServicesCalled: emergency === 'yes' } : {}),
                    witnessesPresent: witnesses,
                  }
                : {}),
            };
    try {
      setBusy('Envoi de la déclaration…');
      const created = await api('/legal/cases', { method: 'POST', schema: receiptSchema, body });
      for (const [index, file] of files.entries()) {
        setBusy(`Envoi de la pièce ${String(index + 1)} sur ${String(files.length)}…`);
        const query = isStore ? `?${declarantQuery(declarant)}` : '';
        await api(`/legal/cases/${created.id}/attachments${query}`, { method: 'POST', file });
      }
      void navigate(`/juridique/mes-declarations/${created.id}`, {
        state: { created: created.number },
      });
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
      setBusy(undefined);
    }
  }

  const fieldErrorText = (path: string) =>
    fieldError(path) && <p className="field-error">{fieldError(path)}</p>;

  return (
    <section aria-labelledby="titre-declaration" className="page page-narrow">
      <LegalNav />
      <h1 id="titre-declaration">Déclaration juridique</h1>
      <form className="card form" onSubmit={(event) => void submit(event)} noValidate>
        {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
        <fieldset className="fieldset">
          <legend>Type de déclaration</legend>
          <div className="choice-row">
            {LEGAL_KINDS.map((value) => (
              <label key={value} className="choice">
                <input
                  type="radio"
                  name="type"
                  checked={kind === value}
                  onChange={() => {
                    setKind(value);
                  }}
                />
                <span>{LEGAL_KIND_LABELS[value]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {!isStore && (
          <StoreSelector
            label="Magasin"
            activeOnly
            onSelect={setStore}
            hint={store ? `Choisi : ${storeLabel(store)}` : 'Saisissez le Gescode ou le nom.'}
          />
        )}
        <div className="field">
          <label htmlFor="jur-date">
            {kind === 'HYGIENE' ? 'Date du contrôle' : 'Date des faits'}
          </label>
          <input
            id="jur-date"
            type="date"
            max={today()}
            value={eventDate}
            onChange={(event) => {
              setEventDate(event.target.value);
            }}
          />
          {fieldErrorText('eventDate')}
        </div>

        {kind === 'HYGIENE' && (
          <>
            <div className="field">
              <label htmlFor="jur-service">Service de contrôle</label>
              <select
                id="jur-service"
                value={authority}
                onChange={(event) => {
                  setAuthority(event.target.value as typeof authority);
                }}
              >
                {HYGIENE_AUTHORITIES.map((value) => (
                  <option key={value} value={value}>
                    {HYGIENE_AUTHORITY_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            {authority === 'OTHER' && (
              <div className="field">
                <label htmlFor="jur-service-autre">Préciser le service</label>
                <input
                  id="jur-service-autre"
                  value={authorityOther}
                  onChange={(event) => {
                    setAuthorityOther(event.target.value);
                  }}
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="jur-inspecteur">Inspecteur ou inspectrice</label>
              <input
                id="jur-inspecteur"
                value={inspectorName}
                onChange={(event) => {
                  setInspectorName(event.target.value);
                }}
              />
              {fieldErrorText('inspectorName')}
            </div>
            <fieldset className="fieldset">
              <legend>Types de contrôle</legend>
              {HYGIENE_CONTROL_TYPES.map((value) => (
                <label key={value} className="checkbox">
                  <input
                    type="checkbox"
                    checked={controlTypes.includes(value)}
                    onChange={(event) => {
                      setControlTypes(toggle(controlTypes, value, event.target.checked));
                    }}
                  />
                  <span>{HYGIENE_CONTROL_TYPE_LABELS[value]}</span>
                </label>
              ))}
              {fieldErrorText('controlTypes')}
            </fieldset>
            <div className="field">
              <label htmlFor="jur-retraits">Produits retirés ou détruits</label>
              <textarea
                id="jur-retraits"
                rows={2}
                value={productsWithdrawn}
                onChange={(event) => {
                  setProductsWithdrawn(event.target.value);
                }}
              />
            </div>
            <fieldset className="fieldset">
              <legend>Document remis</legend>
              {HYGIENE_DOCUMENTS.map((value) => (
                <label key={value} className="checkbox">
                  <input
                    type="checkbox"
                    checked={documents.includes(value)}
                    onChange={(event) => {
                      setDocuments(toggle(documents, value, event.target.checked));
                    }}
                  />
                  <span>{HYGIENE_DOCUMENT_LABELS[value]}</span>
                </label>
              ))}
            </fieldset>
            <div className="field">
              <label htmlFor="jur-niveau">Niveau annoncé</label>
              <select
                id="jur-niveau"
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
            <div className="field">
              <label htmlFor="jur-commentaire">Commentaire</label>
              <textarea
                id="jur-commentaire"
                rows={3}
                value={comment}
                onChange={(event) => {
                  setComment(event.target.value);
                }}
              />
            </div>
          </>
        )}

        {kind === 'TIAC' && (
          <>
            <Alert tone="info">
              N’indiquez ni le nom ni l’état de santé détaillé des personnes : le service juridique
              prendra le relais.
            </Alert>
            <div className="field">
              <label htmlFor="jur-personnes">Nombre de personnes concernées</label>
              <input
                id="jur-personnes"
                type="number"
                min={1}
                value={affectedCount}
                onChange={(event) => {
                  setAffectedCount(event.target.value);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="jur-produits">Produits suspectés</label>
              <textarea
                id="jur-produits"
                rows={2}
                value={suspectedProducts}
                onChange={(event) => {
                  setSuspectedProducts(event.target.value);
                }}
              />
              {fieldErrorText('suspectedProducts')}
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={setAside}
                onChange={(event) => {
                  setSetAside(event.target.checked);
                }}
              />
              <span>Produits mis de côté</span>
            </label>
            <div className="field">
              <label htmlFor="jur-situation">Description de la situation</label>
              <textarea
                id="jur-situation"
                rows={3}
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                }}
              />
              {fieldErrorText('description')}
            </div>
          </>
        )}

        {kind === 'CLAIM' && (
          <>
            <div className="field">
              <label htmlFor="jur-sinistre">Type de sinistre</label>
              <select
                id="jur-sinistre"
                value={claimType}
                onChange={(event) => {
                  setClaimType(event.target.value as ClaimType);
                }}
              >
                {CLAIM_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {CLAIM_TYPE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="jur-circonstances">Circonstances</label>
              <textarea
                id="jur-circonstances"
                rows={3}
                value={circumstances}
                onChange={(event) => {
                  setCircumstances(event.target.value);
                }}
              />
              {fieldErrorText('circumstances')}
            </div>
            <div className="field">
              <label htmlFor="jur-estimation">Montant estimé (€, facultatif)</label>
              <input
                id="jur-estimation"
                inputMode="decimal"
                value={estimate}
                onChange={(event) => {
                  setEstimate(event.target.value);
                }}
              />
            </div>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={policeReport}
                onChange={(event) => {
                  setPoliceReport(event.target.checked);
                }}
              />
              <span>Plainte ou main courante déposée</span>
            </label>
            {bodily && (
              <fieldset className="fieldset">
                <legend>Sinistre corporel</legend>
                <p className="hint">
                  Ne saisissez pas l’identité de la victime : le service juridique la recueillera
                  directement.
                </p>
                <div className="field">
                  <label htmlFor="jur-victime">Victime</label>
                  <select
                    id="jur-victime"
                    value={victimCategory}
                    onChange={(event) => {
                      setVictimCategory(event.target.value as typeof victimCategory);
                    }}
                  >
                    <option value="">Choisir</option>
                    {VICTIM_CATEGORIES.map((value) => (
                      <option key={value} value={value}>
                        {VICTIM_CATEGORY_LABELS[value]}
                      </option>
                    ))}
                  </select>
                  {fieldErrorText('victimCategory')}
                </div>
                <div className="field">
                  <label htmlFor="jur-blessures">Nature des blessures</label>
                  <textarea
                    id="jur-blessures"
                    rows={2}
                    value={injuryNature}
                    onChange={(event) => {
                      setInjuryNature(event.target.value);
                    }}
                  />
                  {fieldErrorText('injuryNature')}
                </div>
                <fieldset className="fieldset">
                  <legend>Les secours ont-ils été appelés ?</legend>
                  <div className="choice-row">
                    <label className="choice">
                      <input
                        type="radio"
                        name="secours"
                        checked={emergency === 'yes'}
                        onChange={() => {
                          setEmergency('yes');
                        }}
                      />
                      <span>Oui</span>
                    </label>
                    <label className="choice">
                      <input
                        type="radio"
                        name="secours"
                        checked={emergency === 'no'}
                        onChange={() => {
                          setEmergency('no');
                        }}
                      />
                      <span>Non</span>
                    </label>
                  </div>
                  {fieldErrorText('emergencyServicesCalled')}
                </fieldset>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={witnesses}
                    onChange={(event) => {
                      setWitnesses(event.target.checked);
                    }}
                  />
                  <span>Des témoins étaient présents</span>
                </label>
              </fieldset>
            )}
          </>
        )}

        <div className="field">
          <label htmlFor="jur-pieces">Pièces jointes (PDF ou photo, {MAX_FILES} au maximum)</label>
          <input
            id="jur-pieces"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            capture="environment"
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
          Envoyer la déclaration
        </button>
      </form>
    </section>
  );
}
