import { NavLink } from 'react-router';
import { useAuth } from '../../auth/auth-context';

/** Navigation RH : chaque entrée n'apparaît qu'avec le droit correspondant. */
export function HrNav() {
  const { hasPermission } = useAuth();
  const canFollow = hasPermission('hr.sanction.view', 'hr.sanction.process');
  return (
    <nav aria-label="RH" className="sub-nav">
      {canFollow && (
        <NavLink to="/rh/sanctions" end>
          Demandes de sanction
        </NavLink>
      )}
      {!canFollow && hasPermission('hr.sanction.create') && (
        <NavLink to="/rh/sanctions/statuts">Mes demandes</NavLink>
      )}
      {hasPermission('hr.sanction.create') && (
        <NavLink to="/rh/sanctions/nouvelle">Nouvelle demande</NavLink>
      )}
      {hasPermission('hr.inspection.view', 'hr.inspection.process') && (
        <NavLink to="/rh/inspections" end>
          Inspection du travail
        </NavLink>
      )}
      {hasPermission('hr.inspection.declare') && (
        <NavLink to="/rh/inspections/nouvelle">Déclarer une visite</NavLink>
      )}
      {hasPermission('hr.sanction.stats') && <NavLink to="/rh/statistiques">Statistiques</NavLink>}
    </nav>
  );
}
