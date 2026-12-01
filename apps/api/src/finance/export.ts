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
import type ExcelJS from 'exceljs';
import { EXCEL_FORMATS, exportWorkbook } from '../documents/export-kit.js';
import type { ChartSpec } from '../documents/xlsx-charts.js';

const EUROS = EXCEL_FORMATS.euros;
const PERCENT = EXCEL_FORMATS.percent;

/** Montant en euros pour une cellule : l'entier en centimes reste la source exacte. */
const euros = (cents: number) => cents / 100;

const finance = (title: string, scopeLabel?: string) =>
  exportWorkbook({ title, space: 'FINANCE', scopeLabel });

/** Tableau de synthèse « libellé / nombre / montant » ; renvoie la plage utile pour un graphique. */
function statBlock(
  ws: ExcelJS.Worksheet,
  startRow: number,
  title: string,
  rows: readonly DiscrepancyStatRow[],
): { first: number; last: number; next: number } {
  ws.getCell(startRow, 1).value = title;
  ws.getCell(startRow, 1).font = { bold: true, size: 12 };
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
  scopeLabel?: string,
): Promise<Buffer> {
  const book = finance('Écarts de caisse', scopeLabel);
  const list = book.listSheet('Écarts', [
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
    row.getCell(2).numFmt = EXCEL_FORMATS.date;
    if (item.amountCents < 0) row.getCell(5).font = { color: { argb: 'FFB91C1C' } };
  }

  const summary = book.summarySheet(
    'Synthèse',
    'Écarts de caisse – synthèse',
    [36, 10, 16, 14, 14],
  );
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
  return book.finalize(charts);
}

export async function buildSafeFundsWorkbook(
  items: readonly SafeFundSummary[],
  scopeLabel?: string,
): Promise<Buffer> {
  const book = finance('Fonds de coffre', scopeLabel);
  const ws = book.listSheet('Fonds de coffre', [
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
  return book.finalize();
}

export async function buildAuditsWorkbook(
  items: readonly FinanceAuditSummary[],
  stats: FinanceAuditStats,
  groupLabel: string,
  scopeLabel?: string,
): Promise<Buffer> {
  const book = finance('Audits de magasin', scopeLabel);
  const list = book.listSheet('Audits', [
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
    SATISFACTORY: 'D7F2DD',
    TO_IMPROVE: 'FFF1C2',
    UNSATISFACTORY: 'FDE2E1',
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
    row.getCell(2).numFmt = EXCEL_FORMATS.date;
    if (item.level) row.getCell(8).fill = book.fill(levelColor[item.level]);
  }

  const summary = book.summarySheet('Synthèse', 'Audits de magasin – synthèse', [36, 12, 14]);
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

  const items2 = book.listSheet('Non-conformités', [
    { header: 'Item', width: 60 },
    { header: 'Critique', width: 10 },
    { header: 'Audits non conformes', width: 14 },
  ]);
  for (const row of stats.topNonCompliant)
    items2.addRow([row.label, row.critical ? 'Oui' : 'Non', row.count]);

  const late = book.listSheet('Plans en retard', [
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
    row.getCell(6).numFmt = EXCEL_FORMATS.date;
  }

  return book.finalize([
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
