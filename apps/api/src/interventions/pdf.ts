import {
  formatEuros,
  INTERVENTION_SERVICE_LABELS,
  URGENCY_LABELS,
  type InterventionService,
  type InterventionStats,
  type Urgency,
} from '@portail/shared';
import PDFDocument from 'pdfkit';

/**
 * Version du modèle de bon d'intervention. Toute modification du contenu ou de la mise en page
 * l'incrémente : chaque bon envoyé garde la version utilisée (traçabilité, docs/04).
 */
export const WORK_ORDER_TEMPLATE_VERSION = 1;

const PRIMARY = '#1d4f7a';

function render(build: (doc: PDFKit.PDFDocument) => void, title: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: title, Creator: 'Portail magasin' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

function heading(doc: PDFKit.PDFDocument, text: string): void {
  doc
    .moveDown(0.8)
    .fillColor(PRIMARY)
    .font('Helvetica-Bold')
    .fontSize(12)
    .text(text)
    .fillColor('black')
    .font('Helvetica')
    .fontSize(10)
    .moveDown(0.3);
}

function line(doc: PDFKit.PDFDocument, label: string, value: string | null | undefined): void {
  doc
    .font('Helvetica-Bold')
    .text(`${label} : `, { continued: true })
    .font('Helvetica')
    .text(value ?? '—');
}

export interface WorkOrderData {
  number: string;
  issuedAt: Date;
  service: InterventionService;
  urgency: Urgency;
  breakdownType: string;
  description: string;
  deadline: string | null;
  message: string | null;
  store: {
    gescode: string;
    name: string;
    addressLine: string | null;
    postalCode: string | null;
    city: string | null;
    phone: string | null;
    openingHours: string | null;
  };
  provider: { name: string };
  entityName: string;
}

/** Bon d'intervention adressé au prestataire : sans donnée personnelle superflue (docs/05). */
export function buildWorkOrderPdf(data: WorkOrderData): Promise<Buffer> {
  return render((doc) => {
    doc
      .fillColor(PRIMARY)
      .font('Helvetica-Bold')
      .fontSize(18)
      .text('Bon d’intervention')
      .fillColor('black');
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(`Demande n° ${data.number} – émis le ${data.issuedAt.toLocaleDateString('fr-FR')}`);
    doc.text(`Émetteur : ${data.entityName}, service ${INTERVENTION_SERVICE_LABELS[data.service]}`);

    heading(doc, 'Prestataire');
    doc.text(data.provider.name);

    heading(doc, 'Lieu d’intervention');
    line(doc, 'Magasin', `${data.store.gescode} – ${data.store.name}`);
    line(
      doc,
      'Adresse',
      [data.store.addressLine, [data.store.postalCode, data.store.city].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(', ') || null,
    );
    line(doc, 'Téléphone du magasin', data.store.phone);
    line(doc, 'Horaires', data.store.openingHours);

    heading(doc, 'Intervention demandée');
    line(doc, 'Type de panne', data.breakdownType);
    line(doc, 'Urgence', URGENCY_LABELS[data.urgency]);
    line(
      doc,
      'Délai souhaité',
      data.deadline
        ? new Date(`${data.deadline}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })
        : null,
    );
    doc
      .moveDown(0.3)
      .font('Helvetica-Bold')
      .text('Description')
      .font('Helvetica')
      .text(data.description);
    if (data.message)
      doc
        .moveDown(0.3)
        .font('Helvetica-Bold')
        .text('Message du siège')
        .font('Helvetica')
        .text(data.message);

    doc
      .moveDown(2)
      .fontSize(8)
      .fillColor('#555555')
      .text(
        `Merci de rappeler le numéro ${data.number} sur le devis et la facture. Modèle de bon v${String(WORK_ORDER_TEMPLATE_VERSION)}.`,
      );
  }, `Bon d’intervention ${data.number}`);
}

function barChart(
  doc: PDFKit.PDFDocument,
  title: string,
  rows: { label: string; count: number }[],
): void {
  heading(doc, title);
  if (rows.length === 0) {
    doc.text('Aucune donnée.');
    return;
  }
  const max = Math.max(...rows.map((row) => row.count), 1);
  const left = doc.page.margins.left;
  const labelWidth = 170;
  const barMax = doc.page.width - left - doc.page.margins.right - labelWidth - 40;
  for (const row of rows.slice(0, 15)) {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 20) doc.addPage();
    const y = doc.y;
    doc
      .fontSize(9)
      .fillColor('black')
      .text(row.label, left, y, { width: labelWidth - 8, ellipsis: true, lineBreak: false });
    const width = Math.max(1, (row.count / max) * barMax);
    doc.rect(left + labelWidth, y + 1, width, 9).fill(PRIMARY);
    doc
      .fillColor('black')
      .text(String(row.count), left + labelWidth + width + 4, y, { lineBreak: false });
    doc.x = left;
    doc.y = y + 14;
  }
  doc.fontSize(10);
}

/** Édition PDF des analyses (prompt 03, tâche 10), au périmètre de l'écran. */
export function buildStatsPdf(
  stats: InterventionStats,
  scopeLabel: string,
  generatedAt = new Date(),
): Promise<Buffer> {
  return render((doc) => {
    doc
      .fillColor(PRIMARY)
      .font('Helvetica-Bold')
      .fontSize(18)
      .text('Demandes d’intervention – analyses')
      .fillColor('black');
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(`Périmètre : ${scopeLabel}`)
      .text(`Édité le ${generatedAt.toLocaleString('fr-FR')}`);
    heading(doc, 'Synthèse');
    line(doc, 'Demandes', String(stats.total));
    line(doc, 'En cours', String(stats.open));
    line(doc, 'Clôturées', String(stats.closed));
    line(
      doc,
      'Délai moyen jusqu’à l’acceptation',
      stats.avgHoursToAccept === null ? null : `${stats.avgHoursToAccept.toFixed(1)} h`,
    );
    line(
      doc,
      'Délai moyen jusqu’à la clôture',
      stats.avgHoursToClose === null ? null : `${(stats.avgHoursToClose / 24).toFixed(1)} jours`,
    );
    line(doc, 'Montant HT', formatEuros(stats.amountCents));
    barChart(doc, 'Par stade', stats.byStatus);
    barChart(doc, 'Par service', stats.byService);
    barChart(doc, 'Par urgence', stats.byUrgency);
    barChart(doc, 'Par type de panne', stats.byBreakdownType);
    barChart(doc, 'Par prestataire', stats.byProvider);
    barChart(doc, 'Par magasin (15 premiers)', stats.byStore);
    barChart(doc, 'Par mois', stats.byMonth);
  }, 'Analyses des demandes d’intervention');
}
