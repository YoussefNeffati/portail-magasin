import { adminUserSchema, ROLE_LABELS, SPACE_LABELS, type AdminUser } from '@portail/shared';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { AttachmentFields, type Attachments } from './AttachmentFields';
import { useReferentials } from './referentials';
import { displayName, formatDate } from './labels';

export function UserDetailPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const { hasPermission, session } = useAuth();
  const fullManager = hasPermission('users.manage');
  const { data: user, error, reload } = useApi(`/admin/users/${id}`, adminUserSchema);
  const { entities, stores, managers } = useReferentials();
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string }>();
  const [editing, setEditing] = useState(false);
  const justCreated = (location.state as { created?: boolean } | null)?.created === true;

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!user)
    return (
      <p role="status" className="muted">
        Chargement…
      </p>
    );
  const isSelf = user.id === session?.user.id;
  const protectedTarget = user.role === 'ADMIN' || user.role === 'DIRECTION';
  const mayAct = !isSelf && (fullManager || !protectedTarget);

  async function run(label: string, action: () => Promise<void>) {
    if (!window.confirm(`${label} ?`)) return;
    setMessage(undefined);
    try {
      await action();
      setMessage({ tone: 'success', text: `${label} : fait.` });
      reload();
    } catch (caught) {
      setMessage({ tone: 'error', text: errorMessage(caught) });
    }
  }

  const entityNames = user.legalEntityIds.map(
    (entityId) => entities.find((entity) => entity.id === entityId)?.name ?? entityId,
  );
  const storeNames = user.storeIds.map((storeId) => {
    const store = stores.find((item) => item.id === storeId);
    return store ? `${store.gescode} – ${store.name}` : storeId;
  });

  return (
    <section aria-labelledby="titre-compte" className="page">
      <p>
        <Link to="/admin/utilisateurs">← Comptes</Link>
      </p>
      <h1 id="titre-compte">{displayName(user)}</h1>
      {justCreated && <Alert tone="success">Compte créé. Un lien d’activation a été envoyé.</Alert>}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {user.storeEmailMissing && (
        <Alert tone="error">
          Ce magasin n’a pas d’adresse e-mail : le compte ne peut recevoir ni lien d’activation ni
          lien de réinitialisation. Renseignez-la dans « Référentiels », puis « Magasins ».
        </Alert>
      )}

      <div className="grid-2">
        <div className="card">
          <h2>Informations</h2>
          <dl className="details">
            <dt>Identifiant</dt>
            <dd>{user.login}</dd>
            <dt>Profil</dt>
            <dd>{ROLE_LABELS[user.role]}</dd>
            <dt>État</dt>
            <dd>
              {user.isActive
                ? user.activated
                  ? 'Actif'
                  : 'Activation en attente'
                : `Désactivé le ${formatDate(user.deactivatedAt)}`}
            </dd>
            <dt>Dernière connexion</dt>
            <dd>
              {formatDate(user.lastLoginAt)}
              {user.inactiveAlert ? ' (plus de 90 jours)' : ''}
            </dd>
            <dt>Entités</dt>
            <dd>{entityNames.join(', ') || '—'}</dd>
            {user.storeIds.length > 0 && (
              <>
                <dt>Magasin</dt>
                <dd>{storeNames.join(', ')}</dd>
              </>
            )}
            {user.personId && (
              <>
                <dt>Fiche de l’organigramme</dt>
                <dd>
                  <Link to={`/referentiels/organigramme/${user.personId}`}>
                    {(() => {
                      const fiche = managers.find((person) => person.id === user.personId);
                      return fiche ? `${fiche.firstName} ${fiche.lastName}` : 'Voir la fiche';
                    })()}
                  </Link>
                </dd>
              </>
            )}
            {user.spaces.length > 0 && (
              <>
                <dt>Espaces</dt>
                <dd>{user.spaces.map((space) => SPACE_LABELS[space]).join(', ')}</dd>
              </>
            )}
            {user.kind === 'PERSON' && (
              <>
                <dt>Double authentification</dt>
                <dd>{user.mfaEnabled ? 'Activée' : 'Non activée'}</dd>
              </>
            )}
            {user.kind === 'STORE_ACCOUNT' && (
              <>
                <dt>Mot de passe choisi le</dt>
                <dd>{formatDate(user.passwordChangedAt)}</dd>
              </>
            )}
            <dt>Échecs de connexion récents</dt>
            <dd>{user.failedAttempts}</dd>
            {user.personalPermissions.includes('users.manage.limited') && (
              <>
                <dt>Droit personnel</dt>
                <dd>Gestion limitée des comptes (DRH)</dd>
              </>
            )}
          </dl>
        </div>

        <div className="card">
          <h2>Actions</h2>
          {!mayAct && (
            <p className="hint">
              {isSelf
                ? 'Utilisez « Mon compte » pour votre propre compte.'
                : 'Réservé à un administrateur.'}
            </p>
          )}
          {mayAct && (
            <div className="stack">
              {user.kind === 'STORE_ACCOUNT' && user.activated && user.isActive && (
                <button
                  type="button"
                  className="button-secondary"
                  disabled={user.storeEmailMissing}
                  onClick={() =>
                    void run('Réinitialiser le mot de passe du magasin', () =>
                      api(`/admin/users/${user.id}/store-password-reset`, { method: 'POST' }),
                    )
                  }
                >
                  Réinitialiser le mot de passe
                </button>
              )}
              {user.failedAttempts > 0 && (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() =>
                    void run('Débloquer le compte', () =>
                      api(`/admin/users/${user.id}/unlock`, { method: 'POST' }),
                    )
                  }
                >
                  Débloquer
                </button>
              )}
              {!user.activated && user.isActive && (
                <button
                  type="button"
                  className="button-secondary"
                  disabled={user.storeEmailMissing}
                  onClick={() =>
                    void run('Renvoyer le lien d’activation', () =>
                      api(`/admin/users/${user.id}/activation`, { method: 'POST' }),
                    )
                  }
                >
                  Renvoyer le lien d’activation
                </button>
              )}
              {fullManager && user.kind === 'PERSON' && user.mfaEnabled && (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() =>
                    void run('Réinitialiser la double authentification', () =>
                      api(`/admin/users/${user.id}/mfa-reset`, { method: 'POST' }),
                    )
                  }
                >
                  Réinitialiser la double authentification
                </button>
              )}
              {fullManager && user.kind === 'PERSON' && (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => {
                    setEditing(true);
                  }}
                >
                  Modifier le profil et les rattachements
                </button>
              )}
              {user.isActive ? (
                <button
                  type="button"
                  className="button-danger"
                  onClick={() =>
                    void run('Désactiver le compte (sessions fermées immédiatement)', () =>
                      api(`/admin/users/${user.id}/deactivate`, { method: 'POST' }),
                    )
                  }
                >
                  Désactiver
                </button>
              ) : (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() =>
                    void run('Réactiver le compte', () =>
                      api(`/admin/users/${user.id}/reactivate`, { method: 'POST' }),
                    )
                  }
                >
                  Réactiver
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {editing && fullManager && (
        <EditUser
          user={user}
          onDone={(text) => {
            setEditing(false);
            if (text) setMessage({ tone: 'success', text });
            reload();
          }}
        />
      )}
    </section>
  );
}

