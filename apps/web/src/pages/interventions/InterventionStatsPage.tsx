import { formatEuros, interventionStatsSchema } from '@portail/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';

const pilotageSchema = z.object({
  items: z.array(
    z.object({
      key: z.string(),
      label: z.string(),
      open: z.number(),
      closed: z.number(),
      amountCents: z.number(),
    }),
  ),
});

function hoursLabel(hours: number | null): string {
  if (hours === null) return '—';
  return hours < 48
    ? `${hours.toFixed(1).replace('.', ',')} h`
    : `${(hours / 24).toFixed(1).replace('.', ',')} j`;
}

/** Barres horizontales accessibles : la valeur est écrite, la barre n'est qu'une aide visuelle. */
function Bars({
  title,
  rows,
}: {
  title: string;
  rows: { key: string; label: string; count: number }[];
}) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <div className="card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="muted">Aucune donnée.</p>
      ) : (
        <ul className="bars">
          {rows.slice(0, 12).map((row) => (
            <li key={row.key}>
              <span className="bar-label">{row.label}</span>
              <span className="bar-track" aria-hidden="true">
                <span
                  className="bar-fill"
                  style={{ width: `${String((row.count / max) * 100)}%` }}
                />
              </span>
              <span className="bar-value">{row.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Analyses des demandes (permission stats) : chiffres calculés par le serveur dans le périmètre. */
export function InterventionStatsPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [groupBy, setGroupBy] = useState<'banner' | 'director' | 'manager'>('banner');
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const query = params.toString();
  const { data, error } = useApi(`/interventions-stats?${query}`, interventionStatsSchema);
  const pilotage = useApi(
    `/interventions-pilotage?${query}${query ? '&' : ''}groupBy=${groupBy}`,
    pilotageSchema,
  );

  return (
    <section aria-labelledby="titre-analyses" className="page">
      <p>
        <Link to="/interventions">← Demandes</Link>
      </p>
      <div className="page-header">
        <h1 id="titre-analyses">Analyses des demandes</h1>
        <div className="actions">
          <a
            className="button-secondary button-link"
            href={`/exports/interventions-stats.pdf?${query}`}
            download
          >
            Rapport PDF
          </a>
          <a
            className="button-secondary button-link"
            href={`/exports/interventions.xlsx?${query}`}
            download
          >
            Export Excel
          </a>
        </div>
      </div>
      <div className="filters card">
        <div className="field">
          <label htmlFor="stats-du">Du</label>
          <input
            id="stats-du"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="stats-au">Au</label>
          <input
            id="stats-au"
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          />
        </div>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data && (
        <>
          <dl className="kpis">
            <div className="kpi">
              <dt>Demandes</dt>
              <dd>{data.total}</dd>
            </div>
            <div className="kpi">
              <dt>En cours</dt>
              <dd>{data.open}</dd>
            </div>
            <div className="kpi">
              <dt>Clôturées</dt>
              <dd>{data.closed}</dd>
            </div>
            <div className="kpi">
              <dt>Délai moyen d’acceptation</dt>
              <dd>{hoursLabel(data.avgHoursToAccept)}</dd>
            </div>
            <div className="kpi">
              <dt>Délai moyen de clôture</dt>
              <dd>{hoursLabel(data.avgHoursToClose)}</dd>
            </div>
            <div className="kpi">
              <dt>Montant HT</dt>
              <dd>{formatEuros(data.amountCents)}</dd>
            </div>
          </dl>
          <div className="grid-2">
            <Bars title="Par stade" rows={data.byStatus} />
            <Bars title="Par service" rows={data.byService} />
            <Bars title="Par urgence" rows={data.byUrgency} />
            <Bars title="Par type de panne" rows={data.byBreakdownType} />
            <Bars title="Par magasin" rows={data.byStore} />
            <Bars title="Par mois" rows={data.byMonth} />
          </div>
          <div className="card">
            <h2>Par prestataire</h2>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Prestataire</th>
                    <th scope="col">Demandes</th>
                    <th scope="col">Montant HT</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byProvider.map((row) => (
                    <tr key={row.key}>
                      <td>{row.label}</td>
                      <td>{row.count}</td>
                      <td>{formatEuros(row.amountCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      <div className="card">
        <div className="page-header">
          <h2>Pilotage</h2>
          <div className="field">
            <label htmlFor="pilotage-par">Regrouper par</label>
            <select
              id="pilotage-par"
              value={groupBy}
              onChange={(event) => {
                setGroupBy(event.target.value as typeof groupBy);
              }}
            >
              <option value="banner">Enseigne</option>
              <option value="director">DR</option>
              <option value="manager">MR</option>
            </select>
          </div>
        </div>
        {pilotage.error && <Alert tone="error">{pilotage.error}</Alert>}
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th scope="col">Groupe</th>
                <th scope="col">En cours</th>
                <th scope="col">Clôturées</th>
                <th scope="col">Montant HT</th>
              </tr>
            </thead>
            <tbody>
              {pilotage.data?.items.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td>{row.open}</td>
                  <td>{row.closed}</td>
                  <td>{formatEuros(row.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
