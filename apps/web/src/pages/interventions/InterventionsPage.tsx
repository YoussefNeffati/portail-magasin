import {
  BANNER_LABELS,
  BANNERS,
  formatEuros,
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_SERVICES,
  INTERVENTION_STATUS_LABELS,
  INTERVENTION_STATUSES,
  interventionListResponseSchema,
  URGENCIES,
  URGENCY_LABELS,
  type Banner,
  type InterventionService,
  type InterventionStatus,
  type Urgency,
} from '@portail/shared';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { z } from 'zod';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { StoreSelector } from '../../components/StoreSelector';
import { useSavedState } from '../../components/useSavedState';
import { storeLabel, type StoreOption } from '../../components/stores';
import { usePeople } from '../referentials/usePeople';
import { formatDateTime, statusTone } from './labels';

const savedFiltersSchema = z.object({
  statuses: z.array(z.enum(INTERVENTION_STATUSES)),
  banner: z.union([z.enum(BANNERS), z.literal('')]),
  service: z.union([z.enum(INTERVENTION_SERVICES), z.literal('')]),
  urgency: z.union([z.enum(URGENCIES), z.literal('')]),
  sort: z.string().max(40),
});
type SavedFilters = z.infer<typeof savedFiltersSchema>;
const DEFAULT_FILTERS: SavedFilters = {
  statuses: [],
  banner: '',
  service: '',
  urgency: '',
  sort: 'createdAt:desc',
};

