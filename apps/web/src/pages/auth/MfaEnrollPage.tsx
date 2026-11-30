import { backupCodesResponseSchema, mfaEnrollmentResponseSchema } from '@portail/shared';
import { useState, type SubmitEvent } from 'react';
import { Link, Navigate } from 'react-router';
import type { z } from 'zod';
import { api, errorMessage } from '../../api/client';
import { useAuth } from '../../auth/auth-context';
import { LoadingScreen } from '../../auth/guards';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { OneTimeSecret } from '../../components/OneTimeSecret';

type Enrollment = z.infer<typeof mfaEnrollmentResponseSchema>;

/** Enrôlement de la double authentification (obligatoire pour les profils concernés). */
export function MfaEnrollPage() {
  const { status, session, refresh } = useAuth();
  const [enrollment, setEnrollment] = useState<Enrollment>();
  const [code, setCode] = useState('');
  const [backupCodes, setBackupCodes] = useState<string[]>();
  const [error, setError] = useState<string>();

  if (status === 'loading') return <LoadingScreen />;
  if (!session || session.stage === 'MFA_REQUIRED') return <Navigate to="/connexion" replace />;
  if (session.user.kind === 'STORE_ACCOUNT') return <Navigate to="/" replace />;

  async function start() {
    setError(undefined);
    try {
      setEnrollment(
        await api('/auth/mfa/enrollment', { method: 'POST', schema: mfaEnrollmentResponseSchema }),
      );
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  async function confirm(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    try {
      const result = await api('/auth/mfa/enrollment/confirm', {
        method: 'POST',
        body: { code },
        schema: backupCodesResponseSchema,
      });
      setBackupCodes(result.backupCodes);
      setEnrollment(undefined);
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  if (backupCodes) {
    return (
      <section aria-labelledby="titre-mfa" className="page page-narrow">
        <h1 id="titre-mfa">Double authentification activée</h1>
        <div className="card form">
          <OneTimeSecret label="Vos codes de secours :" values={backupCodes} />
          <p className="hint">
            Chaque code ne sert qu’une fois, si vous n’avez pas votre téléphone.
          </p>
          <Link to="/" className="button-primary button-link">
            Continuer
          </Link>
        </div>
      </section>
    );
  }

  if (session.user.mfaEnabled) {
    return (
      <section aria-labelledby="titre-mfa" className="page page-narrow">
        <h1 id="titre-mfa">Double authentification</h1>
        <Alert tone="success">La double authentification est déjà activée sur votre compte.</Alert>
      </section>
    );
  }

  return (
    <section aria-labelledby="titre-mfa" className="page page-narrow">
      <h1 id="titre-mfa">Activer la double authentification</h1>
      <div className="card form">
        {session.stage === 'MFA_ENROLLMENT_REQUIRED' && (
          <Alert tone="info">
            Votre profil exige la double authentification avant d’accéder au portail.
          </Alert>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        {!enrollment ? (
          <>
            <p>
              Installez une application d’authentification (par exemple celle fournie par votre
              service informatique), puis affichez le QR code.
            </p>
            <button type="button" className="button-primary" onClick={() => void start()}>
              Afficher le QR code
            </button>
          </>
        ) : (
          <form className="form" onSubmit={(event) => void confirm(event)} noValidate>
            <ol className="steps">
              <li>Scannez ce QR code avec l’application.</li>
              <li>Saisissez le code à 6 chiffres qu’elle affiche.</li>
            </ol>
            <img
              className="qr-code"
              src={enrollment.qrCodeDataUrl}
              alt="QR code à scanner avec l’application d’authentification"
              width={240}
              height={240}
            />
            <details>
              <summary>Impossible de scanner ? Saisir la clé à la main</summary>
              <p>
                <code className="manual-key">{enrollment.manualKey}</code>
              </p>
            </details>
            <Field
              label="Code à 6 chiffres"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
              }}
            />
            <button type="submit" className="button-primary">
              Activer
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
