import {
  STAFF_REQUEST_KIND_LABELS,
  STAFF_REQUEST_STATUS_LABELS,
  STAFF_REQUEST_STATUSES,
  staffRequestSchema,
  TRAINING_CATEGORIES,
  TRAINING_CATEGORY_LABELS,
  trainingSchema,
  type StaffRequestStatus,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { EMPTY_DECLARANT } from '../../components/declarant';
import { Field } from '../../components/Field';
import { SortableHeader } from '../../components/SortableHeader';
import { sortRows, type SortState } from '../../components/sorting';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { formatDay } from '../finance/finance-utils';
import { useAction } from '../interventions/useAction';

const trainingsSchema = z.object({ items: z.array(trainingSchema) });
const requestsSchema = z.object({ items: z.array(staffRequestSchema) });
type Column = 'createdAt' | 'store' | 'kind' | 'status' | 'desiredDate';

/** Catalogue des formations, demandes de formation et de recrutement, suivi par les RH. */
export function TrainingsPage() {
  const { hasPermission } = useAuth();
  const canRequest = hasPermission('hr.requests.create');
  const canProcess = hasPermission('hr.requests.process');
  const trainings = useApi('/trainings', trainingsSchema);
  const requests = useApi(canRequest || canProcess ? '/staff-requests' : null, requestsSchema);
  return (
    <section aria-labelledby="titre-formations" className="page">
      <h1 id="titre-formations">Formations et recrutement</h1>
      {trainings.error && <Alert tone="error">{trainings.error}</Alert>}
      {TRAINING_CATEGORIES.map((category) => {
        const items = trainings.data?.items.filter((item) => item.category === category) ?? [];
        return (
          <section key={category} aria-labelledby={`formations-${category}`} className="card">
            <h2 id={`formations-${category}`}>Formations – {TRAINING_CATEGORY_LABELS[category]}</h2>
            {items.length === 0 ? (
              <p className="muted">Aucune formation.</p>
            ) : (
              <ul className="list">
                {items.map((item) => (
                  <li key={item.id} className="list-item">
                    <strong>{item.title}</strong>
                    <span className="muted block">
                      {[
                        item.audience,
                        item.durationHours ? `${String(item.durationHours)} h` : '',
                        item.reference ?? '',
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Public, durée et référence à préciser par les RH.'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {canRequest && (
        <NewRequest trainings={trainings.data?.items ?? []} onDone={requests.reload} />
      )}
      {(canRequest || canProcess) && (
        <Requests
          items={requests.data?.items ?? []}
          error={requests.error}
          canProcess={canProcess}
          onDone={requests.reload}
        />
      )}
    </section>
  );
}

function NewRequest({
  trainings,
  onDone,
}: {
  trainings: readonly z.infer<typeof trainingSchema>[];
  onDone: () => void;
}) {
  const { session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [kind, setKind] = useState<'TRAINING' | 'RECRUITMENT'>('TRAINING');
  const [trainingId, setTrainingId] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [headcount, setHeadcount] = useState('1');
  const [desiredDate, setDesiredDate] = useState('');
  const [details, setDetails] = useState('');
  const [store, setStore] = useState<StoreOption>();
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const [sent, setSent] = useState(false);
  const { run, busy, message, fieldError } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSent(false);
    void run(
      () =>
        api('/staff-requests', {
          method: 'POST',
          body: {
            kind,
            ...(store ? { storeId: store.id } : {}),
            ...(kind === 'TRAINING'
              ? { trainingId: trainingId || undefined }
              : { jobTitle, headcount: Number(headcount) }),
            ...(desiredDate ? { desiredDate } : {}),
            details,
            ...(isStore ? { declarant } : {}),
          },
        }),
      () => {
        setDetails('');
        setSent(true);
      },
    );
  };
  return (
    <details className="card action-block">
      <summary>Nouvelle demande</summary>
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        {sent && <Alert tone="success">Demande envoyée aux RH.</Alert>}
        <fieldset className="fieldset">
          <legend>Type de demande</legend>
          {(['TRAINING', 'RECRUITMENT'] as const).map((value) => (
            <label key={value} className="inline-field">
              <input
                type="radio"
                name="type-demande"
                checked={kind === value}
                onChange={() => {
                  setKind(value);
                }}
              />{' '}
              {STAFF_REQUEST_KIND_LABELS[value]}
            </label>
          ))}
        </fieldset>
        {!isStore && (
          <StoreSelector
            label="Magasin"
            activeOnly
            onSelect={setStore}
            {...(store ? { hint: `Choisi : ${storeLabel(store)}` } : {})}
          />
        )}
        {kind === 'TRAINING' ? (
          <div className="field">
            <label htmlFor="demande-formation">Formation</label>
            <select
              id="demande-formation"
              value={trainingId}
              aria-invalid={fieldError('trainingId') ? true : undefined}
              onChange={(event) => {
                setTrainingId(event.target.value);
              }}
            >
              <option value="">Choisir…</option>
              {trainings
                .filter((item) => item.isActive)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
            </select>
            {fieldError('trainingId') && <p className="field-error">{fieldError('trainingId')}</p>}
          </div>
        ) : (
          <>
            <Field
              label="Poste à pourvoir"
              value={jobTitle}
              error={fieldError('jobTitle')}
              onChange={(event) => {
                setJobTitle(event.target.value);
              }}
            />
            <Field
              label="Nombre de postes"
              type="number"
              min={1}
              max={50}
              value={headcount}
              onChange={(event) => {
                setHeadcount(event.target.value);
              }}
            />
          </>
        )}
        <Field
          label="Date souhaitée (facultative)"
          type="date"
          value={desiredDate}
          onChange={(event) => {
            setDesiredDate(event.target.value);
          }}
        />
        <div className="field">
          <label htmlFor="demande-details">Précisions</label>
          <textarea
            id="demande-details"
            rows={3}
            value={details}
            aria-invalid={fieldError('details') ? true : undefined}
            onChange={(event) => {
              setDetails(event.target.value);
            }}
          />
          {fieldError('details') && <p className="field-error">{fieldError('details')}</p>}
        </div>
        {isStore && <DeclarantFields value={declarant} onChange={setDeclarant} />}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            Envoyer la demande
          </button>
        </div>
      </form>
    </details>
  );
}

function Requests({
  items,
  error,
  canProcess,
  onDone,
}: {
  items: readonly z.infer<typeof staffRequestSchema>[];
  error: string | undefined;
  canProcess: boolean;
  onDone: () => void;
}) {
  const [sort, setSort] = useState<SortState<Column>>({ key: 'createdAt', order: 'desc' });
  const { run, busy, message } = useAction(onDone);
  const rows = sortRows(items, sort, (row, key) =>
    key === 'store' ? row.store.gescode : key === 'desiredDate' ? row.desiredDate : row[key],
  );
  return (
    <section aria-labelledby="titre-demandes" className="card">
      <h2 id="titre-demandes">Demandes</h2>
      {(error ?? message) && <Alert tone="error">{error ?? message}</Alert>}
      {rows.length === 0 ? (
        <p className="muted">Aucune demande.</p>
      ) : (
        <div className="table-wrapper" role="region" aria-label="Demandes RH" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <SortableHeader column="createdAt" label="Date" sort={sort} onSort={setSort} />
                <SortableHeader column="store" label="Magasin" sort={sort} onSort={setSort} />
                <SortableHeader column="kind" label="Demande" sort={sort} onSort={setSort} />
                <SortableHeader
                  column="desiredDate"
                  label="Souhaitée le"
                  sort={sort}
                  onSort={setSort}
                />
                <SortableHeader column="status" label="Statut" sort={sort} onSort={setSort} />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{formatDay(row.createdAt.slice(0, 10))}</td>
                  <td>{storeLabel(row.store)}</td>
                  <td>
                    {STAFF_REQUEST_KIND_LABELS[row.kind]} :{' '}
                    {row.training?.title ??
                      `${row.jobTitle ?? ''}${row.headcount ? ` (${String(row.headcount)})` : ''}`}
                    <span className="muted block">{row.details}</span>
                    {row.response && <span className="block">Réponse : {row.response}</span>}
                  </td>
                  <td>{formatDay(row.desiredDate)}</td>
                  <td>
                    {canProcess ? (
                      <label className="inline-field">
                        <span className="visually-hidden">Statut de la demande</span>
                        <select
                          value={row.status}
                          disabled={busy}
                          onChange={(event) => {
                            void run(() =>
                              api(`/staff-requests/${row.id}`, {
                                method: 'PATCH',
                                body: { status: event.target.value as StaffRequestStatus },
                              }),
                            );
                          }}
                        >
                          {STAFF_REQUEST_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {STAFF_REQUEST_STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <span className="badge">{STAFF_REQUEST_STATUS_LABELS[row.status]}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
