import { misconductSchema, type SanctionStatus } from '@portail/shared';
import { z } from 'zod';
import { useApi } from '../../api/useApi';

const misconductsSchema = z.object({ items: z.array(misconductSchema) });

export function useMisconducts() {
  const { data } = useApi('/hr/misconducts', misconductsSchema);
  const items = data?.items ?? [];
  return {
    items,
    label: (code: string) => items.find((item) => item.code === code)?.label ?? code,
  };
}

export function sanctionTone(status: SanctionStatus): string {
  if (status === 'NEW') return 'tone-pending';
  if (status === 'INFO_REQUESTED') return 'badge-warning';
  if (status === 'SANCTION_NOTIFIED') return 'tone-done';
  if (status === 'CLOSED_NO_ACTION') return 'tone-stopped';
  return 'tone-progress';
}
