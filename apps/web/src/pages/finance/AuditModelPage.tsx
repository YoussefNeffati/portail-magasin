import {
  AUDIT_ITEM_TYPE_LABELS,
  AUDIT_ITEM_TYPES,
  auditModelSchema,
  centsToInput,
  parseEurosToCents,
  type AuditItem,
  type AuditItemType,
  type AuditModelDto,
  type AuditSection,
} from '@portail/shared';
import { useState } from 'react';
import { z } from 'zod';
import { ApiClientError, api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { FinanceNav } from './FinanceNav';

const listSchema = z.object({ items: z.array(auditModelSchema) });

/** Identifiant stable dérivé du libellé (minuscules, tirets), unique dans le modèle. */
function makeKey(label: string, taken: ReadonlySet<string>): string {
  const base =
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'item';
  let key = base;
  for (let suffix = 2; taken.has(key); suffix += 1) key = `${base}-${String(suffix)}`;
  return key;
}

const newItem = (taken: ReadonlySet<string>): AuditItem => ({
  key: makeKey('nouvel item', taken),
  label: '',
  type: 'COMPLIANCE',
  critical: false,
  options: [],
  expected: null,
  expectedCents: null,
  toleranceCents: 0,
  help: null,
});

/** Modèle d'audit : chaque publication crée une version ; les audits existants gardent la leur. */
export function AuditModelPage() {
  const { data, error, reload } = useApi('/finance-audit-models', listSchema);
  if (error) return <Alert tone="error">{error}</Alert>;
  if (!data) return <p className="muted">Chargement…</p>;
  const current = data.items[0];
  return (
    <section aria-labelledby="titre-modele" className="page">
      <FinanceNav />
      <h1 id="titre-modele">Modèle d’audit</h1>
      <p className="muted">
        Publier crée une nouvelle version. Les audits déjà commencés ou validés conservent la copie
        du modèle utilisé.
      </p>
      {current ? (
        <ModelEditor key={current.id} model={current} onPublished={reload} />
      ) : (
        <Alert tone="info">Aucun modèle publié.</Alert>
      )}
      <div className="card">
        <h2>Versions</h2>
        <ul className="list">
          {data.items.map((model) => (
            <li key={model.id} className="list-item row">
              <span>
                Version {model.version} – {model.name}
                <span className="muted block">
                  {new Date(model.createdAt).toLocaleString('fr-FR')} · {model.createdBy}
                </span>
              </span>
              {model.isCurrent && <span className="badge tone-done">En vigueur</span>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ModelEditor({ model, onPublished }: { model: AuditModelDto; onPublished: () => void }) {
  const [name, setName] = useState(model.name);
  const [sections, setSections] = useState<AuditSection[]>(model.sections);
  const [error, setError] = useState<ApiClientError | string>();
  const [success, setSuccess] = useState<string>();
  const [busy, setBusy] = useState(false);
  const keys = new Set(sections.flatMap((section) => section.items.map((item) => item.key)));

  const updateSection = (index: number, patch: Partial<AuditSection>) => {
    setSections(sections.map((section, i) => (i === index ? { ...section, ...patch } : section)));
  };
  const updateItem = (sectionIndex: number, itemIndex: number, patch: Partial<AuditItem>) => {
    const section = sections[sectionIndex];
    if (!section) return;
    updateSection(sectionIndex, {
      items: section.items.map((item, i) => (i === itemIndex ? { ...item, ...patch } : item)),
    });
  };

  const publish = () => {
    setBusy(true);
    setError(undefined);
    setSuccess(undefined);
    api('/finance-audit-models', {
      method: 'POST',
      body: { name, sections },
      schema: auditModelSchema,
    })
      .then((created) => {
        setSuccess(`Version ${String(created.version)} publiée.`);
        onPublished();
      })
      .catch((caught: unknown) => {
        setError(caught instanceof ApiClientError ? caught : errorMessage(caught));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <div className="stack">
      <div className="card form">
        <div className="field">
          <label htmlFor="modele-nom">Nom du modèle</label>
          <input
            id="modele-nom"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </div>
      </div>
      {sections.map((section, sectionIndex) => (
        <fieldset key={section.key} className="card fieldset">
          <legend>Section {sectionIndex + 1}</legend>
          <div className="field">
            <label htmlFor={`section-${section.key}`}>Titre</label>
            <input
              id={`section-${section.key}`}
              value={section.title}
              onChange={(event) => {
                updateSection(sectionIndex, { title: event.target.value });
              }}
            />
          </div>
          {section.items.map((item, itemIndex) => (
            <ItemEditor
              key={item.key}
              item={item}
              onChange={(patch) => {
                updateItem(sectionIndex, itemIndex, patch);
              }}
              onRemove={() => {
                updateSection(sectionIndex, {
                  items: section.items.filter((_, i) => i !== itemIndex),
                });
              }}
            />
          ))}
          <div className="actions">
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                updateSection(sectionIndex, { items: [...section.items, newItem(keys)] });
              }}
            >
              Ajouter un item
            </button>
            <button
              type="button"
              className="button-ghost"
              onClick={() => {
                setSections(sections.filter((_, i) => i !== sectionIndex));
              }}
            >
              Retirer la section
            </button>
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="button-secondary"
        onClick={() => {
          const sectionKeys = new Set(sections.map((section) => section.key));
          setSections([
            ...sections,
            {
              key: makeKey('section', sectionKeys),
              title: 'Nouvelle section',
              items: [newItem(keys)],
            },
          ]);
        }}
      >
        Ajouter une section
      </button>
      {error && <Alert tone="error">{typeof error === 'string' ? error : error.message}</Alert>}
      {error instanceof ApiClientError && error.details.length > 0 && (
        <ul>
          {error.details.map((issue) => (
            <li key={issue.path}>
              {issue.path} : {issue.message}
            </li>
          ))}
        </ul>
      )}
      {success && <Alert tone="success">{success}</Alert>}
      <button type="button" className="button-primary" disabled={busy} onClick={publish}>
        Publier une nouvelle version
      </button>
    </div>
  );
}

function ItemEditor({
  item,
  onChange,
  onRemove,
}: {
  item: AuditItem;
  onChange: (patch: Partial<AuditItem>) => void;
  onRemove: () => void;
}) {
  const id = `item-${item.key}`;
  const [expectedAmount, setExpectedAmount] = useState(centsToInput(item.expectedCents));
  const [tolerance, setTolerance] = useState(centsToInput(item.toleranceCents));
  return (
    <div className="audit-item-editor">
      <div className="field">
        <label htmlFor={`${id}-libelle`}>Libellé de l’item</label>
        <input
          id={`${id}-libelle`}
          value={item.label}
          onChange={(event) => {
            onChange({ label: event.target.value });
          }}
        />
      </div>
      <div className="filters">
        <div className="field">
          <label htmlFor={`${id}-type`}>Type</label>
          <select
            id={`${id}-type`}
            value={item.type}
            onChange={(event) => {
              onChange({
                type: event.target.value as AuditItemType,
                expected: null,
                critical: false,
              });
            }}
          >
            {AUDIT_ITEM_TYPES.map((value) => (
              <option key={value} value={value}>
                {AUDIT_ITEM_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        {item.type === 'YES_NO' && (
          <div className="field">
            <label htmlFor={`${id}-attendu`}>Réponse conforme</label>
            <select
              id={`${id}-attendu`}
              value={item.expected ?? ''}
              onChange={(event) => {
                onChange({ expected: event.target.value || null });
              }}
            >
              <option value="">Non notée</option>
              <option value="YES">Oui</option>
              <option value="NO">Non</option>
            </select>
          </div>
        )}
        {item.type === 'CHOICE' && (
          <>
            <div className="field">
              <label htmlFor={`${id}-choix`}>Choix (un par ligne)</label>
              <textarea
                id={`${id}-choix`}
                rows={3}
                value={item.options.join('\n')}
                onChange={(event) => {
                  onChange({
                    options: event.target.value
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean),
                  });
                }}
              />
            </div>
            <div className="field">
              <label htmlFor={`${id}-attendu`}>Choix conforme</label>
              <select
                id={`${id}-attendu`}
                value={item.expected ?? ''}
                onChange={(event) => {
                  onChange({ expected: event.target.value || null });
                }}
              >
                <option value="">Non noté</option>
                {item.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        {item.type === 'AMOUNT' && (
          <>
            <div className="field">
              <label htmlFor={`${id}-montant`}>Montant attendu (€)</label>
              <input
                id={`${id}-montant`}
                inputMode="decimal"
                value={expectedAmount}
                onChange={(event) => {
                  setExpectedAmount(event.target.value);
                  const cents = parseEurosToCents(event.target.value);
                  if (cents !== undefined) onChange({ expectedCents: cents });
                }}
              />
            </div>
            <div className="field">
              <label htmlFor={`${id}-tolerance`}>Tolérance (€)</label>
              <input
                id={`${id}-tolerance`}
                inputMode="decimal"
                value={tolerance}
                onChange={(event) => {
                  setTolerance(event.target.value);
                  const cents = parseEurosToCents(event.target.value);
                  if (cents !== undefined) onChange({ toleranceCents: Math.abs(cents ?? 0) });
                }}
              />
            </div>
          </>
        )}
      </div>
      {item.type !== 'TEXT' && (
        <label className="checkbox">
          <input
            type="checkbox"
            checked={item.critical}
            onChange={(event) => {
              onChange({ critical: event.target.checked });
            }}
          />
          <span>Item critique (non conforme : « Satisfaisant » impossible)</span>
        </label>
      )}
      <button type="button" className="button-ghost" onClick={onRemove}>
        Retirer l’item
      </button>
    </div>
  );
}
