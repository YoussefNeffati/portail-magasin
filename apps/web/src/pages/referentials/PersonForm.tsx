import {
  BANNER_LABELS,
  BANNERS,
  PERSON_ROLE_LABELS,
  PERSON_ROLES_ORG,
  type Banner,
  type PersonDto,
  type PersonInput,
  type PersonRole,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { ApiClientError, errorMessage } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { useReferentials } from '../admin/referentials';
import { usePeople } from './usePeople';

interface PersonFormValues {
  firstName: string;
  lastName: string;
  role: PersonRole;
  jobTitle: string;
  email: string;
  phone: string;
  banner: Banner | '';
  legalEntityId: string;
  managerId: string;
}

export function PersonForm({
  initial,
  onSubmit,
  submitLabel,
}: {
  initial?: PersonDto;
  onSubmit: (input: PersonInput) => Promise<void>;
  submitLabel: string;
}) {
  const { entities } = useReferentials();
  const { people } = usePeople();
  const [values, setValues] = useState<PersonFormValues>({
    firstName: initial?.firstName ?? '',
    lastName: initial?.lastName ?? '',
    role: initial?.role ?? 'REGIONAL_MANAGER',
    jobTitle: initial?.jobTitle ?? '',
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    banner: initial?.banner ?? '',
    legalEntityId: initial?.legalEntityId ?? '',
    managerId: initial?.manager?.id ?? '',
  });
  const [error, setError] = useState<ApiClientError | string>();
  const set =
    (key: keyof typeof values) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setValues({ ...values, [key]: event.target.value });
    };
  const fieldError = (path: string) =>
    error instanceof ApiClientError ? error.fieldMessage(path) : undefined;
  const directors = people.filter(
    (person) =>
      person.role === 'REGIONAL_DIRECTOR' &&
      person.isActive &&
      person.legalEntityId === values.legalEntityId &&
      person.id !== initial?.id,
  );

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    try {
      await onSubmit({
        ...values,
        banner: values.banner || null,
        legalEntityId: values.legalEntityId || null,
        managerId: values.role === 'REGIONAL_MANAGER' ? values.managerId || null : null,
      });
    } catch (caught) {
      setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
    }
  }

  return (
    <form className="card form" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
      <div className="form-grid">
        <Field
          label="Prénom"
          required
          value={values.firstName}
          onChange={set('firstName')}
          error={fieldError('firstName')}
        />
        <Field
          label="Nom"
          required
          value={values.lastName}
          onChange={set('lastName')}
          error={fieldError('lastName')}
        />
        <div className="field">
          <label htmlFor="fiche-role">Rôle</label>
          <select id="fiche-role" value={values.role} onChange={set('role')}>
            {PERSON_ROLES_ORG.map((role) => (
              <option key={role} value={role}>
                {PERSON_ROLE_LABELS[role]}
              </option>
            ))}
          </select>
          {fieldError('role') && <p className="field-error">{fieldError('role')}</p>}
        </div>
        <Field label="Fonction" value={values.jobTitle} onChange={set('jobTitle')} />
        <Field
          label="E-mail"
          type="email"
          value={values.email}
          onChange={set('email')}
          error={fieldError('email')}
        />
        <Field label="Téléphone" type="tel" value={values.phone} onChange={set('phone')} />
        <div className="field">
          <label htmlFor="fiche-enseigne">Enseigne</label>
          <select id="fiche-enseigne" value={values.banner} onChange={set('banner')}>
            <option value="">—</option>
            {BANNERS.map((banner) => (
              <option key={banner} value={banner}>
                {BANNER_LABELS[banner]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="fiche-entite">Entité</label>
          <select
            id="fiche-entite"
            value={values.legalEntityId}
            onChange={(event) => {
              setValues({ ...values, legalEntityId: event.target.value, managerId: '' });
            }}
          >
            <option value="">Siège commun aux entités</option>
            {entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.name}
              </option>
            ))}
          </select>
          {fieldError('legalEntityId') && (
            <p className="field-error">{fieldError('legalEntityId')}</p>
          )}
        </div>
        {values.role === 'REGIONAL_MANAGER' && (
          <div className="field">
            <label htmlFor="fiche-dr">DR</label>
            <select id="fiche-dr" value={values.managerId} onChange={set('managerId')}>
              <option value="">Sans DR</option>
              {directors.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.firstName} {person.lastName}
                </option>
              ))}
            </select>
            {fieldError('managerId') && <p className="field-error">{fieldError('managerId')}</p>}
          </div>
        )}
      </div>
      <button type="submit" className="button-primary">
        {submitLabel}
      </button>
    </form>
  );
}
