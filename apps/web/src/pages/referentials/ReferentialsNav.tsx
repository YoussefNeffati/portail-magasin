import { NavLink } from 'react-router';
import { useAuth } from '../../auth/auth-context';

/** Navigation des référentiels : chaque entrée n'apparaît qu'avec le droit correspondant. */
export function ReferentialsNav() {
  const { hasPermission } = useAuth();
  return (
    <nav aria-label="Référentiels" className="sub-nav">
      <NavLink to="/referentiels/magasins">Magasins</NavLink>
      <NavLink to="/referentiels/organigramme">Organigramme</NavLink>
      {hasPermission('presta.edit', 'di.view') && (
        <NavLink to="/referentiels/prestataires">Prestataires</NavLink>
      )}
      {hasPermission('inv.view') && <NavLink to="/referentiels/inventaire">Inventaire</NavLink>}
      {hasPermission('admin', 'org.edit', 'presta.edit', 'inv.edit') && (
        <NavLink to="/referentiels/import">Import</NavLink>
      )}
    </nav>
  );
}
