import { BANNER_LABELS, storeDetailSchema } from '@portail/shared';
import { useEffect, useId, useState } from 'react';
import { z } from 'zod';
import { api } from '../api/client';
import { storeLabel, type StoreOption } from './stores';

const listSchema = z.object({ items: z.array(storeDetailSchema) });

/** Recherche serveur (Gescode ou nom) : seuls les magasins du périmètre reviennent (le serveur filtre). */
function useStoreSearch(query: string, activeOnly: boolean) {
  const [results, setResults] = useState<StoreOption[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: '20', status: activeOnly ? 'active' : 'all' });
      if (query.trim()) params.set('q', query.trim());
      api(`/stores?${params.toString()}`, { schema: listSchema, signal: controller.signal })
        .then((data) => {
          setResults(data.items);
        })
        .catch(() => {
          // recherche interrompue ou réseau indisponible : la liste reste en l'état
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, activeOnly]);
  return results;
}

/**
 * Sélecteur de magasin (motif « combobox » ARIA) : saisie directe du Gescode ou du nom, flèches,
 * Entrée, Échap. Réutilisable partout ; un compte magasin n'y voit que son magasin.
 */
export function StoreSelector({
  label,
  onSelect,
  excludeIds = [],
  activeOnly = false,
  hint,
}: {
  label: string;
  onSelect: (store: StoreOption) => void;
  excludeIds?: readonly string[];
  activeOnly?: boolean;
  hint?: string;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(0);
  const results = useStoreSearch(query, activeOnly).filter(
    (store) => !excludeIds.includes(store.id),
  );

  function choose(store: StoreOption | undefined) {
    if (!store) return;
    onSelect(store);
    setQuery('');
    setOpen(false);
    setHighlighted(0);
  }

  return (
    <div className="field combobox">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="search"
        role="combobox"
        autoComplete="off"
        aria-expanded={open && results.length > 0}
        aria-controls={`${id}-liste`}
        aria-autocomplete="list"
        aria-activedescendant={
          open && results[highlighted] ? `${id}-option-${String(highlighted)}` : undefined
        }
        aria-describedby={hint ? `${id}-aide` : undefined}
        placeholder="Gescode ou nom"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
          setHighlighted(0);
        }}
        onFocus={() => {
          setOpen(true);
        }}
        onBlur={() => {
          // Laisse le temps au clic sur une option d'être pris en compte.
          setTimeout(() => {
            setOpen(false);
          }, 150);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
            setHighlighted((value) => Math.min(value + 1, results.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlighted((value) => Math.max(value - 1, 0));
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            choose(results[highlighted]);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      {hint && (
        <p id={`${id}-aide`} className="hint">
          {hint}
        </p>
      )}
      {open && results.length > 0 && (
        <ul id={`${id}-liste`} role="listbox" className="combobox-list" aria-label={label}>
          {results.map((store, index) => (
            <li
              key={store.id}
              id={`${id}-option-${String(index)}`}
              role="option"
              aria-selected={index === highlighted}
              className={
                index === highlighted ? 'combobox-option is-highlighted' : 'combobox-option'
              }
              onMouseDown={(event) => {
                event.preventDefault();
                choose(store);
              }}
            >
              <span>{storeLabel(store)}</span>
              <span className="list-meta">
                {BANNER_LABELS[store.banner]}
                {store.isActive ? '' : ' · inactif'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Sélection de plusieurs magasins : le sélecteur, plus la liste des magasins retenus. */
export function MultiStoreSelector({
  label,
  value,
  onChange,
}: {
  label: string;
  value: readonly StoreOption[];
  onChange: (stores: StoreOption[]) => void;
}) {
  return (
    <div className="multi-store">
      <StoreSelector
        label={label}
        excludeIds={value.map((store) => store.id)}
        onSelect={(store) => {
          onChange([...value, store]);
        }}
      />
      {value.length > 0 && (
        <ul className="chips" aria-label="Magasins retenus">
          {value.map((store) => (
            <li key={store.id} className="chip">
              <span>{storeLabel(store)}</span>
              <button
                type="button"
                className="chip-remove"
                aria-label={`Retirer ${storeLabel(store)}`}
                onClick={() => {
                  onChange(value.filter((item) => item.id !== store.id));
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
