import { CALENDAR_KIND_LABELS, type calendarItemSchema, dashboardSchema } from '@portail/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import type { z } from 'zod';
import { useApi } from '../../api/useApi';
import { Alert } from '../../components/Alert';
import { formatDay, today } from '../finance/finance-utils';
import { PeriodPerimeter } from './PeriodPerimeter';
import { DEFAULT_PERIMETER, perimeterParams, type PerimeterValue } from './perimeter';
import { calendarSchema } from './schemas';

function shiftMonth(month: string, delta: number): string {
  const [year = 2000, index = 1] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, index - 1 + delta, 1));
  return date.toISOString().slice(0, 7);
}

function monthBounds(month: string): { from: string; to: string } {
  const [year = 2000, index = 1] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, index, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** Calendrier des échéances (plans d'action, relances, commission de sécurité, RH, formations). */
export function CalendarPage() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const { from, to } = monthBounds(month);
  const { data, error } = useApi(`/calendar?from=${from}&to=${to}`, calendarSchema);
  const label = new Date(`${month}-01T12:00:00Z`).toLocaleDateString('fr-FR', {
    month: 'long',
    year: 'numeric',
  });
  const days = [...new Set(data?.items.map((item) => item.date) ?? [])];
  return (
    <section aria-labelledby="titre-calendrier" className="page">
      <h1 id="titre-calendrier">Calendrier</h1>
      <div className="actions" role="group" aria-label="Mois affiché">
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setMonth(shiftMonth(month, -1));
          }}
        >
          ← Mois précédent
        </button>
        <h2 aria-live="polite" className="calendar-month">
          {label}
        </h2>
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setMonth(shiftMonth(month, 1));
          }}
        >
          Mois suivant →
        </button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {data?.items.length === 0 && <p className="muted">Aucune échéance ce mois-ci.</p>}
      {days.map((day) => (
        <section key={day} aria-labelledby={`jour-${day}`} className="card">
          <h3 id={`jour-${day}`}>{formatDay(day)}</h3>
          <CalendarList items={data?.items.filter((item) => item.date === day) ?? []} />
        </section>
      ))}
    </section>
  );
}

export function CalendarList({ items }: { items: readonly z.infer<typeof calendarItemSchema>[] }) {
  return (
    <ul className="list">
      {items.map((item, index) => (
        <li key={`${item.link}:${item.kind}:${String(index)}`} className="list-item">
          <span className="badge">{CALENDAR_KIND_LABELS[item.kind]}</span>{' '}
          <Link to={item.link}>{item.title}</Link>
          {item.overdue && <span className="badge badge-danger">En retard</span>}
          {item.store && <span className="muted block">{item.store}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Tableau de bord transversal : une tuile par module accessible, au périmètre choisi. */
export function DashboardPage() {
  const [perimeter, setPerimeter] = useState<PerimeterValue>(DEFAULT_PERIMETER);
  const { data, error } = useApi(
    `/dashboard?${perimeterParams(perimeter).toString()}`,
    dashboardSchema,
  );
  return (
    <section aria-labelledby="titre-tableau" className="page">
      <h1 id="titre-tableau">Tableau de bord</h1>
      <PeriodPerimeter value={perimeter} onChange={setPerimeter} />
      {error && <Alert tone="error">{error}</Alert>}
      {data?.tiles.length === 0 && (
        <p className="muted">Aucun indicateur disponible pour votre profil.</p>
      )}
      <ul className="tiles" aria-label="Indicateurs">
        {data?.tiles.map((tile) => (
          <li key={tile.key} className="tile card">
            <Link to={tile.link}>
              <span className="tile-value">{tile.value.toLocaleString('fr-FR')}</span>
              <span className="tile-label">{tile.label}</span>
            </Link>
            {tile.detail && <span className="muted block">{tile.detail}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
