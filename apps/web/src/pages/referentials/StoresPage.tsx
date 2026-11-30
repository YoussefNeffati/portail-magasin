import { BANNER_LABELS, BANNERS, storeDetailSchema, type Banner } from '@portail/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { ReferentialsNav } from './ReferentialsNav';
import { usePeople } from './usePeople';

const schema = z.object({ items: z.array(storeDetailSchema) });

export function StoresPage() {
  const { hasPermission } = useAuth();
  const { people } = usePeople();
  const [q, setQ] = useState('');
  const [banner, setBanner] = useState<Banner | ''>('');
  const [manager, setManager] = useState('');
  const [director, setDirector] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const params = new URLSearchParams({ status });
  if (q.trim()) params.set('q', q.trim());
  if (banner) params.set('banner', banner);
  if (manager) params.set('regionalManagerId', manager);
  if (director) params.set('regionalDirectorId', director);
  const { data, error } = useApi(`/stores?${params.toString()}`, schema);

  return (
    <section aria-labelledby="titre-magasins" className="page">
      <ReferentialsNav />
      <div className="page-header">
        <h1 id="titre-magasins">Magasins</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/stores.xlsx?${params.toString()}`}
            download
          >
            Exporter
          </a>
          {hasPermission('admin') && (
            <Link className="button-primary button-link" to="/referentiels/magasins/nouveau">
              Nouveau magasin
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
          <label htmlFor="f-recherche">Rechercher</label>
          <input
            id="f-recherche"
            type="search"
            placeholder="Gescode, nom ou ville"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="f-enseigne">Enseigne</label>
          <select
            id="f-enseigne"
            value={banner}
            onChange={(event) => {
              setBanner(event.target.value as Banner | '');
            }}
          >
            <option value="">Toutes</option>
            {BANNERS.map((value) => (
              <option key={value} value={value}>
                {BANNER_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-mr">MR</label>
          <select
            id="f-mr"
            value={manager}
            onChange={(event) => {
              setManager(event.target.value);
            }}
          >
            <option value="">Tous</option>
            {people
              .filter((person) => person.role === 'REGIONAL_MANAGER')
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.firstName} {person.lastName}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-dr">DR</label>
          <select
            id="f-dr"
            value={director}
            onChange={(event) => {
              setDirector(event.target.value);
            }}
          >
            <option value="">Tous</option>
            {people
              .filter((person) => person.role === 'REGIONAL_DIRECTOR')
              .map((person) => (
                <option key={person.id} value={person.id}>
                  {person.firstName} {person.lastName}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-etat">État</label>
          <select
            id="f-etat"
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
        <>
          <p className="muted" aria-live="polite">
            {data.items.length} magasin(s)
          </p>
          <ul className="list" aria-label="Magasins">
            {data.items.map((store) => (
              <li key={store.id} className="list-item">
                <Link className="list-link" to={`/referentiels/magasins/${store.id}`}>
                  <span className="list-title">
                    {store.gescode} – {store.name}
                  </span>
                  <span className="list-meta">
                    {BANNER_LABELS[store.banner]}
                    {store.city ? ` · ${store.city}` : ''}
                    {store.regionalManager
                      ? ` · MR : ${store.regionalManager.firstName} ${store.regionalManager.lastName}`
                      : ' · sans MR'}
                  </span>
                  {!store.isActive && <span className="badge badge-muted">Inactif</span>}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
