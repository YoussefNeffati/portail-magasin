import {
  AUDIT_LEVEL_LABELS,
  DISCREPANCY_REASON_LABELS,
  type DiscrepancyDto,
  type DiscrepancyStatRow,
  type DiscrepancyStats,
  type FinanceAuditStats,
  type FinanceAuditSummary,
  type SafeFundSummary,
} from '@portail/shared';
import ExcelJS from 'exceljs';
import { addNativeCharts, type ChartSpec } from '../documents/xlsx-charts.js';

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1D4F7A' },
};
const EUROS = '#,##0.00 "€";[Red]-#,##0.00 "€"';
const PERCENT = '0.0 %';

/** Montant en euros pour une cellule : l'entier en centimes reste la source exacte. */
const euros = (cents: number) => cents / 100;

function sheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: readonly { header: string; width?: number; format?: string }[],
) {
  const ws = workbook.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map((column) => ({
    header: column.header,
    width: column.width ?? 18,
    ...(column.format ? { style: { numFmt: column.format } } : {}),
  }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 30;
  return ws;
}

function finish(ws: ExcelJS.Worksheet, columns: number): void {
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns } };
}

function newWorkbook(): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portail magasin';
  workbook.created = new Date();
  return workbook;
}

/** Tableau de synthèse « libellé / nombre / montant » ; renvoie la plage utile pour un graphique. */
function statBlock(
  ws: ExcelJS.Worksheet,
  startRow: number,
  title: string,
  rows: readonly DiscrepancyStatRow[],
): { first: number; last: number; next: number } {
  ws.getCell(startRow, 1).value = title;
  ws.getCell(startRow, 1).font = { bold: true, size: 12, color: { argb: 'FF1D4F7A' } };
  const header = ws.getRow(startRow + 1);
  header.values = ['', 'Nombre', 'Montant cumulé', 'Excédents', 'Manques'];
  header.font = { bold: true };
  rows.forEach((row, index) => {
    const line = ws.getRow(startRow + 2 + index);
    line.values = [
      row.label,
      row.count,
      euros(row.totalCents),
      euros(row.positiveCents),
      euros(row.negativeCents),
    ];
    for (const column of [3, 4, 5]) line.getCell(column).numFmt = EUROS;
  });
  const first = startRow + 2;
  const last = Math.max(first, startRow + 1 + rows.length);
  return { first, last, next: last + 3 };
}