/** Suivi des demandes : stades cliquables, filtres, tri, recherche ; le serveur applique le périmètre. */
export function InterventionsPage() {
  const { hasPermission, session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const { people } = usePeople();
  // Filtres mémorisés côté serveur pour l'utilisateur (prompt 07, tâche 12).
  const [saved, setSaved] = useSavedState<SavedFilters>(
    'interventions.filters',
    DEFAULT_FILTERS,
    savedFiltersSchema,
  );
  // Espace Technique ou Informatique : le service vient de l'adresse (?service=), sinon du filtre mémorisé.
  const [searchParams, setSearchParams] = useSearchParams();
  const fromUrl = searchParams.get('service');
  const { statuses, banner, urgency, sort } = saved;
  const service: InterventionService | '' =
    fromUrl && (INTERVENTION_SERVICES as readonly string[]).includes(fromUrl)
      ? (fromUrl as InterventionService)
      : saved.service;
  const setStatuses = (value: InterventionStatus[]) => {
    setSaved({ ...saved, statuses: value });
  };
  const setBanner = (value: Banner | '') => {
    setSaved({ ...saved, banner: value });
  };
  const setService = (value: InterventionService | '') => {
    setSaved({ ...saved, service: value });
    setSearchParams(
      (params) => {
        if (value) params.set('service', value);
        else params.delete('service');
        return params;
      },
      { replace: true },
    );
  };
  const setUrgency = (value: Urgency | '') => {
    setSaved({ ...saved, urgency: value });
  };
  const setSort = (value: string) => {
    setSaved({ ...saved, sort: value });
  };
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [store, setStore] = useState<StoreOption>();
  const [manager, setManager] = useState('');
  const [director, setDirector] = useState('');
  const [page, setPage] = useState(1);

  const params = new URLSearchParams({
    page: String(page),
    pageSize: '30',
    sort: sort.split(':')[0] ?? 'createdAt',
    order: sort.split(':')[1] ?? 'desc',
  });
  if (statuses.length) params.set('statuses', statuses.join(','));
  const entries: [string, string][] = [
    ['q', q.trim()],
    ['from', from],
    ['to', to],
    ['storeIds', store?.id ?? ''],
    ['banner', banner],
    ['service', service],
    ['urgency', urgency],
    ['regionalManagerId', manager],
    ['regionalDirectorId', director],
  ];
  for (const [key, value] of entries) if (value) params.set(key, value);
  const { data, error } = useApi(
    `/interventions?${params.toString()}`,
    interventionListResponseSchema,
  );
  const exportParams = new URLSearchParams(params);
  exportParams.delete('page');
  exportParams.delete('pageSize');
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const reset = (setter: () => void) => {
    setter();
    setPage(1);
  };

  return (
    <section aria-labelledby="titre-demandes" className="page">
      <div className="page-header">
        <h1 id="titre-demandes">Demandes d’intervention</h1>
        <div className="actions">
          {hasPermission('stats') && (
            <Link className="button-secondary button-link" to="/interventions/analyses">
              Analyses
            </Link>
          )}
          <a
            className="button-secondary button-link"
            href={`/exports/interventions.xlsx?${exportParams.toString()}`}
            download
          >
            Exporter
          </a>
          {hasPermission('di.create') && (
            <Link className="button-primary button-link" to="/interventions/nouvelle">
              Nouvelle demande
            </Link>
          )}
        </div>
      </div>

      <div className="stage-chips" role="group" aria-label="Filtrer par stade">
        <button
          type="button"
          className="stage-chip"
          aria-pressed={statuses.length === 0}
          onClick={() => {
            reset(() => {
              setStatuses([]);
            });
          }}
        >
          Tous{' '}
          {data
            ? `(${String(Object.values(data.statusCounts).reduce((sum, count) => sum + count, 0))})`
            : ''}
        </button>
        {INTERVENTION_STATUSES.map((status) => {
          const count = data?.statusCounts[status] ?? 0;
          if (count === 0 && !statuses.includes(status)) return null;
          const active = statuses.includes(status);
          return (
            <button
              key={status}
              type="button"
              className={`stage-chip tone-${statusTone(status)}`}
              aria-pressed={active}
              onClick={() => {
                reset(() => {
                  setStatuses(
                    active ? statuses.filter((item) => item !== status) : [...statuses, status],
                  );
                });
              }}
            >
              {INTERVENTION_STATUS_LABELS[status]} ({count})
            </button>
          );
        })}
      </div>

      <details className="card filter-panel">
        <summary>Filtres et tri</summary>
        <div className="filters">
          <div className="field">
            <label htmlFor="di-recherche">Rechercher</label>
            <input
              id="di-recherche"
              type="search"
              placeholder="Numéro, magasin, description"
              value={q}
              onChange={(event) => {
                reset(() => {
                  setQ(event.target.value);
                });
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="di-du">Du</label>
            <input
              id="di-du"
              type="date"
              value={from}
              onChange={(event) => {
                reset(() => {
                  setFrom(event.target.value);
                });
              }}
            />
          </div>
          <div className="field">
            <label htmlFor="di-au">Au</label>
            <input
              id="di-au"
              type="date"
              value={to}
              onChange={(event) => {
                reset(() => {
                  setTo(event.target.value);
                });
              }}
            />
          </div>
          {!isStore && (
            <StoreSelector
              label="Magasin"
              onSelect={(value) => {
                reset(() => {
                  setStore(value);
                });
              }}
              {...(store ? { hint: `Filtré : ${storeLabel(store)}` } : {})}
            />
          )}
          {store && (
            <button
              type="button"
              className="button-ghost"
              onClick={() => {
                reset(() => {
                  setStore(undefined);
                });
              }}
            >
              Tous les magasins
            </button>
          )}
          {!isStore && (
            <div className="field">
              <label htmlFor="di-enseigne">Enseigne</label>
              <select
                id="di-enseigne"
                value={banner}
                onChange={(event) => {
                  reset(() => {
                    setBanner(event.target.value as Banner | '');
                  });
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
          )}
          <div className="field">
            <label htmlFor="di-service-filtre">Service</label>
            <select
              id="di-service-filtre"
              value={service}
              onChange={(event) => {
                reset(() => {
                  setService(event.target.value as InterventionService | '');
                });
              }}
            >
              <option value="">Tous</option>
              {INTERVENTION_SERVICES.map((value) => (
                <option key={value} value={value}>
                  {INTERVENTION_SERVICE_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="di-urgence-filtre">Urgence</label>
            <select
              id="di-urgence-filtre"
              value={urgency}
              onChange={(event) => {
                reset(() => {
                  setUrgency(event.target.value as Urgency | '');
                });
              }}
            >
              <option value="">Toutes</option>
              {URGENCIES.map((value) => (
                <option key={value} value={value}>
                  {URGENCY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
          {!isStore && (
            <>
              <div className="field">
                <label htmlFor="di-mr">MR</label>
                <select
                  id="di-mr"
                  value={manager}
                  onChange={(event) => {
                    reset(() => {
                      setManager(event.target.value);
                    });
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
                <label htmlFor="di-dr">DR</label>
                <select
                  id="di-dr"
                  value={director}
                  onChange={(event) => {
                    reset(() => {
                      setDirector(event.target.value);
                    });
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
            </>
          )}
          <div className="field">
            <label htmlFor="di-tri">Trier par</label>
            <select
              id="di-tri"
              value={sort}
              onChange={(event) => {
                reset(() => {
                  setSort(event.target.value);
                });
              }}
            >
              <option value="createdAt:desc">Plus récentes</option>
              <option value="createdAt:asc">Plus anciennes</option>
              <option value="urgency:asc">Urgence</option>
              <option value="number:asc">Numéro</option>
              <option value="store:asc">Magasin</option>
              <option value="status:asc">Stade</option>
            </select>
          </div>
        </div>
      </details>

      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <p className="muted" aria-live="polite">
            {data.total} demande(s){data.view === 'track' ? ' – suivi du stade uniquement' : ''}
          </p>
          <ul className="list" aria-label="Demandes">
            {data.items.map((item) => (
              <li key={item.id} className="list-item">
                <Link className="list-link" to={`/interventions/${item.id}`}>
                  <span className="list-title">
                    {item.number} – {item.store.gescode} {item.store.name}
                  </span>
                  <span className="list-meta">
                    {INTERVENTION_SERVICE_LABELS[item.service]}
                    {item.breakdownType ? ` · ${item.breakdownType}` : ''} ·{' '}
                    {formatDateTime(item.createdAt)}
                    {item.provider ? ` · ${item.provider.name}` : ''}
                    {item.amountExcludingTaxCents !== undefined &&
                    item.amountExcludingTaxCents !== null
                      ? ` · ${formatEuros(item.amountExcludingTaxCents)} HT`
                      : ''}
                  </span>
                  <span className="badges">
                    <span className={`badge tone-${statusTone(item.status)}`}>
                      {INTERVENTION_STATUS_LABELS[item.status]}
                    </span>
                    {(item.urgency === 'BLOCKING' || item.urgency === 'VERY_URGENT') && (
                      <span className="badge badge-warning">{URGENCY_LABELS[item.urgency]}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav className="pagination" aria-label="Pagination">
              <button
                type="button"
                className="button-secondary"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                Précédent
              </button>
              <span>
                Page {page} sur {pages}
              </span>
              <button
                type="button"
                className="button-secondary"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                Suivant
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
