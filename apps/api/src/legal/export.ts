import { formatEuros, LEGAL_KIND_LABELS, type LegalAnalytics } from '@portail/shared';
import ExcelJS from 'exceljs';
import { barChart, heading, line, PRIMARY, render } from '../documents/pdf.js';
import { addNativeCharts, type ChartSpec } from '../documents/xlsx-charts.js';
import { isoDay } from '../finance/numbers.js';

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1D4F7A' },
};
const EUROS = '#,##0.00 "€"';

export interface LegalExportRow {
  number: string;
  kind: keyof typeof LEGAL_KIND_LABELS;
  eventDate: Date;
  createdAt: Date;
  store: { gescode: string; name: string };
  statusLabel: string;
  subtype: string;
  insurerReference: string | null;
  compensationCents: number | null;
  deductibleCents: number | null;
}

/** Export de la liste : la colonne « Franchise » n'existe que pour les profils autorisés. */
export async function buildLegalWorkbook(
  rows: readonly LegalExportRow[],
  withDeductible: boolean,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portail magasin';
  const sheet = workbook.addWorksheet('Déclarations', { views: [{ state: 'frozen', ySplit: 1 }] });
  const columns = [
    { header: 'Numéro', width: 16 },
    { header: 'Type', width: 26 },
    { header: 'Détail', width: 26 },
    { header: 'Date', width: 12 },
    { header: 'Gescode', width: 10 },
    { header: 'Magasin', width: 26 },
    { header: 'Statut', width: 26 },
    { header: 'Référence assureur', width: 18 },
    { header: 'Indemnisation', width: 14, style: { numFmt: EUROS } },
    ...(withDeductible ? [{ header: 'Franchise', width: 14, style: { numFmt: EUROS } }] : []),
  ];
  sheet.columns = columns;
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = HEADER_FILL;
  for (const row of rows) {
    const line = sheet.addRow([
      row.number,
      LEGAL_KIND_LABELS[row.kind],
      row.subtype,
      new Date(`${isoDay(row.eventDate)}T00:00:00Z`),
      row.store.gescode,
      row.store.name,
      row.statusLabel,
      row.insurerReference ?? '',
      row.compensationCents === null ? null : row.compensationCents / 100,
      ...(withDeductible ? [row.deductibleCents === null ? null : row.deductibleCents / 100] : []),
    ]);
    line.getCell(4).numFmt = 'dd/mm/yyyy';
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function buildLegalAnalyticsWorkbook(stats: LegalAnalytics): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portail magasin';
  const sheet = workbook.addWorksheet('Synthèse');
  sheet.columns = [{ width: 36 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 16 }];
  sheet.getCell(1, 1).value = 'Analyses juridiques';
  sheet.getCell(1, 1).font = { bold: true, size: 14 };
  sheet.getRow(2).values = ['Déclarations', stats.count];
  sheet.getRow(3).values = ['En cours', stats.open];
  sheet.getRow(4).values = ['Montants indemnisés', stats.compensationCents / 100];
  sheet.getCell(4, 2).numFmt = EUROS;
  if (stats.deductibleCents !== undefined) {
    sheet.getRow(5).values = ['Franchises', stats.deductibleCents / 100];
    sheet.getCell(5, 2).numFmt = EUROS;
  }
  const charts: ChartSpec[] = [];
  let row = 7;
  sheet.getRow(row).values = ['Par type', 'Dossiers', 'Délai moyen (j)'];
  sheet.getRow(row).font = { bold: true };
  stats.byKind.forEach((item, index) => {
    sheet.getRow(row + 1 + index).values = [item.label, item.count, item.avgDaysToClose];
  });
  charts.push({
    sheet: 'Synthèse',
    title: 'Déclarations par type',
    kind: 'bar',
    categories: `$A$${String(row + 1)}:$A$${String(row + stats.byKind.length)}`,
    series: [
      { name: 'Dossiers', values: `$B$${String(row + 1)}:$B$${String(row + stats.byKind.length)}` },
    ],
    anchor: { col: 6, row: 1, width: 7, height: 14 },
  });
  row += stats.byKind.length + 3;
  sheet.getRow(row).values = ['Mois', 'Contrôles', 'TIAC', 'Sinistres'];
  sheet.getRow(row).font = { bold: true };
  stats.byMonth.forEach((item, index) => {
    sheet.getRow(row + 1 + index).values = [item.label, item.HYGIENE, item.TIAC, item.CLAIM];
  });
  const monthLast = row + Math.max(1, stats.byMonth.length);
  charts.push({
    sheet: 'Synthèse',
    title: 'Déclarations par mois',
    kind: 'column',
    categories: `$A$${String(row + 1)}:$A$${String(monthLast)}`,
    series: [
      { name: 'Contrôles', values: `$B$${String(row + 1)}:$B$${String(monthLast)}` },
      { name: 'TIAC', values: `$C$${String(row + 1)}:$C$${String(monthLast)}` },
      { name: 'Sinistres', values: `$D$${String(row + 1)}:$D$${String(monthLast)}` },
    ],
    anchor: { col: 6, row: 16, width: 9, height: 16 },
  });
  row = monthLast + 3;
  sheet.getRow(row).values = ['Sinistres par type', 'Dossiers', '', '', 'Indemnisation'];
  sheet.getRow(row).font = { bold: true };
  stats.claimsByType.forEach((item, index) => {
    const line = sheet.getRow(row + 1 + index);
    line.values = [item.label, item.count, null, null, item.compensationCents / 100];
    line.getCell(5).numFmt = EUROS;
  });
  row += Math.max(1, stats.claimsByType.length) + 3;
  sheet.getRow(row).values = ['Niveaux d’hygiène annoncés', 'Contrôles'];
  sheet.getRow(row).font = { bold: true };
  stats.hygieneLevels.forEach((item, index) => {
    sheet.getRow(row + 1 + index).values = [item.label, item.count];
  });
  return addNativeCharts(Buffer.from(await workbook.xlsx.writeBuffer()), charts);
}

export function buildLegalAnalyticsPdf(stats: LegalAnalytics, scopeLabel: string): Promise<Buffer> {
  return render((doc) => {
    doc.fillColor(PRIMARY).font('Helvetica-Bold').fontSize(18).text('Analyses juridiques');
    doc
      .fillColor('black')
      .font('Helvetica')
      .fontSize(10)
      .text(`Périmètre : ${scopeLabel}`)
      .text(`Édité le ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`);
    heading(doc, 'Synthèse');
    line(doc, 'Déclarations', String(stats.count));
    line(doc, 'En cours', String(stats.open));
    line(doc, 'Montants indemnisés', formatEuros(stats.compensationCents));
    if (stats.deductibleCents !== undefined)
      line(doc, 'Franchises', formatEuros(stats.deductibleCents));
    for (const item of stats.byKind)
      line(
        doc,
        `Délai moyen de clôture – ${item.label}`,
        item.avgDaysToClose === null ? null : `${String(item.avgDaysToClose)} jours`,
      );
    barChart(doc, 'Par type', stats.byKind);
    barChart(doc, 'Sinistres par type', stats.claimsByType);
    barChart(doc, 'Niveaux d’hygiène annoncés', stats.hygieneLevels);
    barChart(doc, 'Services de contrôle', stats.hygieneAuthorities);
  }, 'Analyses juridiques');
}