export async function buildDiscrepanciesWorkbook(
  items: readonly DiscrepancyDto[],
  stats: DiscrepancyStats,
): Promise<Buffer> {
  const workbook = newWorkbook();
  const list = sheet(workbook, 'Écarts', [
    { header: 'Numéro', width: 14 },
    { header: 'Date', width: 12 },
    { header: 'Gescode', width: 10 },
    { header: 'Magasin', width: 26 },
    { header: 'Montant', width: 14, format: EUROS },
    { header: 'Motif', width: 30 },
    { header: 'Commentaire', width: 40 },
    { header: 'Déclarant', width: 24 },
    { header: 'Fonction', width: 16 },
    { header: 'Pièces', width: 8 },
    { header: 'Envoi', width: 10 },
  ]);
  for (const item of items) {
    const row = list.addRow([
      item.number,
      new Date(`${item.date}T00:00:00Z`),
      item.store.gescode,
      item.store.name,
      euros(item.amountCents),
      DISCREPANCY_REASON_LABELS[item.reason],
      item.comment ?? '',
      item.declarantName ?? '',
      item.declarantRole ?? '',
      item.attachments.length,
      item.mailStatus === 'SENT' ? 'Envoyé' : item.mailStatus === 'FAILED' ? 'Échec' : 'En file',
    ]);
    row.getCell(2).numFmt = 'dd/mm/yyyy';
    if (item.amountCents < 0) row.getCell(5).font = { color: { argb: 'FFB91C1C' } };
  }
  finish(list, 11);

  const summary = workbook.addWorksheet('Synthèse');
  summary.columns = [{ width: 36 }, { width: 10 }, { width: 16 }, { width: 14 }, { width: 14 }];
  summary.getCell(1, 1).value = 'Écarts de caisse – synthèse';
  summary.getCell(1, 1).font = { bold: true, size: 14 };
  summary.getRow(2).values = ['Écarts', stats.count];
  summary.getRow(3).values = ['Montant cumulé', euros(stats.totalCents)];
  summary.getRow(4).values = ['Excédents', euros(stats.positiveCents)];
  summary.getRow(5).values = ['Manques', euros(stats.negativeCents)];
  for (const row of [3, 4, 5]) summary.getCell(row, 2).numFmt = EUROS;
  const reason = statBlock(summary, 7, 'Par motif', stats.byReason);
  const month = statBlock(summary, reason.next, 'Par mois', stats.byMonth);
  const manager = statBlock(summary, month.next, 'Par MR', stats.byManager);
  const director = statBlock(summary, manager.next, 'Par DR', stats.byDirector);
  statBlock(summary, director.next, 'Par magasin', stats.byStore);

  const charts: ChartSpec[] = [
    {
      sheet: 'Synthèse',
      title: 'Écarts par motif',
      kind: 'bar',
      categories: `$A$${String(reason.first)}:$A$${String(reason.last)}`,
      series: [{ name: 'Nombre', values: `$B$${String(reason.first)}:$B$${String(reason.last)}` }],
      anchor: { col: 6, row: 1, width: 8, height: 14 },
    },
    {
      sheet: 'Synthèse',
      title: 'Montant cumulé par mois (€)',
      kind: 'column',
      categories: `$A$${String(month.first)}:$A$${String(month.last)}`,
      series: [
        {
          name: 'Excédents',
          values: `$D$${String(month.first)}:$D$${String(month.last)}`,
          color: '15803D',
        },
        {
          name: 'Manques',
          values: `$E$${String(month.first)}:$E$${String(month.last)}`,
          color: 'B91C1C',
        },
      ],
      anchor: { col: 6, row: 16, width: 8, height: 16 },
    },
  ];
  return addNativeCharts(Buffer.from(await workbook.xlsx.writeBuffer()), charts);
}