function EditUser({ user, onDone }: { user: AdminUser; onDone: (message?: string) => void }) {
  const [attachments, setAttachments] = useState<Attachments>({
    role: user.role,
    legalEntityIds: user.legalEntityIds,
    personId: user.personId,
    spaces: user.spaces,
  });
  const [drh, setDrh] = useState(user.personalPermissions.includes('users.manage.limited'));
  const [error, setError] = useState<string>();

  async function save() {
    setError(undefined);
    try {
      await api(`/admin/users/${user.id}`, {
        method: 'PATCH',
        body: {
          ...(attachments.role !== 'STORE' ? { role: attachments.role } : {}),
          legalEntityIds: attachments.legalEntityIds,
          personId: attachments.role === 'MRDR' ? attachments.personId : null,
          ...(attachments.spaces ? { spaces: attachments.spaces } : {}),
          personalPermissions: drh ? ['users.manage.limited'] : [],
        },
      });
      onDone(
        'Profil enregistré. Les sessions ouvertes du compte ont été fermées si le profil ou les entités ont changé.',
      );
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  return (
    <form
      className="card form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      noValidate
    >
      <h2>Modifier le profil et les rattachements</h2>
      {error && <Alert tone="error">{error}</Alert>}
      <AttachmentFields
        value={attachments}
        onChange={setAttachments}
        allowProtectedRoles
        allowSpaces
      />
      <label className="checkbox">
        <input
          type="checkbox"
          checked={drh}
          onChange={(event) => {
            setDrh(event.target.checked);
          }}
        />
        Gestion limitée des comptes (compte DRH)
      </label>
      <div className="actions">
        <button type="submit" className="button-primary">
          Enregistrer
        </button>
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            onDone();
          }}
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
