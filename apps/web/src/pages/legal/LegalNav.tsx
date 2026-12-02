import { Navigate } from 'react-router';
import { useAuth } from '../../auth/auth-context';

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
