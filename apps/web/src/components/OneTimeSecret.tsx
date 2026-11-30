import { useState } from 'react';

/**
 * Affichage unique d'un secret (code magasin, codes de secours) : il n'est conservé nulle part
 * côté navigateur et disparaît en quittant la page.
 */
export function OneTimeSecret({ label, values }: { label: string; values: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="secret-box">
      <p className="secret-warning">
        <strong>{label}</strong> Notez-le maintenant : il ne sera plus jamais affiché.
      </p>
      <ul className="secret-values" aria-label={label}>
        {values.map((value) => (
          <li key={value}>
            <code>{value}</code>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="button-secondary"
        onClick={() => {
          void navigator.clipboard
            .writeText(values.join('\n'))
            .then(() => {
              setCopied(true);
            })
            .catch(() => {
              setCopied(false);
            });
        }}
      >
        {copied ? 'Copié' : 'Copier'}
      </button>
    </div>
  );
}
