import { Navigate, NavLink } from 'react-router';
import { useAuth } from '../../auth/auth-context';

/** Navigation juridique : chaque entrée n'apparaît qu'avec le droit correspondant. */
export function LegalNav() {
  const { hasPermission } = useAuth();
  return (
    <nav aria-label="Juridique" className="sub-nav">
      {hasPermission('legal.declare') && <NavLink to="/juridique/declarer">Déclarer</NavLink>}
      {hasPermission('legal.declare') && (
        <NavLink to="/juridique/mes-declarations">Mes déclarations</NavLink>
      )}
      {hasPermission('legal.view', 'legal.edit') && (
        <NavLink to="/juridique/dossiers">Suivi des dossiers</NavLink>
      )}
      {hasPermission('legal.analytics') && <NavLink to="/juridique/analyses">Analyses</NavLink>}
      <NavLink to="/juridique/commission-securite">Commission de sécurité</NavLink>
    </nav>
  );
}

/** Entrée « Juridique » : la première page permise par les droits de l'utilisateur. */
export function LegalHome() {
  const { hasPermission } = useAuth();
  const target = hasPermission('legal.view', 'legal.edit')
    ? '/juridique/dossiers'
    : hasPermission('legal.declare')
      ? '/juridique/declarer'
      : '/juridique/analyses';
  return <Navigate to={target} replace />;
}
