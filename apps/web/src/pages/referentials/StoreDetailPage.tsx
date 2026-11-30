import { BANNER_LABELS, storeDetailSchema, type StoreInput } from '@portail/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, errorMessage } from '../../api/client';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { useReferentials } from '../admin/referentials';
import { ReferentialsNav } from './ReferentialsNav';
import { StoreForm } from './StoreForm';

const fullName = (person: { firstName: string; lastName: string } | null) =>
  person ? `${person.firstName} ${person.lastName}` : '—';

export function StoreDetailPage() {
  const { id = '' } = useParams();
  const { hasPermission } = useAuth();
  const { entities } = useReferentials();
  const { data: store, error, reload } = useApi(`/stores/${id}`, storeDetailSchema);
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string }>();
  const canEdit = hasPermission('admin');

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!store)
    return (
      <p role="status" className="muted">
        Chargement…
      </p>
    );

  async function toggleActive() {
    if (!store) return;
    setMessage(undefined);
    try {
      if (store.isActive) {
        if (
          !window.confirm(
            'Désactiver ce magasin ? Son compte magasin sera coupé immédiatement ; ses données sont conservées.',
          )
        )
          return;
        await api(`/stores/${store.id}/deactivate`, { method: 'POST', body: { reason } });
        setMessage({ tone: 'success', text: 'Magasin désactivé. Son compte magasin est coupé.' });
      } else {
        await api(`/stores/${store.id}/reactivate`, { method: 'POST' });
        setMessage({
          tone: 'success',
          text: 'Magasin réactivé. Réactivez son compte et renouvelez son code depuis « Comptes ».',
        });
      }
      reload();
    } catch (caught) {
      setMessage({ tone: 'error', text: errorMessage(caught) });
    }
  }

  return (
    <section aria-labelledby="titre-magasin" className="page">
      <ReferentialsNav />
      <p>
        <Link to="/referentiels/magasins">← Magasins</Link>
      </p>
      <h1 id="titre-magasin">
        {store.gescode} – {store.name}
      </h1>
      {!store.isActive && (
        <Alert tone="info">
          Magasin inactif depuis le{' '}
          {new Date(store.deactivatedAt ?? '').toLocaleDateString('fr-FR')} :{' '}
          {store.deactivationReason}
        </Alert>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      {editing ? (
        <StoreForm
          initial={store}
          submitLabel="Enregistrer"
          onSubmit={async (input: StoreInput) => {
            const { gescode: _gescode, ...changes } = input;
            await api(`/stores/${store.id}`, { method: 'PATCH', body: changes });
            setEditing(false);
            setMessage({ tone: 'success', text: 'Magasin enregistré.' });
            reload();
          }}
        />
      ) : (
        <div className="grid-2">
          <div className="card">
            <h2>Coordonnées</h2>
            <dl className="details">
              <dt>Enseigne</dt>
              <dd>{BANNER_LABELS[store.banner]}</dd>
              <dt>Nom commercial</dt>
              <dd>{store.tradeName ?? '—'}</dd>
              <dt>Entité</dt>
              <dd>{entities.find((entity) => entity.id === store.legalEntityId)?.name ?? '—'}</dd>
              <dt>Adresse</dt>
              <dd>
                {[store.addressLine, [store.postalCode, store.city].filter(Boolean).join(' ')]
                  .filter(Boolean)
                  .join(', ') || '—'}
              </dd>
              <dt>Téléphone</dt>
              <dd>
                {store.phone ? (
                  <a href={`tel:${store.phone.replace(/\s/g, '')}`}>{store.phone}</a>
                ) : (
                  '—'
                )}
              </dd>
              <dt>E-mail</dt>
              <dd>{store.email ? <a href={`mailto:${store.email}`}>{store.email}</a> : '—'}</dd>
              <dt>Horaires</dt>
              <dd className="preline">{store.openingHours ?? '—'}</dd>
            </dl>
          </div>
          <div className="card">
            <h2>Organisation</h2>
            <dl className="details">
              <dt>MR</dt>
              <dd>
                {store.regionalManager ? (
                  <Link to={`/referentiels/organigramme/${store.regionalManager.id}`}>
                    {fullName(store.regionalManager)}
                  </Link>
                ) : (
                  '—'
                )}
              </dd>
              <dt>DR</dt>
              <dd>{fullName(store.regionalDirector)}</dd>
              <dt>Chargé(e) RH</dt>
              <dd>{fullName(store.hrOfficer)}</dd>
              <dt>Régime de mutuelle</dt>
              <dd>{store.mutualInsuranceScheme ?? '—'}</dd>
              <dt>Convention collective</dt>
              <dd>{store.collectiveAgreement ?? '—'}</dd>
            </dl>
          </div>
          {canEdit && (
            <div className="card stack">
              <h2>Actions</h2>
              <button
                type="button"
                className="button-secondary"
                onClick={() => {
                  setEditing(true);
                }}
              >
                Modifier
              </button>
              {store.isActive && (
                <div className="field">
                  <label htmlFor="motif">Motif de désactivation</label>
                  <input
                    id="motif"
                    value={reason}
                    placeholder="Cession, fermeture…"
                    onChange={(event) => {
                      setReason(event.target.value);
                    }}
                  />
                </div>
              )}
              <button
                type="button"
                className={store.isActive ? 'button-danger' : 'button-secondary'}
                disabled={store.isActive && !reason.trim()}
                onClick={() => void toggleActive()}
              >
                {store.isActive ? 'Désactiver le magasin' : 'Réactiver le magasin'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function StoreCreatePage() {
  const navigate = useNavigate();
  return (
    <section aria-labelledby="titre-nouveau-magasin" className="page">
      <ReferentialsNav />
      <h1 id="titre-nouveau-magasin">Nouveau magasin</h1>
      <StoreForm
        submitLabel="Créer le magasin"
        onSubmit={async (input) => {
          const created = await api('/stores', {
            method: 'POST',
            body: input,
            schema: storeDetailSchema,
          });
          void navigate(`/referentiels/magasins/${created.id}`);
        }}
      />
    </section>
  );
}
