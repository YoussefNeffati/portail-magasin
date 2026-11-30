import type { Permission } from '@portail/shared';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { pathForStage, useAuth } from './auth-context';

export function LoadingScreen() {
  return (
    <p role="status" className="muted">
      Chargement…
    </p>
  );
}

/** Exige une session active ; sinon renvoie vers la connexion (ou l'étape MFA en attente). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, session } = useAuth();
  const location = useLocation();
  if (status === 'loading') return <LoadingScreen />;
  if (!session) {
    return (
      <Navigate to="/connexion" replace state={{ from: location.pathname + location.search }} />
    );
  }
  if (session.stage !== 'ACTIVE') return <Navigate to={pathForStage(session.stage)} replace />;
  return children;
}

/** Masque une page sans la permission. Le serveur refuse de toute façon (403). */
export function RequirePermission({
  permissions,
  children,
}: {
  permissions: Permission[];
  children: ReactNode;
}) {
  const { hasPermission } = useAuth();
  if (!hasPermission(...permissions)) {
    return (
      <section className="page" aria-labelledby="titre-refus">
        <h1 id="titre-refus">Accès refusé</h1>
        <p>Vous n’avez pas les droits nécessaires pour afficher cette page.</p>
      </section>
    );
  }
  return children;
}
