import type { InterventionDetail } from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { api } from '../../api/client';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { declarantQuery, EMPTY_DECLARANT } from '../../components/declarant';
import { preparePhoto } from '../../utils/images';
import { useAction } from './useAction';
import { useInterventionSettings } from './useInterventionSettings';

/** Réponse ou message du magasin (avec le déclarant), et ajout de photos. */
export function StoreReply({ detail, onDone }: { detail: InterventionDetail; onDone: () => void }) {
  const { data: settings } = useInterventionSettings();
  const [text, setText] = useState('');
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const { run, busy, message, fieldError } = useAction(onDone);
  const toClarify = detail.status === 'TO_CLARIFY';

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(
      () =>
        api(`/interventions/${detail.id}/comments`, { method: 'POST', body: { text, declarant } }),
      () => {
        setText('');
      },
    );
  }

  function addPhoto(files: FileList | null) {
    const file = files?.[0];
    if (!file || !settings) return;
    void run(async () => {
      const photo = await preparePhoto(file, settings.photoMaxBytes);
      await api(`/interventions/${detail.id}/attachments?kind=PHOTO&${declarantQuery(declarant)}`, {
        method: 'POST',
        file: photo,
      });
    });
  }

  return (
    <form className="card form" onSubmit={submit} noValidate>
      <h2>{toClarify ? 'Répondre au siège' : 'Envoyer un message'}</h2>
      {toClarify && (
        <Alert tone="info">Le siège attend des précisions avant de traiter la demande.</Alert>
      )}
      {message && <Alert tone="error">{message}</Alert>}
      <div className="field">
        <label htmlFor="di-reponse">Message</label>
        <textarea
          id="di-reponse"
          rows={3}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          aria-invalid={fieldError('text') ? true : undefined}
        />
        {fieldError('text') && <p className="field-error">{fieldError('text')}</p>}
      </div>
      <DeclarantFields
        value={declarant}
        onChange={setDeclarant}
        errors={{
          firstName: fieldError('declarant.firstName'),
          lastName: fieldError('declarant.lastName'),
          jobTitle: fieldError('declarant.jobTitle'),
        }}
      />
      <button type="submit" className="button-primary" disabled={busy}>
        Envoyer
      </button>
      <div className="field">
        <label htmlFor="di-photo-ajout">Ajouter une photo</label>
        <p className="hint">Renseignez d’abord le déclarant ci-dessus.</p>
        <input
          id="di-photo-ajout"
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy}
          onChange={(event) => {
            addPhoto(event.target.files);
            event.target.value = '';
          }}
        />
      </div>
    </form>
  );
}
