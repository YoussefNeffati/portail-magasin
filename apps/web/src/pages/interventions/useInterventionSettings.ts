import { interventionSettingsSchema } from '@portail/shared';
import { useApi } from '../../api/useApi';

export function useInterventionSettings() {
  return useApi('/settings/interventions', interventionSettingsSchema);
}
