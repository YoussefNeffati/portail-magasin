import ExcelJS from 'exceljs';

export interface SheetColumn {
  header: string;
  width?: number;
}

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1D4F7A' },
};

/** Classeur mis en forme : en-tête figé, filtres, largeurs ; une feuille d'aide facultative. */
export async function buildWorkbook(
  sheetName: string,
  columns: readonly SheetColumn[],
  rows: readonly (readonly (string | number | null)[])[],
  help?: readonly (readonly string[])[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Portail magasin';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map((column) => ({ header: column.header, width: column.width ?? 20 }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 30;
  for (const row of rows) sheet.addRow([...row]);
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  if (help) {
    const helpSheet = workbook.addWorksheet('Aide');
    helpSheet.columns = [
      { header: 'Colonne', width: 28 },
      { header: 'Obligatoire', width: 12 },
      { header: 'Règle', width: 90 },
    ];
    helpSheet.getRow(1).font = { bold: true };
    for (const line of help) helpSheet.addRow([...line]);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export interface RawRow {
  /** Numéro de ligne dans le fichier (1 = en-tête). */
  line: number;
  cells: Record<string, string>;
}

export interface ReadSheet {
  headers: string[];
  rows: RawRow[];
}

export class UnreadableFileError extends Error {}

/** Normalise un intitulé pour comparer des en-têtes : sans accents, casse ni espaces superflus. */
export function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('text' in value) return value.text;
    if ('result' in value) return cellText(value.result);
    if ('error' in value) return '';
    return '';
  }
  return String(value);
}

export const MAX_IMPORT_ROWS = 5000;

/**
 * Lit la première feuille d'un classeur .xlsx. Les lignes vides sont ignorées ; au-delà de
 * MAX_IMPORT_ROWS lignes, le fichier est refusé.
 */
export async function readWorkbook(buffer: Buffer): Promise<ReadSheet> {
  // Un .xlsx est une archive ZIP : on vérifie la signature avant toute analyse.
  if (buffer.length < 4 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new UnreadableFileError('Ce fichier n’est pas un classeur Excel (.xlsx).');
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new UnreadableFileError('Le classeur est illisible ou endommagé.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new UnreadableFileError('Le classeur ne contient aucune feuille.');
  if (sheet.actualRowCount > MAX_IMPORT_ROWS + 1) {
    throw new UnreadableFileError(
      `Le fichier dépasse ${String(MAX_IMPORT_ROWS)} lignes : découpez-le.`,
    );
  }

  const headers: string[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, column) => {
    headers[column - 1] = cellText(cell.value).trim();
  });
  const rows: RawRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, line) => {
    if (line === 1) return;
    const cells: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (header) cells[header] = cellText(row.getCell(index + 1).value).trim();
    });
    if (Object.values(cells).some(Boolean)) rows.push({ line, cells });
  });
  return { headers: headers.filter(Boolean), rows };
}
