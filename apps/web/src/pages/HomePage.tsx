import { ROLE_LABELS } from '@portail/shared';
import { useAuth } from '../auth/auth-context';

export function HomePage() {
  const { session } = useAuth();
  const user = session?.user;
  const name = user?.kind === 'PERSON' ? user.firstName : null;
  return (
    <section aria-labelledby="titre-accueil" className="page">
      <h1 id="titre-accueil">Accueil</h1>
      {user && (
        <p>
          {name ? `Bonjour ${name}.` : 'Bonjour.'} Vous êtes connecté avec le profil «{' '}
          {ROLE_LABELS[user.role]} ».
        </p>
      )}
      <p className="muted">
        Les espaces du portail (interventions, flux financier, RH, juridique, contenus) apparaîtront
        ici au fil des prochaines versions.
      </p>
    </section>
  );
}
