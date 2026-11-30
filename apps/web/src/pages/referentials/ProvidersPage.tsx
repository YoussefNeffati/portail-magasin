import {
  PROVIDER_SERVICE_LABELS,
  PROVIDER_SERVICES,
  providerSchema,
  type ProviderService,
} from '@portail/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { useReferentials } from '../admin/referentials';
import { ReferentialsNav } from './ReferentialsNav';

const schema = z.object({ items: z.array(providerSchema) });
type Sort = 'name' | 'service' | 'specialties' | 'status';
const COLUMNS: { key: Sort; label: string }[] = [
  { key: 'name', label: 'Nom' },
  { key: 'service', label: 'Service' },
  { key: 'specialties', label: 'Spécialités' },
  { key: 'status', label: 'État' },
];

/** Prestataires par service, triables par colonne (le tri est fait par le serveur). */
export function ProvidersPage() {
  const { hasPermission } = useAuth();
  const { entities } = useReferentials();
  const [service, setService] = useState<ProviderService | ''>('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const params = new URLSearchParams({ status, sort, order });
  if (service) params.set('service', service);
  if (q.trim()) params.set('q', q.trim());
  const { data, error } = useApi(`/providers?${params.toString()}`, schema);
  const entityName = (id: string | null) =>
    id ? (entities.find((entity) => entity.id === id)?.name ?? '—') : 'Partagé';

  return (
    <section aria-labelledby="titre-prestataires" className="page">
      <ReferentialsNav />
      <div className="page-header">
        <h1 id="titre-prestataires">Prestataires</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/providers.xlsx?${params.toString()}`}
            download
          >
            Exporter
          </a>
          {hasPermission('presta.edit') && (
            <Link className="button-primary button-link" to="/referentiels/prestataires/nouveau">
              Nouveau prestataire
            </Link>
          )}
        </div>
      </div>
      <form
        className="filters"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <div className="field">
          <label htmlFor="p-recherche">Rechercher</label>
          <input
            id="p-recherche"
            type="search"
            placeholder="Nom ou spécialité"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="p-service">Service</label>
          <select
            id="p-service"
            value={service}
            onChange={(event) => {
              setService(event.target.value as ProviderService | '');
            }}
          >
            <option value="">Tous</option>
            {PROVIDER_SERVICES.map((value) => (
              <option key={value} value={value}>
                {PROVIDER_SERVICE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="p-etat">État</label>
          <select
            id="p-etat"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as typeof status);
            }}
          >
            <option value="active">Actifs</option>
            <option value="inactive">Inactifs</option>
            <option value="all">Tous</option>
          </select>
        </div>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <div
          className="table-wrapper"
          role="region"
          aria-label="Liste des prestataires"
          tabIndex={0}
        >
          <table className="table">
            <caption className="visually-hidden">
              {data.items.length} prestataire(s), triés par{' '}
              {COLUMNS.find((column) => column.key === sort)?.label.toLowerCase()}
            </caption>
            <thead>
              <tr>
                {COLUMNS.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    aria-sort={
                      sort === column.key ? (order === 'asc' ? 'ascending' : 'descending') : 'none'
                    }
                  >
                    <button
                      type="button"
                      className="sort-button"
                      onClick={() => {
                        setOrder(sort === column.key && order === 'asc' ? 'desc' : 'asc');
                        setSort(column.key);
                      }}
                    >
                      {column.label}
                      <span aria-hidden="true">
                        {sort === column.key ? (order === 'asc' ? ' ▲' : ' ▼') : ''}
                      </span>
                    </button>
                  </th>
                ))}
                <th scope="col">Entité</th>
                <th scope="col">Contact</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((provider) => (
                <tr key={provider.id}>
                  <td>
                    <Link to={`/referentiels/prestataires/${provider.id}`}>{provider.name}</Link>
                  </td>
                  <td>{PROVIDER_SERVICE_LABELS[provider.service]}</td>
                  <td>{provider.specialties.join(', ')}</td>
                  <td>{provider.isActive ? 'Actif' : 'Inactif'}</td>
                  <td>{entityName(provider.legalEntityId)}</td>
                  <td>{provider.contacts[0]?.name ?? provider.phone ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
