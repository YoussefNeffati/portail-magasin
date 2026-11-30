import {
  BANNER_LABELS,
  formatEuros,
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_STATUS_LABELS,
  URGENCY_LABELS,
  type InterventionService,
  type InterventionStatus,
} from '@portail/shared';
import ExcelJS from 'exceljs';
import { interventionView } from '../policy/interventions.js';
import type { Principal } from '../policy/policy.js';
import type { REQUEST_INCLUDE } from './intervention-service.js';
import type { Prisma } from '../generated/prisma/client.js';

type Row = Prisma.InterventionRequestGetPayload<{ include: typeof REQUEST_INCLUDE }>;

const SERVICE_COLORS: Readonly<Record<InterventionService, string>> = {
  TECHNICAL: 'FFDCEBF7',
  IT: 'FFE7F4EA',
  LEGAL_COOWNERSHIP: 'FFFFF1D6',
};

/** Couleur des stades : pré-demande (bleu), en cours (orange), terminée (vert), refus/annulation (gris). */
function statusColor(status: InterventionStatus): string {
  if (status === 'NEW' || status === 'TO_CLARIFY') return 'FFCFE2F3';
  if (status === 'REFUSED' || status === 'CANCELLED') return 'FFE0E0E0';
  if (status.startsWith('DONE')) return 'FFC6EFCE';
  if (status === 'STANDBY') return 'FFF2DCDB';
  return 'FFFFE5B4';
}

const fill = (argb: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb },
});

/**
 * Export Excel des demandes : mêmes lignes et même vue que l'écran (périmètre, vue magasin sans
 * montants ni éléments internes, vue « stade uniquement » réduite). Couleurs par service et par
 * stade ; une feuille de synthèse.
 */
export async function buildInterventionsWorkbook(
  principal: Principal,
  rows: readonly Row[],
): Promise<Buffer> {
  const view = interventionView(principal);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portail magasin';
  const sheet = workbook.addWorksheet('Demandes', { views: [{ state: 'frozen', ySplit: 1 }] });
  const columns: { header: string; width: number; value: (row: Row) => string | number | null }[] =
    [
      { header: 'Numéro', width: 18, value: (row) => row.number },
      { header: 'Date', width: 12, value: (row) => row.createdAt.toISOString().slice(0, 10) },
      { header: 'Gescode', width: 10, value: (row) => row.store.gescode },
      { header: 'Magasin', width: 26, value: (row) => row.store.name },
      { header: 'Enseigne', width: 10, value: (row) => BANNER_LABELS[row.store.banner] },
      { header: 'Service', width: 22, value: (row) => INTERVENTION_SERVICE_LABELS[row.service] },
      { header: 'Urgence', width: 16, value: (row) => URGENCY_LABELS[row.urgency] },
      { header: 'Stade', width: 28, value: (row) => INTERVENTION_STATUS_LABELS[row.status] },
    ];
  if (view !== 'track') {
    columns.push(
      { header: 'Type de panne', width: 26, value: (row) => row.breakdownType },
      { header: 'Description', width: 50, value: (row) => row.description },
      { header: 'Prestataire', width: 24, value: (row) => row.provider?.name ?? '' },
    );
  }
  if (view === 'full')
    columns.push({
      header: 'Montant HT',
      width: 14,
      value: (row) => formatEuros(row.amountExcludingTaxCents),
    });

  sheet.columns = columns.map((column) => ({ header: column.header, width: column.width }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = fill('FF1D4F7A');
  const serviceColumn = columns.findIndex((column) => column.header === 'Service') + 1;
  const statusColumn = columns.findIndex((column) => column.header === 'Stade') + 1;
  for (const row of rows) {
    const added = sheet.addRow(columns.map((column) => column.value(row)));
    added.getCell(serviceColumn).fill = fill(SERVICE_COLORS[row.service]);
    added.getCell(statusColumn).fill = fill(statusColor(row.status));
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  const summary = workbook.addWorksheet('Synthèse');
  summary.columns = [
    { header: 'Stade', width: 32 },
    { header: 'Demandes', width: 12 },
  ];
  summary.getRow(1).font = { bold: true };
  const byStatus = new Map<InterventionStatus, number>();
  for (const row of rows) byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
  for (const [status, count] of byStatus) {
    summary.addRow([INTERVENTION_STATUS_LABELS[status], count]).getCell(1).fill = fill(
      statusColor(status),
    );
  }
  summary.addRow([]);
  summary.addRow(['Service', 'Demandes']).font = { bold: true };
  const byService = new Map<InterventionService, number>();
  for (const row of rows) byService.set(row.service, (byService.get(row.service) ?? 0) + 1);
  for (const [service, count] of byService) {
    summary.addRow([INTERVENTION_SERVICE_LABELS[service], count]).getCell(1).fill = fill(
      SERVICE_COLORS[service],
    );
  }
  summary.addRow([]);
  summary.addRow(['Total', rows.length]).font = { bold: true };
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
