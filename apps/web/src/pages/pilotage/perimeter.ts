import { presetRange, type Banner, type PeriodPreset } from '@portail/shared';
import type { StoreOption } from '../../components/stores';
import { today } from '../finance/finance-utils';

export interface PerimeterValue {
  preset: PeriodPreset | 'custom';
  from: string;
  to: string;
  banner: Banner | '';
  stores: StoreOption[];
}

export const DEFAULT_PERIMETER: PerimeterValue = {
  preset: '30d',
  ...range('30d'),
  banner: '',
  stores: [],
};

export function range(preset: PeriodPreset): { from: string; to: string } {
  const value = presetRange(preset, today());
  return { from: value.from ?? '', to: value.to ?? '' };
}

/** Paramètres d'URL communs à toutes les statistiques (période et périmètre). */
export function perimeterParams(value: PerimeterValue): URLSearchParams {
  const params = new URLSearchParams();
  if (value.from) params.set('from', value.from);
  if (value.to) params.set('to', value.to);
  if (value.banner) params.set('banner', value.banner);
  if (value.stores.length) params.set('storeIds', value.stores.map((store) => store.id).join(','));
  return params;
}
