import { BANNER_LABELS, PERIOD_PRESET_LABELS, PERIOD_PRESETS, type Banner } from '@portail/shared';
import { useState } from 'react';
import { StoreSelector } from '../../components/StoreSelector';
import { storeLabel } from '../../components/stores';
import { range, type PerimeterValue } from './perimeter';

/**
 * Filtre partagé « période + périmètre » (prompt 07, tâche 10) : présélections, plage libre,
 * enseigne, plusieurs magasins. Le serveur ajoute toujours le périmètre de droits.
 */
export function PeriodPerimeter({
  value,
  onChange,
}: {
  value: PerimeterValue;
  onChange: (value: PerimeterValue) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <fieldset className="fieldset filters">
      <legend>Période et périmètre</legend>
      <div className="field">
        <label htmlFor="periode-preset">Période</label>
        <select
          id="periode-preset"
          value={value.preset}
          onChange={(event) => {
            const preset = event.target.value as PerimeterValue['preset'];
            onChange(
              preset === 'custom' ? { ...value, preset } : { ...value, preset, ...range(preset) },
            );
          }}
        >
          {PERIOD_PRESETS.map((preset) => (
            <option key={preset} value={preset}>
              {PERIOD_PRESET_LABELS[preset]}
            </option>
          ))}
          <option value="custom">Dates choisies</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="periode-du">Du</label>
        <input
          id="periode-du"
          type="date"
          value={value.from}
          onChange={(event) => {
            onChange({ ...value, preset: 'custom', from: event.target.value });
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="periode-au">Au</label>
        <input
          id="periode-au"
          type="date"
          value={value.to}
          onChange={(event) => {
            onChange({ ...value, preset: 'custom', to: event.target.value });
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="perimetre-enseigne">Enseigne</label>
        <select
          id="perimetre-enseigne"
          value={value.banner}
          onChange={(event) => {
            onChange({ ...value, banner: event.target.value as Banner | '' });
          }}
        >
          <option value="">Toutes</option>
          {(Object.keys(BANNER_LABELS) as Banner[]).map((banner) => (
            <option key={banner} value={banner}>
              {BANNER_LABELS[banner]}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <span className="label">Magasins</span>
        <ul className="chips" aria-label="Magasins choisis">
          {value.stores.map((store) => (
            <li key={store.id}>
              {storeLabel(store)}{' '}
              <button
                type="button"
                className="button-ghost"
                aria-label={`Retirer ${storeLabel(store)}`}
                onClick={() => {
                  onChange({
                    ...value,
                    stores: value.stores.filter((item) => item.id !== store.id),
                  });
                }}
              >
                ×
              </button>
            </li>
          ))}
          {value.stores.length === 0 && <li className="muted">Tous les magasins du périmètre</li>}
        </ul>
        {adding ? (
          <StoreSelector
            label="Ajouter un magasin"
            excludeIds={value.stores.map((store) => store.id)}
            onSelect={(store) => {
              onChange({ ...value, stores: [...value.stores, store] });
              setAdding(false);
            }}
          />
        ) : (
          <button
            type="button"
            className="button-ghost"
            onClick={() => {
              setAdding(true);
            }}
          >
            Choisir des magasins
          </button>
        )}
      </div>
    </fieldset>
  );
}
