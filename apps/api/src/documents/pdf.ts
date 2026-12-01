import PDFDocument from 'pdfkit';
import {
  CONFIDENTIALITY_NOTICE,
  parisDateTime,
  SPACE_COLORS,
  type ExportSpace,
} from './export-kit.js';

/** Briques communes des documents PDF du portail (bons, rapports, récapitulatifs). */
export const PRIMARY = '#1d4f7a';

export interface PdfOptions {
  /** Espace propriétaire : couleur des titres. */
  space?: ExportSpace;
  /**
   * Pied de page de confidentialité sur chaque page (par défaut). Désactivé pour les documents
   * destinés à un tiers ou à l'affichage : bon au prestataire, affichages obligatoires, formulaire
   * vierge.
   */
  confidential?: boolean;
}

/**
 * Seul point de création d'un PDF (kit d'export, prompt 07) : format, propriétés, pied de page
 * de confidentialité et numérotation des pages.
 */
export function render(
  build: (doc: PDFKit.PDFDocument) => void,
  title: string,
  options: PdfOptions = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      bufferPages: true,
      info: { Title: title, Creator: 'Portail magasin' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
    build(doc);
    if (options.confidential ?? true) footer(doc);
    doc.end();
  });
}

function footer(doc: PDFKit.PDFDocument): void {
  const range = doc.bufferedPageRange();
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    const bottom = doc.page.margins.bottom;
    // Écrire dans la marge basse sans déclencher de saut de page.
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 32;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#555555')
      .text(CONFIDENTIALITY_NOTICE, doc.page.margins.left, y, { width, lineBreak: false })
      .text(
        `Page ${String(index - range.start + 1)} / ${String(range.count)}`,
        doc.page.margins.left,
        y,
        {
          width,
          align: 'right',
          lineBreak: false,
        },
      );
    doc.page.margins.bottom = bottom;
  }
  doc.fillColor('black');
}

/** Titre d'édition dans la couleur de l'espace, suivi du périmètre et de la date d'édition. */
export function documentTitle(
  doc: PDFKit.PDFDocument,
  title: string,
  options: { space?: ExportSpace; scopeLabel?: string; generatedAt?: Date; lines?: string[] } = {},
): void {
  doc
    .fillColor(`#${SPACE_COLORS[options.space ?? 'GENERAL']}`)
    .font('Helvetica-Bold')
    .fontSize(18)
    .text(title)
    .fillColor('black')
    .font('Helvetica')
    .fontSize(10);
  if (options.scopeLabel) doc.text(`Périmètre : ${options.scopeLabel}`);
  for (const text of options.lines ?? []) doc.text(text);
  doc.text(`Édité le ${parisDateTime(options.generatedAt ?? new Date())}`);
}

export function heading(doc: PDFKit.PDFDocument, text: string): void {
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

export function line(
  doc: PDFKit.PDFDocument,
  label: string,
  value: string | null | undefined,
): void {
  doc
    .font('Helvetica-Bold')
    .text(`${label} : `, { continued: true })
    .font('Helvetica')
    .text(value ?? '—');
}

export function barChart(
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
