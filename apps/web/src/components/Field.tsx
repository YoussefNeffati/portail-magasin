import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
}

/** Champ libellé, avec aide et message d'erreur reliés pour les lecteurs d'écran. */
export function Field({ label, hint, error, type = 'text', ...input }: FieldProps) {
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const describedBy = [hint ? `${id}-aide` : null, error ? `${id}-erreur` : null]
    .filter(Boolean)
    .join(' ');
  const isPassword = type === 'password';
  const inputElement = (
    <input
      id={id}
      type={isPassword && revealed ? 'text' : type}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy || undefined}
      {...input}
    />
  );
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {isPassword ? (
        <div className="input-with-action">
          {inputElement}
          <button
            type="button"
            className="button-ghost"
            aria-pressed={revealed}
            onClick={() => {
              setRevealed((value) => !value);
            }}
          >
            {revealed ? 'Masquer' : 'Afficher'}
          </button>
        </div>
      ) : (
        inputElement
      )}
      {hint && (
        <p id={`${id}-aide`} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-erreur`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