export async function buildSafeFundsWorkbook(items: readonly SafeFundSummary[]): Promise<Buffer> {
  const workbook = newWorkbook();
  const ws = sheet(workbook, 'Fonds de coffre', [
    { header: 'Année', width: 8 },
    { header: 'Gescode', width: 10 },
    { header: 'Magasin', width: 26 },
    { header: 'Référence', width: 14, format: EUROS },
    { header: 'Montant courant', width: 16, format: EUROS },
    { header: 'Écart', width: 14, format: EUROS },
    { header: 'Mouvements', width: 12 },
    { header: 'Archivé', width: 10 },
  ]);
  for (const item of items) {
    const row = ws.addRow([
      item.year,
      item.store.gescode,
      item.store.name,
      euros(item.referenceCents),
      item.currentCents === undefined ? null : euros(item.currentCents),
      item.gapCents === undefined ? null : euros(item.gapCents),
      item.movementCount ?? null,
      item.archivedAt ? 'Oui' : 'Non',
    ]);
    if ((item.gapCents ?? 0) < 0) row.getCell(6).font = { color: { argb: 'FFB91C1C' } };
  }
  finish(ws, 8);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function buildAuditsWorkbook(
  items: readonly FinanceAuditSummary[],
  stats: FinanceAuditStats,
  groupLabel: string,
): Promise<Buffer> {
  const workbook = newWorkbook();
  const list = sheet(workbook, 'Audits', [
    { header: 'Numéro', width: 14 },
    { header: 'Date', width: 12 },
    { header: 'Gescode', width: 10 },
    { header: 'Magasin', width: 26 },
    { header: 'Auditeur', width: 22 },
    { header: 'Statut', width: 12 },
    { header: 'Score', width: 10, format: PERCENT },
    { header: 'Niveau', width: 18 },
    { header: 'Critiques non conformes', width: 14 },
    { header: 'Plans ouverts', width: 12 },
    { header: 'Plans en retard', width: 12 },
    { header: 'Modèle', width: 30 },
  ]);
  const levelColor = {
    SATISFACTORY: 'FFD7F2DD',
    TO_IMPROVE: 'FFFFF1C2',
    UNSATISFACTORY: 'FFFDE2E1',
  };
  for (const item of items) {
    const row = list.addRow([
      item.number,
      new Date(`${item.auditDate}T00:00:00Z`),
      item.store.gescode,
      item.store.name,
      item.auditor,
      item.status === 'VALIDATED' ? 'Validé' : 'Brouillon',
      item.scoreBp === null ? null : item.scoreBp / 10_000,
      item.level ? AUDIT_LEVEL_LABELS[item.level] : '',
      item.criticalFailures,
      item.openActions ?? null,
      item.overdueActions ?? null,
      `${item.modelName} (v${String(item.modelVersion)})`,
    ]);
    row.getCell(2).numFmt = 'dd/mm/yyyy';
    if (item.level)
      row.getCell(8).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: levelColor[item.level] },
      };
  }
  finish(list, 12);

  const summary = workbook.addWorksheet('Synthèse');
  summary.columns = [{ width: 36 }, { width: 12 }, { width: 14 }];
  summary.getCell(1, 1).value = 'Audits de magasin – synthèse';
  summary.getCell(1, 1).font = { bold: true, size: 14 };
  summary.getRow(2).values = ['Audits validés', stats.count];
  summary.getRow(3).values = [
    'Score moyen',
    stats.averageScoreBp === null ? null : stats.averageScoreBp / 10_000,
  ];
  summary.getCell(3, 2).numFmt = PERCENT;
  summary.getRow(5).values = ['Niveau', 'Audits'];
  summary.getRow(5).font = { bold: true };
  stats.byLevel.forEach((row, index) => {
    summary.getRow(6 + index).values = [row.label, row.count];
  });
  const groupStart = 6 + stats.byLevel.length + 2;
  summary.getRow(groupStart).values = [groupLabel, 'Audits', 'Score moyen'];
  summary.getRow(groupStart).font = { bold: true };
  stats.byGroup.forEach((row, index) => {
    const line = summary.getRow(groupStart + 1 + index);
    line.values = [
      row.label,
      row.count,
      row.averageScoreBp === null ? null : row.averageScoreBp / 10_000,
    ];
    line.getCell(3).numFmt = PERCENT;
  });
  const groupLast = Math.max(groupStart + 1, groupStart + stats.byGroup.length);

  const items2 = sheet(workbook, 'Non-conformités', [
    { header: 'Item', width: 60 },
    { header: 'Critique', width: 10 },
    { header: 'Audits non conformes', width: 14 },
  ]);
  for (const row of stats.topNonCompliant)
    items2.addRow([row.label, row.critical ? 'Oui' : 'Non', row.count]);
  finish(items2, 3);

  const late = sheet(workbook, 'Plans en retard', [
    { header: 'Audit', width: 14 },
    { header: 'Magasin', width: 26 },
    { header: 'Action', width: 50 },
    { header: 'Responsable', width: 20 },
    { header: 'Priorité', width: 10 },
    { header: 'Échéance', width: 12 },
  ]);
  for (const plan of stats.overdueActions) {
    const row = late.addRow([
      plan.auditNumber,
      plan.store,
      plan.action,
      plan.owner,
      { HIGH: 'Haute', MEDIUM: 'Moyenne', LOW: 'Basse' }[plan.priority],
      new Date(`${plan.dueDate}T00:00:00Z`),
    ]);
    row.getCell(6).numFmt = 'dd/mm/yyyy';
  }
  finish(late, 6);

  return addNativeCharts(Buffer.from(await workbook.xlsx.writeBuffer()), [
    {
      sheet: 'Synthèse',
      title: 'Audits par niveau',
      kind: 'column',
      categories: `$A$6:$A$${String(5 + stats.byLevel.length)}`,
      series: [{ name: 'Audits', values: `$B$6:$B$${String(5 + stats.byLevel.length)}` }],
      anchor: { col: 4, row: 1, width: 7, height: 14 },
    },
    {
      sheet: 'Synthèse',
      title: `Score moyen par ${groupLabel}`,
      kind: 'bar',
      categories: `$A$${String(groupStart + 1)}:$A$${String(groupLast)}`,
      series: [
        { name: 'Score moyen', values: `$C$${String(groupStart + 1)}:$C$${String(groupLast)}` },
      ],
      anchor: { col: 4, row: 16, width: 7, height: 16 },
    },
  ]);
}
