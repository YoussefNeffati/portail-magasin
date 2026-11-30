import {
  SAFETY_ACTION_STATUS_LABELS,
  SAFETY_ACTION_STATUSES,
  safetyActionSchema,
  type SafetyActionStatus,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { DeclarantFields } from '../../components/DeclarantFields';
import { EMPTY_DECLARANT } from '../../components/declarant';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { formatDay, today } from '../finance/finance-utils';
import { useAction } from '../interventions/useAction';
import { LegalNav } from './LegalNav';

const listSchema = z.object({ items: z.array(safetyActionSchema) });

/** Actions issues d'une commission de sécurité : créées par le juridique, suivies par le magasin. */
export function SafetyActionsPage() {
  const { hasPermission, session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const canCreate = hasPermission('legal.edit');
  const canUpdate = hasPermission('legal.edit', 'legal.declare');
  const { data, error, reload } = useApi('/legal/safety-actions', listSchema);
  const [declarant, setDeclarant] = useState(EMPTY_DECLARANT);
  const { run, busy, message } = useAction(reload);
  return (
    <section aria-labelledby="titre-commission" className="page">
      <LegalNav />
      <h1 id="titre-commission">Commission de sécurité</h1>
      {canCreate && <NewAction onDone={reload} />}
      {isStore && canUpdate && (
        <div className="card">
          <p className="hint">
            Pour mettre à jour une action, indiquez d’abord qui fait la mise à jour.
          </p>
          <DeclarantFields value={declarant} onChange={setDeclarant} />
        </div>
      )}
      {(error ?? message) && <Alert tone="error">{error ?? message}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucune action en cours.</p>}
      <ul className="list" aria-label="Actions de la commission de sécurité">
        {data?.items.map((item) => (
          <li key={item.id} className="list-item row">
            <span>
              <strong>{item.action}</strong>
              <span className="muted block">
                {item.store.gescode} – {item.store.name} · commission du{' '}
                {formatDay(item.commissionDate)} · échéance {formatDay(item.dueDate)}
                {item.updatedBy ? ` · mis à jour par ${item.updatedBy}` : ''}
              </span>
              {item.overdue && <span className="badge badge-danger">En retard</span>}
            </span>
            {canUpdate ? (
              <label className="inline-field">
                <span className="visually-hidden">Statut de « {item.action} »</span>
                <select
                  value={item.status}
                  disabled={busy}
                  onChange={(event) => {
                    const status = event.target.value as SafetyActionStatus;
                    void run(() =>
                      api(`/legal/safety-actions/${item.id}`, {
                        method: 'PATCH',
                        body: { status, ...(isStore ? { declarant } : {}) },
                      }),
                    );
                  }}
                >
                  {SAFETY_ACTION_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {SAFETY_ACTION_STATUS_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="badge">{SAFETY_ACTION_STATUS_LABELS[item.status]}</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NewAction({ onDone }: { onDone: () => void }) {
  const [store, setStore] = useState<StoreOption>();
  const [commissionDate, setCommissionDate] = useState(today());
  const [dueDate, setDueDate] = useState(today());
  const [action, setAction] = useState('');
  const { run, busy, message } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!store) return;
    void run(
      () =>
        api('/legal/safety-actions', {
          method: 'POST',
          body: { storeId: store.id, commissionDate, dueDate, action },
        }),
      () => {
        setAction('');
      },
    );
  };
  return (
    <details className="card action-block">
      <summary>Nouvelle action</summary>
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <StoreSelector
          label="Magasin"
          activeOnly
          onSelect={setStore}
          {...(store ? { hint: `Choisi : ${storeLabel(store)}` } : {})}
        />
        <div className="field">
          <label htmlFor="cs-date">Date de la commission</label>
          <input
            id="cs-date"
            type="date"
            value={commissionDate}
            onChange={(event) => {
              setCommissionDate(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="cs-action">Action demandée</label>
          <textarea
            id="cs-action"
            rows={2}
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="cs-echeance">Échéance</label>
          <input
            id="cs-echeance"
            type="date"
            value={dueDate}
            onChange={(event) => {
              setDueDate(event.target.value);
            }}
          />
        </div>
        <button type="submit" className="button-primary" disabled={busy || !store}>
          Créer l’action
        </button>
      </form>
    </details>
  );
}
