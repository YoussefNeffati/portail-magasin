import type { StoreDetail } from '@portail/shared';

export type StoreOption = Pick<StoreDetail, 'id' | 'gescode' | 'name' | 'banner' | 'isActive'>;

export function storeLabel(store: Pick<StoreDetail, 'gescode' | 'name'>): string {
  return `${store.gescode} – ${store.name}`;
}
