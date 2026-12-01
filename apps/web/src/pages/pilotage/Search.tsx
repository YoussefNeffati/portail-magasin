import { SEARCH_GROUP_LABELS, SEARCH_GROUPS, searchResponseSchema } from '@portail/shared';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';

/** Vrai si la touche est tapée dans un champ de saisie (où « / » doit rester un caractère). */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * Champ de recherche globale de l'en-tête. Raccourcis : Ctrl+K (ou ⌘K) partout, « / » hors d'un
 * champ de saisie. Les résultats sont filtrés par le serveur, module par module.
 */
export function GlobalSearch() {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const shortcut =
        ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') ||
        (event.key === '/' && !typing(event.target));
      if (!shortcut) return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (q.trim().length < 2) return;
    void navigate(`/recherche?q=${encodeURIComponent(q.trim())}`);
  };
  return (
    <form role="search" className="global-search" onSubmit={submit}>
      <label htmlFor="recherche-globale" className="visually-hidden">
        Rechercher dans le portail
      </label>
      <input
        id="recherche-globale"
        ref={input}
        type="search"
        placeholder="Rechercher (Ctrl+K)"
        aria-keyshortcuts="Control+K /"
        value={q}
        onChange={(event) => {
          setQ(event.target.value);
        }}
      />
    </form>
  );
}

export function SearchPage() {
  const [params] = useSearchParams();
  const q = (params.get('q') ?? '').trim();
  const { data, error, loading } = useApi(
    q.length >= 2 ? `/search?q=${encodeURIComponent(q)}` : null,
    searchResponseSchema,
  );
  return (
    <section aria-labelledby="titre-recherche" className="page">
      <h1 id="titre-recherche">Recherche{q ? ` : « ${q} »` : ''}</h1>
      {q.length < 2 && <p className="muted">Saisissez au moins deux caractères.</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {loading && (
        <p role="status" className="muted">
          Recherche…
        </p>
      )}
      {data?.items.length === 0 && <p className="muted">Aucun résultat dans votre périmètre.</p>}
      {SEARCH_GROUPS.map((group) => {
        const items = data?.items.filter((item) => item.group === group) ?? [];
        if (items.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`resultats-${group}`} className="card">
            <h2 id={`resultats-${group}`}>{SEARCH_GROUP_LABELS[group]}</h2>
            <ul className="list">
              {items.map((item) => (
                <li key={`${group}:${item.id}`} className="list-item">
                  <Link to={item.link}>{item.title}</Link>
                  {item.subtitle && <span className="muted block">{item.subtitle}</span>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </section>
  );
}
