import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section aria-labelledby="titre-introuvable" className="page">
      <h1 id="titre-introuvable">Page introuvable</h1>
      <p>
        Cette page n’existe pas. <Link to="/">Revenir à l’accueil</Link>
      </p>
    </section>
  );
}
