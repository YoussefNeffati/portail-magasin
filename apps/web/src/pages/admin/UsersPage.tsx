import { ROLE_LABELS, ROLES, userListResponseSchema, type Role } from '@portail/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { displayName, formatDate } from './labels';

/** Comptes : recherche, filtres, comptes inactifs depuis 90 jours, export pour la RH. */
export function UsersPage() {
  const { hasPermission } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | ''>('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [inactiveOnly, setInactiveOnly] = useState(false);
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ status, page: String(page), pageSize: '25' });
  if (q.trim()) params.set('q', q.trim());
  if (role) params.set('role', role);
  if (inactiveOnly) params.set('inactiveOnly', 'true');
  const { data, error, loading } = useApi(
    `/admin/users?${params.toString()}`,
    userListResponseSchema,
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section aria-labelledby="titre-comptes" className="page">
      <div className="page-header">
        <h1 id="titre-comptes">Comptes</h1>
        <div className="actions">
          <a className="button-secondary button-link" href="/admin/users/export.csv" download>
            Exporter les comptes actifs
          </a>
          {hasPermission('users.manage') && (
            <Link className="button-secondary button-link" to="/referentiels/import?type=users">
              Importer des comptes
            </Link>
          )}
          <Link className="button-primary button-link" to="/admin/utilisateurs/nouveau">
            Nouveau compte
          </Link>
        </div>
      </div>

      <form
        className="filters"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <div className="field">
          <label htmlFor="filtre-recherche">Rechercher</label>
          <input
            id="filtre-recherche"
            type="search"
            value={q}
            placeholder="Nom, e-mail ou Gescode"
            onChange={(event) => {
              setQ(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="filtre-profil">Profil</label>
          <select
            id="filtre-profil"
            value={role}
            onChange={(event) => {
              setRole(event.target.value as Role | '');
              setPage(1);
            }}
          >
            <option value="">Tous</option>
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {ROLE_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="filtre-etat">État</label>
          <select
            id="filtre-etat"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as typeof status);
              setPage(1);
            }}
          >
            <option value="active">Actifs</option>
            <option value="inactive">Désactivés</option>
            <option value="all">Tous</option>
          </select>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={inactiveOnly}
            onChange={(event) => {
              setInactiveOnly(event.target.checked);
              setPage(1);
            }}
          />
          Sans connexion depuis 90 jours
        </label>
      </form>

      {error && <Alert tone="error">{error}</Alert>}
      {loading && !data && (
        <p role="status" className="muted">
          Chargement…
        </p>
      )}
      {data && (
        <>
          <p className="muted" aria-live="polite">
            {data.total} compte(s)
          </p>
          <ul className="list" aria-label="Comptes">
            {data.items.map((user) => (
              <li key={user.id} className="list-item">
                <Link to={`/admin/utilisateurs/${user.id}`} className="list-link">
                  <span className="list-title">{displayName(user)}</span>
                  <span className="list-meta">
                    {user.kind === 'PERSON' ? user.login : 'Compte partagé'} ·{' '}
                    {ROLE_LABELS[user.role]}
                  </span>
                  <span className="badges">
                    {!user.isActive && <span className="badge badge-muted">Désactivé</span>}
                    {user.isActive && !user.activated && (
                      <span className="badge">Activation en attente</span>
                    )}
                    {user.inactiveAlert && (
                      <span className="badge badge-warning">Inactif depuis 90 jours</span>
                    )}
                    {user.failedAttempts > 0 && (
                      <span className="badge badge-warning">{user.failedAttempts} échec(s)</span>
                    )}
                    <span className="list-meta">
                      Dernière connexion : {formatDate(user.lastLoginAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav className="pagination" aria-label="Pagination">
              <button
                type="button"
                className="button-secondary"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                Précédent
              </button>
              <span>
                Page {page} sur {pages}
              </span>
              <button
                type="button"
                className="button-secondary"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                Suivant
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
