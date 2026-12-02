import {
  CONTENT_KIND_LABELS,
  CONTENT_KINDS,
  CONTENT_SPACE_LABELS,
  CONTENT_SPACES,
  CONTENT_STATUS_LABELS,
  contentDetailSchema,
  contentKindSchema,
  contentSpaceSchema,
  contentSummarySchema,
  contentVersionSchema,
  type ContentKind,
  type ContentSpace,
  type ContentStatus,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Markdown } from '../../components/Markdown';
import { SortableHeader } from '../../components/SortableHeader';
import { sortRows, type SortState } from '../../components/sorting';
import { useSavedState } from '../../components/useSavedState';
import { useRecordRecent } from '../home/recent';
import { useAction } from '../interventions/useAction';

const listSchema = z.object({ items: z.array(contentSummarySchema) });
const structureSchema = z.object({ created: z.number(), existing: z.number() });
const versionsSchema = z.object({ items: z.array(contentVersionSchema) });
const versionBodySchema = z.object({ version: z.number(), title: z.string(), body: z.string() });
const filtersSchema = z.object({
  space: z.union([contentSpaceSchema, z.literal('')]),
  kind: z.union([contentKindSchema, z.literal('')]),
});
type Column = 'title' | 'space' | 'kind' | 'updatedAt';

const dateTime = (value: string) =>
  new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

