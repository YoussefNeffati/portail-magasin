import {
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_SERVICES,
  interventionSummarySchema,
  URGENCIES,
  URGENCY_HINTS,
  URGENCY_LABELS,
  type InterventionService,
  type Urgency,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { declarantQuery, EMPTY_DECLARANT } from '../../components/declarant';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { formatBytes, preparePhoto } from '../../utils/images';
import { useInterventionSettings } from './useInterventionSettings';

/** Photos par demande : 6 en temps normal, 3 pour une panne bloquante (envoi rapide). */
const MAX_PHOTOS = 6;
const MAX_BLOCKING_PHOTOS = 3;

/**
 * Déclaration d'une panne, pensée d'abord pour le téléphone du magasin. Variante « panne
 * bloquante » (prototype, version 6) : urgence fixée, marche à suivre affichée, formulaire court,
 * alerte immédiate du service et du MR (côté serveur).
 */
export function InterventionCreatePage({ blocking = false }: { blocking?: boolean }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const { data: settings } = useInterventionSettings();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [store, setStore] = useState<StoreOption>();
  const [searchParams] = useSearchParams();
  const [service, setService] = useState<InterventionService>(
    searchParams.get('service') === 'IT' ? 'IT' : 'TECHNICAL',
  );
  const [breakdownType, setBreakdownType] = useState('');
  const [urgency, setUrgency] = useState<Urgency>(blocking ? 'BLOCKING' : 'STANDARD');
  const maxPhotos = blocking ? MAX_BLOCKING_PHOTOS : MAX_PHOTOS;
  const [description, setDescription] = useState('');
  const [comment, setComment] = useState('');
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState<ApiClientError | string>();
  const [progress, setProgress] = useState<string>();

  const types = settings?.breakdownTypes[service] ?? [];
  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;
  const declarantErrors = {
    firstName: fieldError('declarant.firstName'),
    lastName: fieldError('declarant.lastName'),
    jobTitle: fieldError('declarant.jobTitle'),
  };

  async function addPhotos(files: FileList | null) {
    if (!files || !settings) return;
    setProgress('Préparation des photos…');
    const prepared = await Promise.all(
      [...files].map((file) => preparePhoto(file, settings.photoMaxBytes)),
    );
    setPhotos((current) => [...current, ...prepared].slice(0, maxPhotos));
    setProgress(undefined);
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    try {
      setProgress('Envoi de la demande…');
      const created = await api('/interventions', {
        method: 'POST',
        schema: interventionSummarySchema,
        body: {
          ...(store ? { storeId: store.id } : {}),
          service,
          breakdownType,
          urgency,
          description,
          comment,
          ...(isStore ? { declarant } : {}),
        },
      });
      for (const [index, photo] of photos.entries()) {
        setProgress(`Envoi de la photo ${String(index + 1)} sur ${String(photos.length)}…`);
        const query = isStore ? `&${declarantQuery(declarant)}` : '';
        await api(`/interventions/${created.id}/attachments?kind=PHOTO${query}`, {
          method: 'POST',
          file: photo,
        });
      }
      void navigate(`/interventions/${created.id}`, { state: { created: created.number } });
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
      setProgress(undefined);
    }
  }

  return (
    <section aria-labelledby="titre-nouvelle-demande" className="page page-narrow">
      <h1 id="titre-nouvelle-demande">
        {blocking ? 'Panne bloquante' : 'Nouvelle demande d’intervention'}
      </h1>
      {blocking && (
        <div className="blocking-guide" role="note" aria-labelledby="titre-que-faire">
          <h2 id="titre-que-faire">Que faire ?</h2>
          <ol>
            <li>
              <b>Protégez les personnes.</b> En cas de danger (incendie, fumée, fuite de gaz,
              blessé), appelez d’abord les secours : <a href="tel:112">112</a>.
            </li>
            <li>
              <b>Limitez les dégâts</b> si c’est sans risque : produits frais à l’abri en cas de
              perte de froid, zone fermée au public si nécessaire.
            </li>
            <li>
              <b>Envoyez ce formulaire</b> : le service concerné et votre MR sont alertés
              immédiatement, par mail.
            </li>
          </ol>
          <p className="hint">
            Panne bloquante : sécurité des personnes, magasin qui ne peut pas ouvrir, perte de
            froid. Pour toute autre panne, faites une{' '}
            <Link to={`/interventions/nouvelle?service=${service}`}>demande d’intervention</Link>.
          </p>
        </div>
      )}
      <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
        {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
        {!isStore && (
          <>
            <StoreSelector
              label="Magasin"
              activeOnly
              onSelect={setStore}
              hint={store ? `Choisi : ${storeLabel(store)}` : 'Saisissez le Gescode ou le nom.'}
            />
            {fieldError('storeId') && <p className="field-error">{fieldError('storeId')}</p>}
          </>
        )}
        <div className="field">
          <label htmlFor="di-service">Service</label>
          <select
            id="di-service"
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
          <label htmlFor="di-type">Type de panne</label>
          <select
            id="di-type"
            required
            value={breakdownType}
            onChange={(event) => {
              setBreakdownType(event.target.value);
            }}
            aria-invalid={fieldError('breakdownType') ? true : undefined}
          >
            <option value="">Choisir</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          {fieldError('breakdownType') && (
            <p className="field-error">{fieldError('breakdownType')}</p>
          )}
        </div>
        {!blocking && (
          <fieldset className="fieldset">
            <legend>Urgence</legend>
            {URGENCIES.map((value) => (
              <label key={value} className="checkbox">
                <input
                  type="radio"
                  name="urgence"
                  checked={urgency === value}
                  onChange={() => {
                    setUrgency(value);
                  }}
                />
                <span>
                  {URGENCY_LABELS[value]}
                  {URGENCY_HINTS[value] && (
                    <span className="hint block"> {URGENCY_HINTS[value]}</span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {!blocking && urgency === 'BLOCKING' && (
          <Alert tone="info">
            Le service sera alerté immédiatement. En cas de danger, appelez d’abord les secours.
          </Alert>
        )}
        <div className="field">
          <label htmlFor="di-description">Description de la panne</label>
          <textarea
            id="di-description"
            rows={4}
            required
            value={description}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
            aria-invalid={fieldError('description') ? true : undefined}
          />
          {fieldError('description') && <p className="field-error">{fieldError('description')}</p>}
        </div>
        <div className="field">
          <label htmlFor="di-commentaire">Commentaire (facultatif)</label>
          <textarea
            id="di-commentaire"
            rows={2}
            value={comment}
            onChange={(event) => {
              setComment(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="di-photos">Photos (facultatif, {String(maxPhotos)} au maximum)</label>
          <input
            id="di-photos"
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            onChange={(event) => void addPhotos(event.target.files)}
          />
          <p className="hint">
            Prenez la photo avec l’appareil : elle est réduite automatiquement avant l’envoi.
          </p>
          {photos.length > 0 && (
            <ul className="chips" aria-label="Photos ajoutées">
              {photos.map((photo, index) => (
                <li key={`${photo.name}-${String(index)}`} className="chip">
                  <span>
                    {photo.name} ({formatBytes(photo.size)})
                  </span>
                  <button
                    type="button"
                    className="chip-remove"
                    aria-label={`Retirer ${photo.name}`}
                    onClick={() => {
                      setPhotos(photos.filter((_, i) => i !== index));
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
          <DeclarantFields value={declarant} onChange={setDeclarant} errors={declarantErrors} />
        )}
        {progress && (
          <p role="status" className="muted">
            {progress}
          </p>
        )}
        <button
          type="submit"
          className={blocking ? 'button-primary button-danger' : 'button-primary'}
          disabled={progress !== undefined}
        >
          {blocking ? 'Envoyer l’alerte immédiatement' : 'Envoyer la demande'}
        </button>
      </form>
    </section>
  );
}
