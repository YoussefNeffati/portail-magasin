import { PERSON_ROLE_LABELS, PERSON_ROLES_ORG, personSchema } from '@portail/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { useApi } from '../../api/useApi';
import { useAuth } from '../../auth/auth-context';
import { Alert } from '../../components/Alert';
import { ReferentialsNav } from './ReferentialsNav';

const schema = z.object({ items: z.array(personSchema) });

/** Organigramme par rôle : MR avec leur DR et leurs magasins, DR, chargés RH, siège. */
export function PeoplePage() {
  const { hasPermission } = useAuth();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const params = new URLSearchParams({ status });
  if (q.trim()) params.set('q', q.trim());
  const { data, error } = useApi(`/people?${params.toString()}`, schema);

  return (
    <section aria-labelledby="titre-organigramme" className="page">
      <ReferentialsNav />
      <div className="page-header">
        <h1 id="titre-organigramme">Organigramme</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/people.xlsx?${params.toString()}`}
            download
          >
            Exporter
          </a>
          {hasPermission('org.edit') && (
            <Link className="button-primary button-link" to="/referentiels/organigramme/nouveau">
              Nouvelle fiche
            </Link>
          )}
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
          <label htmlFor="o-recherche">Rechercher</label>
          <input
            id="o-recherche"
            type="search"
            placeholder="Nom ou e-mail"
            value={q}
            onChange={(event) => {
              setQ(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="o-etat">État</label>
          <select
            id="o-etat"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as typeof status);
            }}
          >
            <option value="active">Actives</option>
            <option value="inactive">Retirées</option>
            <option value="all">Toutes</option>
          </select>
        </div>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
      {data &&
        PERSON_ROLES_ORG.map((role) => {
          const group = data.items.filter((person) => person.role === role);
          if (group.length === 0) return null;
          return (
            <section key={role} aria-labelledby={`groupe-${role}`} className="group">
              <h2 id={`groupe-${role}`}>
                {PERSON_ROLE_LABELS[role]} ({group.length})
              </h2>
              <ul className="list">
                {group.map((person) => (
                  <li key={person.id} className="list-item">
                    <Link className="list-link" to={`/referentiels/organigramme/${person.id}`}>
                      <span className="list-title">
                        {person.firstName} {person.lastName}
                      </span>
                      <span className="list-meta">
                        {[person.jobTitle, person.email, person.phone].filter(Boolean).join(' · ')}
                        {role === 'REGIONAL_MANAGER' &&
                          ` · ${String(person.storeIds.length)} magasin(s)${person.manager ? ` · DR : ${person.manager.firstName} ${person.manager.lastName}` : ''}`}
                        {role === 'REGIONAL_DIRECTOR' && ` · ${String(person.reportIds.length)} MR`}
                      </span>
                      {!person.isActive && <span className="badge badge-muted">Retirée</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
    </section>
  );
}
