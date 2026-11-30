import { Navigate } from 'react-router';
import { useAuth } from '../../auth/auth-context';

/** Entrée « Flux financier » : la première page permise par les droits de l'utilisateur. */
export function FinanceHome() {
  const { hasPermission, session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  const target =
    isStore && hasPermission('finance.discrepancy.create')
      ? '/finance/ecarts/nouveau'
      : hasPermission('finance.discrepancy.view')
        ? '/finance/ecarts'
        : hasPermission('finance.safefund.view')
          ? '/finance/fonds'
          : '/finance/audits';
  return <Navigate to={target} replace />;
}
