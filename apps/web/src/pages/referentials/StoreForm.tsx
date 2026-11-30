import {
  BANNER_LABELS,
  BANNERS,
  type Banner,
  type StoreDetail,
  type StoreInput,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { ApiClientError, errorMessage } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { useReferentials } from '../admin/referentials';
import { usePeople } from './usePeople';

/** Formulaire de magasin (création et modification), validé par le serveur. */
const defaultBanner: Banner = 'FRANPRIX';

export function StoreForm({
  initial,
  onSubmit,
  submitLabel,
}: {
  initial?: StoreDetail;
  onSubmit: (input: StoreInput) => Promise<void>;
  submitLabel: string;
}) {
  const { entities } = useReferentials();
  const { people } = usePeople();
  const [values, setValues] = useState({
    gescode: initial?.gescode ?? '',
    name: initial?.name ?? '',
    tradeName: initial?.tradeName ?? '',
    banner: initial?.banner ?? defaultBanner,
    legalEntityId: initial?.legalEntityId ?? '',
    addressLine: initial?.addressLine ?? '',
    postalCode: initial?.postalCode ?? '',
    city: initial?.city ?? '',
    phone: initial?.phone ?? '',
    email: initial?.email ?? '',
    openingHours: initial?.openingHours ?? '',
    regionalManagerId: initial?.regionalManager?.id ?? '',
    hrOfficerId: initial?.hrOfficer?.id ?? '',
    mutualInsuranceScheme: initial?.mutualInsuranceScheme ?? '',
    collectiveAgreement: initial?.collectiveAgreement ?? '',
  });
  const [error, setError] = useState<ApiClientError | string>();
  const [saving, setSaving] = useState(false);
  const set =
    (key: keyof typeof values) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setValues({ ...values, [key]: event.target.value });
    };
  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;
  const managers = people.filter(
    (person) =>
      person.role === 'REGIONAL_MANAGER' &&
      person.isActive &&
      person.legalEntityId === values.legalEntityId,
  );
  const officers = people.filter(
    (person) =>
      person.role === 'HR_OFFICER' &&
      person.isActive &&
      (person.legalEntityId === null || person.legalEntityId === values.legalEntityId),
  );

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setSaving(true);
    try {
      await onSubmit({
        ...values,
        regionalManagerId: values.regionalManagerId || null,
        hrOfficerId: values.hrOfficerId || null,
      });
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
      <div className="form-grid">
        {!initial && (
          <Field
            label="Gescode"
            inputMode="numeric"
            required
            value={values.gescode}
            onChange={set('gescode')}
            error={fieldError('gescode')}
          />
        )}
        <Field
          label="Nom"
          required
          value={values.name}
          onChange={set('name')}
          error={fieldError('name')}
        />
        <Field label="Nom commercial" value={values.tradeName} onChange={set('tradeName')} />
        <div className="field">
          <label htmlFor="magasin-enseigne">Enseigne</label>
          <select id="magasin-enseigne" value={values.banner} onChange={set('banner')}>
            {BANNERS.map((banner) => (
              <option key={banner} value={banner}>
                {BANNER_LABELS[banner]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="magasin-entite">Entité juridique</label>
          <select
            id="magasin-entite"
            required
            value={values.legalEntityId}
            onChange={(event) => {
              setValues({ ...values, legalEntityId: event.target.value, regionalManagerId: '' });
            }}
          >
            <option value="">Choisir</option>
            {entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.name}
              </option>
            ))}
          </select>
        </div>
        <Field
          label="Adresse"
          autoComplete="street-address"
          value={values.addressLine}
          onChange={set('addressLine')}
        />
        <Field
          label="Code postal"
          autoComplete="postal-code"
          inputMode="numeric"
          value={values.postalCode}
          onChange={set('postalCode')}
        />
        <Field
          label="Ville"
          autoComplete="address-level2"
          value={values.city}
          onChange={set('city')}
        />
        <Field label="Téléphone" type="tel" value={values.phone} onChange={set('phone')} />
        <Field
          label="E-mail du magasin"
          type="email"
          value={values.email}
          onChange={set('email')}
          error={fieldError('email')}
        />
        <div className="field">
          <label htmlFor="magasin-mr">MR</label>
          <select
            id="magasin-mr"
            value={values.regionalManagerId}
            onChange={set('regionalManagerId')}
            aria-describedby="magasin-mr-aide"
          >
            <option value="">Aucun</option>
            {managers.map((person) => (
              <option key={person.id} value={person.id}>
                {person.firstName} {person.lastName}
              </option>
            ))}
          </select>
          <p id="magasin-mr-aide" className="hint">
            MR de la même entité ; le DR est celui du MR.
          </p>
          {fieldError('regionalManagerId') && (
            <p className="field-error">{fieldError('regionalManagerId')}</p>
          )}
        </div>
        <div className="field">
          <label htmlFor="magasin-rh">Chargé(e) RH</label>
          <select id="magasin-rh" value={values.hrOfficerId} onChange={set('hrOfficerId')}>
            <option value="">Aucun(e)</option>
            {officers.map((person) => (
              <option key={person.id} value={person.id}>
                {person.firstName} {person.lastName}
              </option>
            ))}
          </select>
        </div>
        <Field
          label="Régime de mutuelle"
          value={values.mutualInsuranceScheme}
          onChange={set('mutualInsuranceScheme')}
        />
        <Field
          label="Convention collective"
          value={values.collectiveAgreement}
          onChange={set('collectiveAgreement')}
        />
      </div>
      <div className="field">
        <label htmlFor="magasin-horaires">Horaires</label>
        <textarea
          id="magasin-horaires"
          rows={3}
          value={values.openingHours}
          onChange={set('openingHours')}
        />
      </div>
      <button type="submit" className="button-primary" disabled={saving}>
        {submitLabel}
      </button>
    </form>
  );
}
