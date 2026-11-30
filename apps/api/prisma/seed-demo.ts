/**
 * Données de démonstration : uniquement fictives (CLAUDE.md, docs/05).
 * Vide en phase 0 ; les référentiels fictifs arrivent avec les phases suivantes.
 */
if (process.env.NODE_ENV === 'production') {
  process.stderr.write('seed:demo est interdit avec NODE_ENV=production.\n');
  process.exit(1);
}

process.stdout.write(
  'seed:demo : aucune donnée de démonstration à charger pour l’instant (phase 0).\n',
);
