import PDFDocument from 'pdfkit';

/** Briques communes des documents PDF du portail (bons, rapports, récapitulatifs). */
export const PRIMARY = '#1d4f7a';

export function render(build: (doc: PDFKit.PDFDocument) => void, title: string): Promise<Buffer> {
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
