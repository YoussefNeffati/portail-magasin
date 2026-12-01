import {
  BANNER_LABELS,
  formatEuros,
  INTERVENTION_SERVICE_LABELS,
  INTERVENTION_STATUS_LABELS,
  SERVICE_SPACE,
  URGENCY_LABELS,
  type InterventionService,
  type InterventionStatus,
} from '@portail/shared';
import { exportWorkbook, type ExportSpace } from '../documents/export-kit.js';
import { allowedServices, interventionView } from '../policy/interventions.js';
import type { Principal } from '../policy/policy.js';
import type { REQUEST_INCLUDE } from './intervention-service.js';
import type { Prisma } from '../generated/prisma/client.js';

type Row = Prisma.InterventionRequestGetPayload<{ include: typeof REQUEST_INCLUDE }>;

const SERVICE_COLORS: Readonly<Record<InterventionService, string>> = {
  TECHNICAL: 'DCEBF7',
  IT: 'E7F4EA',
  LEGAL_COOWNERSHIP: 'FFF1D6',
};

/** Couleur des stades : pré-demande (bleu), en cours (orange), terminée (vert), refus/annulation (gris). */
function statusColor(status: InterventionStatus): string {
  if (status === 'NEW' || status === 'TO_CLARIFY') return 'CFE2F3';
  if (status === 'REFUSED' || status === 'CANCELLED') return 'E0E0E0';
  if (status.startsWith('DONE')) return 'C6EFCE';
  if (status === 'STANDBY') return 'F2DCDB';
  return 'FFE5B4';
}

/**
 * Export Excel des demandes : mêmes lignes et même vue que l'écran (périmètre, vue magasin sans
 * montants ni éléments internes, vue « stade uniquement » réduite). Couleurs par service et par
 * stade ; une feuille de synthèse. Mise en forme par le kit d'export commun.
 */
export async function buildInterventionsWorkbook(
  principal: Principal,
  rows: readonly Row[],
  scopeLabel?: string,
): Promise<Buffer> {
  const view = interventionView(principal);
  const book = exportWorkbook({
    title: 'Demandes d’intervention',
    space: singleSpace(principal),
    scopeLabel,
  });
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

  const sheet = book.listSheet(
    'Demandes',
    columns.map(({ header, width }) => ({ header, width })),
  );
  const serviceColumn = columns.findIndex((column) => column.header === 'Service') + 1;
  const statusColumn = columns.findIndex((column) => column.header === 'Stade') + 1;
  for (const row of rows) {
    const added = sheet.addRow(columns.map((column) => column.value(row)));
    added.getCell(serviceColumn).fill = book.fill(SERVICE_COLORS[row.service]);
    added.getCell(statusColumn).fill = book.fill(statusColor(row.status));
  }

  const summary = book.summarySheet('Synthèse', 'Demandes d’intervention – synthèse', [32, 12]);
  book.blockTitle(summary, 3, ['Stade', 'Demandes']);
  const byStatus = new Map<InterventionStatus, number>();
  for (const row of rows) byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
  for (const [status, count] of byStatus) {
    summary.addRow([INTERVENTION_STATUS_LABELS[status], count]).getCell(1).fill = book.fill(
      statusColor(status),
    );
  }
  summary.addRow([]);
  book.blockTitle(summary, summary.rowCount + 1, ['Service', 'Demandes']);
  const byService = new Map<InterventionService, number>();
  for (const row of rows) byService.set(row.service, (byService.get(row.service) ?? 0) + 1);
  for (const [service, count] of byService) {
    summary.addRow([INTERVENTION_SERVICE_LABELS[service], count]).getCell(1).fill = book.fill(
      SERVICE_COLORS[service],
    );
  }
  summary.addRow([]);
  summary.addRow(['Total', rows.length]).font = { bold: true };
  return book.finalize();
}

/** Couleur de l'espace du profil s'il n'en voit qu'un ; sinon la couleur commune du portail. */
function singleSpace(principal: Principal): ExportSpace {
  const services = allowedServices(principal);
  return services.length === 1 && services[0] ? SERVICE_SPACE[services[0]] : 'GENERAL';
}
