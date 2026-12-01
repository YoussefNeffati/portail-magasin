import {
  IMPORT_KIND_LABELS,
  IMPORT_KINDS,
  importPreviewSchema,
  importResultSchema,
  XLSX_CONTENT_TYPE,
  type ImportKindKey,
  type ImportPreview,
  type Permission,
} from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { useSearchParams } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { ReferentialsNav } from './ReferentialsNav';

const PERMISSION_OF: Readonly<Record<ImportKindKey, Permission>> = {
  stores: 'admin',
  people: 'org.edit',
  providers: 'presta.edit',
  equipment: 'inv.edit',
  'safe-funds': 'finance.safefund.edit',
  users: 'users.manage',
};

/**
 * Import en deux temps : dépôt du fichier, prévisualisation avec les erreurs ligne par ligne,
 * puis confirmation. Rien n'est importé avant la confirmation, ni tant qu'il reste une erreur.
 */
export function ImportPage() {
  const { hasPermission } = useAuth();
  const kinds = IMPORT_KINDS.filter((kind) => hasPermission(PERMISSION_OF[kind]));
  // « ?type=users » : ouvert depuis l'écran « Comptes ».
  const [searchParams] = useSearchParams();
  const requested = kinds.find((value) => value === searchParams.get('type'));
  const [kind, setKind] = useState<ImportKindKey>(requested ?? kinds[0] ?? 'stores');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<ImportPreview>();
  const [onlyErrors, setOnlyErrors] = useState(true);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string }>();
  // Suites à donner après l'import (liens d'activation non envoyés, codes magasin à générer).
  const [notices, setNotices] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function analyze(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    setMessage(undefined);
    setNotices([]);
    setPreview(undefined);
    setBusy(true);
    try {
      const typed =
        file.type === XLSX_CONTENT_TYPE
          ? file
          : new File([file], file.name, { type: XLSX_CONTENT_TYPE });
      setPreview(
        await api(`/imports/${kind}/preview`, {
          method: 'POST',
          file: typed,
          schema: importPreviewSchema,
        }),
      );
    } catch (caught) {
      setMessage({ tone: 'error', text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!preview) return;
    setBusy(true);
    try {
      const result = await api(`/imports/${preview.id}/confirm`, {
        method: 'POST',
        schema: importResultSchema,
      });
      setMessage({
        tone: 'success',
        text: `Import terminé : ${String(result.created)} création(s), ${String(result.updated)} mise(s) à jour.`,
      });
      setNotices(result.notices ?? []);
      setPreview({ ...preview, status: 'APPLIED' });
    } catch (caught) {
      setMessage({ tone: 'error', text: errorMessage(caught) });
    } finally {
      setBusy(false);
    }
  }

  const rows = preview
    ? onlyErrors
      ? preview.rows.filter((row) => row.errors.length > 0)
      : preview.rows
    : [];
  return (
    <section aria-labelledby="titre-import" className="page">
      <ReferentialsNav />
      <h1 id="titre-import">Import Excel</h1>
      <form className="card form" onSubmit={(event) => void analyze(event)}>
        <div className="field">
          <label htmlFor="import-type">Référentiel</label>
          <select
            id="import-type"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as ImportKindKey);
              setPreview(undefined);
            }}
          >
            {kinds.map((value) => (
              <option key={value} value={value}>
                {IMPORT_KIND_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <p>
          <a href={`/imports/templates/${kind}`} download>
            Télécharger le modèle de fichier
          </a>{' '}
          (une feuille « Aide » décrit chaque colonne).
        </p>
        <div className="field">
          <label htmlFor="import-fichier">Fichier Excel (.xlsx, 5 Mo maximum)</label>
          <input
            id="import-fichier"
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(event) => {
              setFile(event.target.files?.[0]);
              setPreview(undefined);
            }}
          />
        </div>
        <button type="submit" className="button-primary" disabled={!file || busy}>
          Analyser le fichier
        </button>
      </form>

      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {notices.map((text) => (
        <Alert key={text} tone="info">
          {text}
        </Alert>
      ))}

      {preview && (
        <div className="card form" aria-live="polite">
          <h2>Prévisualisation – {preview.fileName}</h2>
          <p>
            {preview.total} ligne(s) lue(s), <strong>{preview.errorCount} erreur(s)</strong>,{' '}
            {
              preview.rows.filter((row) => row.action === 'create' && row.errors.length === 0)
                .length
            }{' '}
            création(s) et{' '}
            {
              preview.rows.filter((row) => row.action === 'update' && row.errors.length === 0)
                .length
            }{' '}
            mise(s) à jour prévue(s).
          </p>
          {preview.fileErrors.map((text) => (
            <Alert key={text} tone="error">
              {text}
            </Alert>
          ))}
          {preview.errorCount > 0 && (
            <Alert tone="info">
              Rien n’a été importé. Corrigez les lignes signalées dans votre fichier, puis
              déposez-le de nouveau.
            </Alert>
          )}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={onlyErrors}
              onChange={(event) => {
                setOnlyErrors(event.target.checked);
              }}
            />
            N’afficher que les lignes en erreur
          </label>
          <ul className="list" aria-label="Lignes analysées">
            {rows.map((row) => (
              <li
                key={row.line}
                className={
                  row.errors.length > 0 ? 'list-item import-row has-errors' : 'list-item import-row'
                }
              >
                <p className="list-title">
                  Ligne {row.line} – {row.label}
                </p>
                <p className="list-meta">
                  {row.errors.length > 0
                    ? `${String(row.errors.length)} erreur(s)`
                    : row.action === 'update'
                      ? 'Mise à jour'
                      : 'Création'}
                </p>
                {row.errors.length > 0 && (
                  <ul className="error-list">
                    {row.errors.map((error, index) => (
                      <li key={index}>
                        {error.column ? <strong>{error.column} : </strong> : null}
                        {error.message}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {preview.status === 'APPLIED' ? (
            <p className="muted">Cet import a été appliqué.</p>
          ) : (
            <button
              type="button"
              className="button-primary"
              disabled={preview.errorCount > 0 || busy}
              onClick={() => void confirm()}
            >
              Confirmer l’import
            </button>
          )}
        </div>
      )}
    </section>
  );
}
