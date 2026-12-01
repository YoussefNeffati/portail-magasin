import type { SanctionStats } from '@portail/shared';
import { barChart, documentTitle, heading, line, render } from '../documents/pdf.js';
import { exportWorkbook } from '../documents/export-kit.js';
import type { ChartSpec } from '../documents/xlsx-charts.js';

type Rows = SanctionStats['byStatus'];

/** Statistiques RH : agrégats seulement, sans aucune donnée nominative (prompt 05, tâche 8). */
export async function buildHrStatsWorkbook(
  stats: SanctionStats,
  scopeLabel?: string,
): Promise<Buffer> {
  const book = exportWorkbook({ title: 'Statistiques RH', space: 'HR', scopeLabel });
  const sheet = book.summarySheet(
    'Synthèse',
    'Demandes de sanction – statistiques (agrégats, sans donnée nominative)',
    [40, 12],
  );
  const summary: [string, number | null][] = [
    ['Demandes', stats.count],
    ['En cours', stats.open],
    ['Clôturées', stats.closed],
    ['Fautes graves signalées', stats.seriousMisconduct],
    ['Délai moyen jusqu’à la clôture (jours)', stats.avgDaysToClose],
    ['Délai moyen constat → dépôt (jours)', stats.avgDaysFindingToFiling],
  ];
  summary.forEach(([label, value], index) => {
    sheet.getRow(2 + index).values = [label, value];
  });
  const charts: ChartSpec[] = [];
  let row = 2 + summary.length + 2;
  const block = (title: string, rows: Rows, kind: ChartSpec['kind']) => {
    sheet.getRow(row).values = [title, 'Nombre'];
    sheet.getRow(row).font = { bold: true };
    rows.forEach((item, index) => {
      sheet.getRow(row + 1 + index).values = [item.label, item.count];
    });
    const first = row + 1;
    const last = Math.max(first, row + rows.length);
    charts.push({
      sheet: 'Synthèse',
      title,
      kind,
      categories: `$A$${String(first)}:$A$${String(last)}`,
      series: [{ name: 'Demandes', values: `$B$${String(first)}:$B$${String(last)}` }],
      anchor: { col: 3, row: charts.length * 16 + 1, width: 7, height: 15 },
    });
    row = last + 3;
  };
  block('Par manquement', stats.byMisconduct, 'bar');
  block('Par issue', stats.byOutcome, 'bar');
  block('Par stade', stats.byStatus, 'bar');
  block('Par mois de dépôt', stats.byMonth, 'column');
  return book.finalize(charts);
}

export function buildHrStatsPdf(stats: SanctionStats, scopeLabel: string): Promise<Buffer> {
  return render(
    (doc) => {
      documentTitle(doc, 'Demandes de sanction – statistiques', {
        space: 'HR',
        scopeLabel,
        lines: ['Agrégats sans donnée nominative.'],
      });
      heading(doc, 'Synthèse');
      line(doc, 'Demandes', String(stats.count));
      line(doc, 'En cours', String(stats.open));
      line(doc, 'Clôturées', String(stats.closed));
      line(doc, 'Fautes graves signalées', String(stats.seriousMisconduct));
      line(
        doc,
        'Délai moyen jusqu’à la clôture',
        stats.avgDaysToClose === null ? null : `${String(stats.avgDaysToClose)} jours`,
      );
      line(
        doc,
        'Délai moyen constat → dépôt',
        stats.avgDaysFindingToFiling === null
          ? null
          : `${String(stats.avgDaysFindingToFiling)} jours`,
      );
      barChart(doc, 'Par manquement', stats.byMisconduct);
      barChart(doc, 'Par issue', stats.byOutcome);
      barChart(doc, 'Par stade', stats.byStatus);
      barChart(doc, 'Par mois de dépôt', stats.byMonth);
    },
    'Statistiques RH',
    { space: 'HR' },
  );
}
