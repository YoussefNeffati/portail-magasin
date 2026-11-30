import {
  EQUIPMENT_CONDITION_LABELS,
  EQUIPMENT_CONDITIONS,
  equipmentSchema,
  type EquipmentCondition,
  type EquipmentDto,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { z } from 'zod';
import { api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { ReferentialsNav } from './ReferentialsNav';

const schema = z.object({ items: z.array(equipmentSchema) });
const frenchDate = (value: string | null) =>
  value ? new Date(`${value}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : '—';

interface FormValues {
  type: string;
  brand: string;
  model: string;
  serialNumber: string;
  condition: EquipmentCondition;
  location: string;
  installedAt: string;
  warrantyEndsAt: string;
  notes: string;
}

function toForm(item?: EquipmentDto): FormValues {
  return {
    type: item?.type ?? '',
    brand: item?.brand ?? '',
    model: item?.model ?? '',
    serialNumber: item?.serialNumber ?? '',
    condition: item?.condition ?? 'IN_SERVICE',
    location: item?.location ?? '',
    installedAt: item?.installedAt ?? '',
    warrantyEndsAt: item?.warrantyEndsAt ?? '',
    notes: item?.notes ?? '',
  };
}

function EquipmentForm({
  store,
  item,
  onDone,
}: {
  store: StoreOption;
  item?: EquipmentDto;
  onDone: () => void;
}) {
  const [values, setValues] = useState(toForm(item));
  const [error, setError] = useState<string>();
  const set =
    (key: keyof FormValues) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setValues({ ...values, [key]: event.target.value });
    };
  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await api(item ? `/equipment/${item.id}` : '/equipment', {
        method: item ? 'PATCH' : 'POST',
        body: item ? values : { ...values, storeId: store.id },
      });
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }
  return (
    <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <h2>{item ? 'Modifier le matériel' : `Ajouter un matériel – ${storeLabel(store)}`}</h2>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="form-grid">
        <Field label="Type" required value={values.type} onChange={set('type')} />
        <Field label="Marque" value={values.brand} onChange={set('brand')} />
        <Field label="Modèle" value={values.model} onChange={set('model')} />
        <Field label="N° de série" value={values.serialNumber} onChange={set('serialNumber')} />
        <div className="field">
          <label htmlFor="eq-etat">État</label>
          <select id="eq-etat" value={values.condition} onChange={set('condition')}>
            {EQUIPMENT_CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {EQUIPMENT_CONDITION_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <Field label="Emplacement" value={values.location} onChange={set('location')} />
        <Field
          label="Mise en service"
          type="date"
          value={values.installedAt}
          onChange={set('installedAt')}
        />
        <Field
          label="Fin de garantie"
          type="date"
          value={values.warrantyEndsAt}
          onChange={set('warrantyEndsAt')}
        />
        <Field label="Notes" value={values.notes} onChange={set('notes')} />
      </div>
      <div className="actions">
        <button type="submit" className="button-primary">
          Enregistrer
        </button>
        <button type="button" className="button-secondary" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}

/** Inventaire du matériel par magasin, dans le périmètre de l'utilisateur. */
export function EquipmentPage() {
  const { hasPermission } = useAuth();
  const [store, setStore] = useState<StoreOption>();
  const [condition, setCondition] = useState<EquipmentCondition | ''>('');
  const [editing, setEditing] = useState<EquipmentDto | 'new'>();
  const params = new URLSearchParams();
  if (store) params.set('storeId', store.id);
  if (condition) params.set('condition', condition);
  const { data, error, reload } = useApi(`/equipment?${params.toString()}`, schema);
  const canEdit = hasPermission('inv.edit');

  return (
    <section aria-labelledby="titre-inventaire" className="page">
      <ReferentialsNav />
      <div className="page-header">
        <h1 id="titre-inventaire">Inventaire du matériel</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/equipment.xlsx?${params.toString()}`}
            download
          >
            Exporter
          </a>
          {canEdit && store && (
            <button
              type="button"
              className="button-primary"
              onClick={() => {
                setEditing('new');
              }}
            >
              Ajouter un matériel
            </button>
          )}
        </div>
      </div>
      <div className="filters">
        <StoreSelector
          label="Magasin"
          onSelect={setStore}
          hint={store ? `Filtré sur ${storeLabel(store)}` : 'Tous les magasins de votre périmètre'}
        />
        <div className="field">
          <label htmlFor="inv-etat">État</label>
          <select
            id="inv-etat"
            value={condition}
            onChange={(event) => {
              setCondition(event.target.value as EquipmentCondition | '');
            }}
          >
            <option value="">Tous</option>
            {EQUIPMENT_CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {EQUIPMENT_CONDITION_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        {store && (
          <button
            type="button"
            className="button-ghost"
            onClick={() => {
              setStore(undefined);
            }}
          >
            Tous les magasins
          </button>
        )}
      </div>
      {editing && store && (
        <EquipmentForm
          store={store}
          {...(editing === 'new' ? {} : { item: editing })}
          onDone={() => {
            setEditing(undefined);
            reload();
          }}
        />
      )}
      {editing && editing !== 'new' && !store && (
        <EquipmentForm
          store={{
            id: editing.storeId,
            gescode: editing.storeGescode,
            name: editing.storeName,
            banner: 'FRANPRIX',
            isActive: true,
          }}
          item={editing}
          onDone={() => {
            setEditing(undefined);
            reload();
          }}
        />
      )}
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <ul className="list" aria-label="Matériels">
          {data.items.map((item) => (
            <li key={item.id} className="list-item list-row">
              <div>
                <span className="list-title">
                  {item.type}
                  {item.brand ? ` – ${item.brand}` : ''}
                  {item.model ? ` ${item.model}` : ''}
                </span>
                <span className="list-meta">
                  {item.storeGescode} – {item.storeName} ·{' '}
                  {EQUIPMENT_CONDITION_LABELS[item.condition]}
                  {item.serialNumber ? ` · n° ${item.serialNumber}` : ''}
                  {item.location ? ` · ${item.location}` : ''} · mise en service{' '}
                  {frenchDate(item.installedAt)}
                </span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  className="button-ghost"
                  onClick={() => {
                    setEditing(item);
                  }}
                >
                  Modifier
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
