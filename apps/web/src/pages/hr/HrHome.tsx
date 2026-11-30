import { Navigate } from 'react-router';
import { useAuth } from '../../auth/auth-context';

/** Entrée « RH » : la première page permise par les droits de l'utilisateur. */
export function HrHome() {
  const { hasPermission } = useAuth();
  const target = hasPermission('hr.sanction.view', 'hr.sanction.process')
    ? '/rh/sanctions'
    : hasPermission('hr.sanction.create')
      ? '/rh/sanctions/statuts'
      : hasPermission('hr.inspection.view', 'hr.inspection.process')
        ? '/rh/inspections'
        : hasPermission('hr.inspection.declare')
          ? '/rh/inspections/nouvelle'
          : '/rh/statistiques';
  return <Navigate to={target} replace />;
}
