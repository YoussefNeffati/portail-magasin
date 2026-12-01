import {
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPES,
  documentSchema,
  documentTypeSchema,
  type DocumentDto,
  type DocumentType,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { api } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { SortableHeader } from '../../components/SortableHeader';
import { sortRows, type SortState } from '../../components/sorting';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel, type StoreOption } from '../../components/stores';
import { useSavedState } from '../../components/useSavedState';
import { formatDay, today } from '../finance/finance-utils';
import { useAction } from '../interventions/useAction';
import { openDocument } from './documents';

const listSchema = z.object({ items: z.array(documentSchema) });
const duerpSchema = z.object({ document: documentSchema.nullable() });
const typeFilterSchema = z.union([documentTypeSchema, z.literal('')]);
type Column = 'title' | 'type' | 'store' | 'documentDate';

export function DocumentsPage() {
  const { hasPermission } = useAuth();
  const [searchParams] = useSearchParams();
  const fromSearch = typeFilterSchema.safeParse(searchParams.get('type') ?? '');
  const [savedType, setType] = useSavedState<DocumentType | ''>(
    'documents.type',
    '',
    typeFilterSchema,
  );
  const type = fromSearch.success && fromSearch.data ? fromSearch.data : savedType;
  const [sort, setSort] = useState<SortState<Column>>({ key: 'title', order: 'asc' });
  const { data, error, reload } = useApi(`/documents${type ? `?type=${type}` : ''}`, listSchema);
  const { run, message } = useAction(() => undefined);
  const rows = sortRows(data?.items ?? [], sort, (row, key) =>
    key === 'store'
      ? (row.store?.gescode ?? null)
      : key === 'type'
        ? DOCUMENT_TYPE_LABELS[row.type]
        : row[key],
  );
  return (
    <section aria-labelledby="titre-documents" className="page">
      <h1 id="titre-documents">Documents</h1>
      <Duerp />
      <Printables />
      <div className="filters card">
        <div className="field">
          <label htmlFor="documents-type">Type de document</label>
          <select
            id="documents-type"
            value={type}
            onChange={(event) => {
              setType(event.target.value as DocumentType | '');
            }}
          >
            <option value="">Tous</option>
            {DOCUMENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {DOCUMENT_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {(error ?? message) && <Alert tone="error">{error ?? message}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucun document.</p>}
      {rows.length > 0 && (
        <div className="table-wrapper" role="region" aria-label="Liste des documents" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <SortableHeader column="title" label="Document" sort={sort} onSort={setSort} />
                <SortableHeader column="type" label="Type" sort={sort} onSort={setSort} />
                <SortableHeader column="store" label="Magasin" sort={sort} onSort={setSort} />
                <SortableHeader column="documentDate" label="Date" sort={sort} onSort={setSort} />
                <th scope="col">
                  <span className="visually-hidden">Action</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.title} <span className="muted">(v{row.version})</span>
                  </td>
                  <td>{DOCUMENT_TYPE_LABELS[row.type]}</td>
                  <td>{row.store ? storeLabel(row.store) : 'Tous'}</td>
                  <td>{formatDay(row.documentDate)}</td>
                  <td>
                    <button
                      type="button"
                      className="button-secondary"
                      aria-label={`Ouvrir ${row.title}`}
                      onClick={() => {
                        void run(() => openDocument(row.id));
                      }}
                    >
                      Ouvrir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hasPermission('content.edit') && <Upload onDone={reload} />}
    </section>
  );
}

/** DUERP : lien direct pour un magasin, sélecteur de magasin pour le siège et les MR/DR. */
function Duerp() {
  const { session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const [store, setStore] = useState<StoreOption>();
  const path = isStore ? '/documents/duerp' : store ? `/documents/duerp?storeId=${store.id}` : null;
  const { data, error } = useApi(path, duerpSchema);
  const { run, message } = useAction(() => undefined);
  return (
    <section aria-labelledby="titre-duerp" className="card">
      <h2 id="titre-duerp">DUERP</h2>
      {!isStore && (
        <StoreSelector
          label="Magasin"
          onSelect={setStore}
          {...(store ? { hint: `Choisi : ${storeLabel(store)}` } : {})}
        />
      )}
      {(error ?? message) && <Alert tone="error">{error ?? message}</Alert>}
      {data &&
        (data.document ? (
          <DuerpButton document={data.document} onOpen={(id) => void run(() => openDocument(id))} />
        ) : (
          <p className="muted">Aucun DUERP déposé pour ce magasin.</p>
        ))}
    </section>
  );
}

function DuerpButton({
  document,
  onOpen,
}: {
  document: DocumentDto;
  onOpen: (id: string) => void;
}) {
  return (
    <p>
      <button
        type="button"
        className="button-primary"
        onClick={() => {
          onOpen(document.id);
        }}
      >
        Ouvrir le DUERP{document.store ? ` de ${storeLabel(document.store)}` : ''}
      </button>{' '}
      <span className="muted">
        version {document.version} du {formatDay(document.documentDate)}
      </span>
    </p>
  );
}

/** Documents préremplis à imprimer : affichages obligatoires, déclaration interne d'accident. */
function Printables() {
  const [store, setStore] = useState<StoreOption>();
  return (
    <section aria-labelledby="titre-imprimer" className="card">
      <h2 id="titre-imprimer">Documents à imprimer</h2>
      <StoreSelector
        label="Magasin"
        onSelect={setStore}
        {...(store ? { hint: `Choisi : ${storeLabel(store)}` } : {})}
      />
      {store && (
        <p className="actions">
          <a
            className="button-secondary button-link"
            href={`/stores/${store.id}/printables/notices.pdf`}
            target="_blank"
            rel="noopener"
          >
            Affichages obligatoires
          </a>
          <a
            className="button-secondary button-link"
            href={`/stores/${store.id}/printables/accident-form.pdf`}
            target="_blank"
            rel="noopener"
          >
            Déclaration interne d’accident
          </a>
        </p>
      )}
    </section>
  );
}

function Upload({ onDone }: { onDone: () => void }) {
  const [type, setType] = useState<DocumentType>('OTHER');
  const [title, setTitle] = useState('');
  const [banner, setBanner] = useState('');
  const [documentDate, setDocumentDate] = useState(today());
  const [store, setStore] = useState<StoreOption>();
  const [file, setFile] = useState<File>();
  const { run, busy, message } = useAction(onDone);
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) return;
    const params = new URLSearchParams({ type, title, documentDate });
    if (banner) params.set('banner', banner);
    if (type === 'DUERP' && store) params.set('storeId', store.id);
    void run(
      () => api(`/documents?${params.toString()}`, { method: 'POST', file }),
      () => {
        setTitle('');
        setFile(undefined);
      },
    );
  };
  return (
    <details className="card action-block">
      <summary>Déposer un document</summary>
      <form className="form" onSubmit={submit} noValidate>
        {message && <Alert tone="error">{message}</Alert>}
        <div className="field">
          <label htmlFor="depot-type">Type</label>
          <select
            id="depot-type"
            value={type}
            onChange={(event) => {
              setType(event.target.value as DocumentType);
            }}
          >
            {DOCUMENT_TYPES.map((value) => (
              <option key={value} value={value}>
                {DOCUMENT_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <Field
          label="Titre"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
        {type === 'DUERP' ? (
          <StoreSelector
            label="Magasin du DUERP"
            onSelect={setStore}
            {...(store ? { hint: `Choisi : ${storeLabel(store)}` } : {})}
          />
        ) : (
          <div className="field">
            <label htmlFor="depot-enseigne">Enseigne</label>
            <select
              id="depot-enseigne"
              value={banner}
              onChange={(event) => {
                setBanner(event.target.value);
              }}
            >
              <option value="">Toutes</option>
              <option value="FRANPRIX">Franprix</option>
              <option value="MONOP">Monop’</option>
            </select>
          </div>
        )}
        <Field
          label="Date du document"
          type="date"
          value={documentDate}
          onChange={(event) => {
            setDocumentDate(event.target.value);
          }}
        />
        <div className="field">
          <label htmlFor="depot-fichier">Fichier (PDF, JPEG ou PNG ; 20 Mo maximum)</label>
          <input
            id="depot-fichier"
            type="file"
            accept="application/pdf,image/jpeg,image/png"
            onChange={(event) => {
              setFile(event.target.files?.[0]);
            }}
          />
        </div>
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy || !file}>
            Déposer
          </button>
        </div>
      </form>
    </details>
  );
}