/** Procédures, fiches et pages : liste filtrable et triable, filtres mémorisés. */
export function ContentsPage() {
  const { hasPermission } = useAuth();
  const [filters, setFilters] = useSavedState<z.infer<typeof filtersSchema>>(
    'contents.filters',
    { space: '', kind: '' },
    filtersSchema,
  );
  const [sort, setSort] = useState<SortState<Column>>({ key: 'title', order: 'asc' });
  // « Procédures » d'un espace (onglet de l'espace) : `?espace=HR` prime sur le filtre retenu.
  const [searchParams, setSearchParams] = useSearchParams();
  const fromUrl = contentSpaceSchema.safeParse(searchParams.get('espace'));
  const space = fromUrl.success ? fromUrl.data : filters.space;
  const [structureResult, setStructureResult] = useState<string>();
  const params = new URLSearchParams();
  if (space) params.set('space', space);
  if (filters.kind) params.set('kind', filters.kind);
  const { data, error, reload } = useApi(`/contents?${params.toString()}`, listSchema);
  const structure = useAction(reload);
  const rows = sortRows(data?.items ?? [], sort, (row, key) =>
    key === 'space' ? CONTENT_SPACE_LABELS[row.space] : key === 'kind' ? row.kind : row[key],
  );
  return (
    <section aria-labelledby="titre-contenus" className="page">
      <div className="page-header">
        <h1 id="titre-contenus">
          Procédures et fiches
          {fromUrl.success &&
            fromUrl.data !== 'GENERAL' &&
            ` – ${CONTENT_SPACE_LABELS[fromUrl.data]}`}
        </h1>
        {hasPermission('admin') && (
          <button
            type="button"
            className="button-secondary"
            disabled={structure.busy}
            onClick={() =>
              void structure.run(async () => {
                const result = await api('/contents/structure', {
                  method: 'POST',
                  schema: structureSchema,
                });
                setStructureResult(
                  result.created === 0
                    ? 'L’arborescence est complète : aucune page à créer.'
                    : `${String(result.created)} page(s) créée(s) en attente de rédaction.`,
                );
              })
            }
          >
            Créer l’arborescence
          </button>
        )}
        {hasPermission('content.edit') && (
          <Link className="button-primary button-link" to="/contenus/nouveau">
            Nouvelle page
          </Link>
        )}
      </div>
      {structure.message && <Alert tone="error">{structure.message}</Alert>}
      {structureResult && <Alert tone="success">{structureResult}</Alert>}
      <div className="filters card">
        <div className="field">
          <label htmlFor="contenus-espace">Espace</label>
          <select
            id="contenus-espace"
            value={space}
            onChange={(event) => {
              setFilters({ ...filters, space: event.target.value as ContentSpace | '' });
              if (fromUrl.success) setSearchParams({});
            }}
          >
            <option value="">Tous</option>
            {CONTENT_SPACES.map((space) => (
              <option key={space} value={space}>
                {CONTENT_SPACE_LABELS[space]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="contenus-type">Type</label>
          <select
            id="contenus-type"
            value={filters.kind}
            onChange={(event) => {
              setFilters({ ...filters, kind: event.target.value as ContentKind | '' });
            }}
          >
            <option value="">Tous</option>
            {CONTENT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {CONTENT_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucun contenu.</p>}
      {rows.length > 0 && (
        <div className="table-wrapper" role="region" aria-label="Liste des contenus" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <SortableHeader column="title" label="Titre" sort={sort} onSort={setSort} />
                <SortableHeader column="space" label="Espace" sort={sort} onSort={setSort} />
                <SortableHeader column="kind" label="Type" sort={sort} onSort={setSort} />
                <SortableHeader
                  column="updatedAt"
                  label="Mis à jour"
                  sort={sort}
                  onSort={setSort}
                />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Link to={`/contenus/${row.space}/${row.slug}`}>{row.title}</Link>
                    {row.status === 'PENDING' && (
                      <span className="badge badge-warning">{CONTENT_STATUS_LABELS.PENDING}</span>
                    )}
                  </td>
                  <td>{CONTENT_SPACE_LABELS[row.space]}</td>
                  <td>{CONTENT_KIND_LABELS[row.kind]}</td>
                  <td>{dateTime(row.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Lecture d'un contenu : rendu Markdown assaini, bandeau si en attente de validation. */
export function ContentViewPage() {
  const { space = '', slug = '' } = useParams();
  const { data, error } = useApi(`/contents/${space}/${slug}`, contentDetailSchema);
  useRecordRecent(
    data && {
      type: 'content',
      resourceId: data.id,
      label: data.title,
      link: `/contenus/${data.space}/${data.slug}`,
    },
  );
  return (
    <section aria-labelledby="titre-contenu" className="page">
      <p>
        <Link to="/contenus">← Procédures et fiches</Link>
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <div className="page-header">
            <h1 id="titre-contenu">{data.title}</h1>
            {data.canEdit && (
              <Link
                className="button-secondary button-link"
                to={`/contenus/${data.space}/${data.slug}/modifier`}
              >
                Modifier
              </Link>
            )}
          </div>
          {data.status === 'PENDING' && (
            <Alert tone="info">
              Contenu en attente de validation par le service : il peut encore évoluer.
            </Alert>
          )}
          <p className="muted">
            {CONTENT_SPACE_LABELS[data.space]} · {CONTENT_KIND_LABELS[data.kind]} · version{' '}
            {data.version}, mise à jour le {dateTime(data.updatedAt)} par {data.updatedBy}
          </p>
          <Markdown source={data.body} className="card" />
        </>
      )}
    </section>
  );
}

interface Draft {
  space: ContentSpace;
  slug: string;
  title: string;
  kind: ContentKind;
  banner: 'FRANPRIX' | 'MONOP' | null;
  order: number;
  status: ContentStatus;
  body: string;
  note: string;
}

const EMPTY: Draft = {
  space: 'GENERAL',
  slug: '',
  title: '',
  kind: 'PROCEDURE',
  banner: null,
  order: 0,
  status: 'PENDING',
  body: '',
  note: '',
};

/** Création et modification : aperçu, historique des versions et retour arrière. */
export function ContentEditorPage() {
  const { space, slug } = useParams();
  const existing = space && slug ? `/contents/${space}/${slug}` : null;
  const { data } = useApi(existing, contentDetailSchema);
  if (existing && !data) return <p className="muted">Chargement…</p>;
  return (
    <ContentEditor
      key={data ? `${data.id}:${String(data.version)}` : 'nouveau'}
      initial={
        data
          ? {
              space: data.space,
              slug: data.slug,
              title: data.title,
              kind: data.kind,
              banner: data.banner,
              order: data.order,
              status: data.status,
              body: data.body,
              note: '',
            }
          : EMPTY
      }
      isNew={!data}
    />
  );
}

function ContentEditor({ initial, isNew }: { initial: Draft; isNew: boolean }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initial);
  const [preview, setPreview] = useState(false);
  const { run, busy, message, fieldError } = useAction(() => undefined);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft({ ...draft, [key]: value });
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run(async () => {
      const saved = contentDetailSchema.parse(
        await api('/contents', {
          method: 'PUT',
          body: { ...draft, note: draft.note || null },
        }),
      );
      await navigate(`/contenus/${saved.space}/${saved.slug}`);
    });
  };
  return (
    <section aria-labelledby="titre-editeur" className="page">
      <h1 id="titre-editeur">{isNew ? 'Nouvelle page' : `Modifier « ${initial.title} »`}</h1>
      <form className="form card" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="editeur-espace">Espace</label>
          <select
            id="editeur-espace"
            value={draft.space}
            disabled={!isNew}
            onChange={(event) => {
              set('space', event.target.value as ContentSpace);
            }}
          >
            {CONTENT_SPACES.map((value) => (
              <option key={value} value={value}>
                {CONTENT_SPACE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <Field
          label="Identifiant de la page"
          hint="Minuscules, chiffres et tirets (ex. ouverture-du-magasin)."
          value={draft.slug}
          disabled={!isNew}
          error={fieldError('slug')}
          onChange={(event) => {
            set('slug', event.target.value);
          }}
        />
        <Field
          label="Titre"
          value={draft.title}
          error={fieldError('title')}
          onChange={(event) => {
            set('title', event.target.value);
          }}
        />
        <div className="field">
          <label htmlFor="editeur-type">Type</label>
          <select
            id="editeur-type"
            value={draft.kind}
            onChange={(event) => {
              set('kind', event.target.value as ContentKind);
            }}
          >
            {CONTENT_KINDS.map((value) => (
              <option key={value} value={value}>
                {CONTENT_KIND_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="editeur-enseigne">Enseigne</label>
          <select
            id="editeur-enseigne"
            value={draft.banner ?? ''}
            onChange={(event) => {
              set('banner', (event.target.value || null) as Draft['banner']);
            }}
          >
            <option value="">Toutes</option>
            <option value="FRANPRIX">Franprix</option>
            <option value="MONOP">Monop’</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="editeur-statut">Statut</label>
          <select
            id="editeur-statut"
            value={draft.status}
            onChange={(event) => {
              set('status', event.target.value as ContentStatus);
            }}
          >
            <option value="PENDING">{CONTENT_STATUS_LABELS.PENDING}</option>
            <option value="VALIDATED">{CONTENT_STATUS_LABELS.VALIDATED}</option>
          </select>
        </div>
        <div className="tabs" role="group" aria-label="Mode d’édition">
          <button
            type="button"
            className="button-ghost"
            aria-pressed={!preview}
            onClick={() => {
              setPreview(false);
            }}
          >
            Texte
          </button>
          <button
            type="button"
            className="button-ghost"
            aria-pressed={preview}
            onClick={() => {
              setPreview(true);
            }}
          >
            Aperçu
          </button>
        </div>
        {preview ? (
          <Markdown source={draft.body} className="card preview" />
        ) : (
          <div className="field">
            <label htmlFor="editeur-texte">Texte (Markdown)</label>
            <textarea
              id="editeur-texte"
              rows={16}
              value={draft.body}
              aria-describedby="editeur-texte-aide"
              onChange={(event) => {
                set('body', event.target.value);
              }}
            />
            <p id="editeur-texte-aide" className="hint">
              Titres avec #, listes avec -, liens [texte](https://…). Le HTML n’est pas interprété.
            </p>
          </div>
        )}
        <Field
          label="Note de version (facultative)"
          value={draft.note}
          onChange={(event) => {
            set('note', event.target.value);
          }}
        />
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            Enregistrer une nouvelle version
          </button>
        </div>
      </form>
      {!isNew && <Versions space={initial.space} slug={initial.slug} />}
    </section>
  );
}

function Versions({ space, slug }: { space: ContentSpace; slug: string }) {
  const navigate = useNavigate();
  const { data, error } = useApi(`/contents/${space}/${slug}/versions`, versionsSchema);
  const [shown, setShown] = useState<number>();
  const version = useApi(
    shown === undefined ? null : `/contents/${space}/${slug}/versions/${String(shown)}`,
    versionBodySchema,
  );
  const { run, busy, message } = useAction(() => undefined);
  return (
    <section aria-labelledby="titre-versions" className="card">
      <h2 id="titre-versions">Historique des versions</h2>
      {(error ?? message) && <Alert tone="error">{error ?? message}</Alert>}
      <ul className="list">
        {data?.items.map((item) => (
          <li key={item.version} className="list-item row">
            <span>
              <strong>Version {item.version}</strong> – {item.title}
              <span className="muted block">
                {dateTime(item.createdAt)} par {item.createdBy} ·{' '}
                {CONTENT_STATUS_LABELS[item.status]}
                {item.note ? ` · ${item.note}` : ''}
              </span>
            </span>
            <span className="actions">
              <button
                type="button"
                className="button-ghost"
                onClick={() => {
                  setShown(item.version);
                }}
              >
                Voir
              </button>
              <button
                type="button"
                className="button-secondary"
                disabled={busy}
                onClick={() => {
                  void run(async () => {
                    await api(`/contents/${space}/${slug}/restore`, {
                      method: 'POST',
                      body: { version: item.version },
                    });
                    await navigate(`/contenus/${space}/${slug}`);
                  });
                }}
              >
                Revenir à cette version
              </button>
            </span>
          </li>
        ))}
      </ul>
      {version.data && (
        <div className="card">
          <h3>
            Version {version.data.version} – {version.data.title}
          </h3>
          <Markdown source={version.data.body} />
        </div>
      )}
    </section>
  );
}
