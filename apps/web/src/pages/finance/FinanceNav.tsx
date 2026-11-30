import { NavLink } from 'react-router';
import { useAuth } from '../../auth/auth-context';

/** Navigation du flux financier : chaque entrée n'apparaît qu'avec le droit correspondant. */
export function FinanceNav() {
  const { hasPermission, session } = useAuth();
  const isStore = session?.user.kind === 'STORE_ACCOUNT';
  return (
    <nav aria-label="Flux financier" className="sub-nav">
      {hasPermission('finance.discrepancy.view') && (
        <NavLink to="/finance/ecarts" end>
          Écarts de caisse
        </NavLink>
      )}
      {isStore && hasPermission('finance.discrepancy.create') && (
        <NavLink to="/finance/ecarts/nouveau">Déclarer un écart</NavLink>
      )}
      {hasPermission('finance.safefund.view') && (
        <NavLink to="/finance/fonds">Fonds de coffre</NavLink>
      )}
      {hasPermission('finance.audit.view') && (
        <NavLink to="/finance/audits" end>
          Audits
        </NavLink>
      )}
      {hasPermission('finance.audit.model.edit') && (
        <NavLink to="/finance/audits/modele">Modèle d’audit</NavLink>
      )}
    </nav>
  );
}
