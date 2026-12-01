import { SPACE_LABELS, XLSX_CONTENT_TYPE, type Space } from '@portail/shared';
import ExcelJS from 'exceljs';
import type { FastifyReply } from 'fastify';
import { addNativeCharts, type ChartSpec } from './xlsx-charts.js';

/**
 * Kit d'export unique (prompt 07, tâche 11) : **tous** les fichiers Excel et PDF produits par le
 * portail passent par ici (couleurs par espace, bandeau, en-tête et pied de page de
 * confidentialité, feuille « Informations », nom de fichier daté). Les données, elles, viennent
 * des mêmes requêtes que l'écran : le kit ne filtre rien et n'ajoute rien.
 */

export type ExportSpace = Space | 'GENERAL';

/** Couleur de chaque espace (ARGB sans « # »), reprise par l'onglet, le bandeau et les en-têtes. */
export const SPACE_COLORS: Readonly<Record<ExportSpace, string>> = {
  GENERAL: '1D4F7A',
  TECHNICAL: '1F6F8B',
  IT: '2F7D4F',
  LEGAL: '8A5A00',
  HR: '7A2E6B',
  FINANCE: '24527A',
};

export const SPACE_EXPORT_LABELS: Readonly<Record<ExportSpace, string>> = {
  GENERAL: 'Portail magasin',
  ...SPACE_LABELS,
};

export const CONFIDENTIALITY_NOTICE =
  'Document interne et confidentiel – diffusion réservée aux personnes habilitées.';

export interface ExportContext {
  /** Titre du document (bandeau, propriétés, en-tête d'impression). */
  title: string;
  space: ExportSpace;
  /** Périmètre et filtres appliqués, tels qu'affichés à l'écran. */
  scopeLabel?: string | undefined;
  generatedAt?: Date | undefined;
}

export function parisDateTime(date: Date): string {
  return date.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' });
}

export function parisDay(date: Date): string {
  return date.toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
}

/** Nom de fichier daté et sans caractère risqué : « base-AAAA-MM-JJ.ext ». */
export function datedFileName(base: string, extension: 'xlsx' | 'pdf', date = new Date()): string {
  const slug = base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'export'}-${parisDay(date)}.${extension}`;
}

const argb = (hex: string) => `FF${hex}`;
const solid = (hex: string): ExcelJS.Fill => ({
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: argb(hex) },
});

export interface ListColumn {
  header: string;
  width?: number;
  /** Format de nombre Excel de la colonne (montants, pourcentages, dates). */
  format?: string;
}

export const EXCEL_FORMATS = {
  euros: '#,##0.00 "€";[Red]-#,##0.00 "€"',
  percent: '0.0 %',
  date: 'dd/mm/yyyy',
} as const;

export interface SheetOptions {
  /**
   * Bandeau titre (deux lignes) au-dessus des données. Désactivé pour les classeurs relus par
   * l'import, dont l'en-tête doit rester en ligne 1.
   */
  band?: boolean;
  /** Feuille de référence (aide, légende) : non comptée dans les lignes de données. */
  reference?: boolean;
}

/** Classeur du portail : la mise en forme commune est appliquée à chaque feuille. */
export class ExportWorkbook {
  readonly workbook = new ExcelJS.Workbook();
  private readonly color: string;
  private readonly generatedAt: Date;
  private readonly listSheets: { sheet: ExcelJS.Worksheet; headerRow: number }[] = [];

  constructor(private readonly context: ExportContext) {
    this.color = SPACE_COLORS[context.space];
    this.generatedAt = context.generatedAt ?? new Date();
    this.workbook.creator = 'Portail magasin';
    this.workbook.created = this.generatedAt;
    this.workbook.title = context.title;
    this.workbook.subject = CONFIDENTIALITY_NOTICE;
  }

  get spaceColor(): string {
    return this.color;
  }

  /** Ajoute une feuille ; renvoie la feuille et la première ligne libre. */
  sheet(name: string, options: SheetOptions = {}): { sheet: ExcelJS.Worksheet; firstRow: number } {
    const band = options.band ?? true;
    const sheet = this.workbook.addWorksheet(name, {
      properties: { tabColor: { argb: argb(this.color) } },
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      headerFooter: {
        oddHeader: `&L${this.escape(this.context.title)}&RÉdité le &D`,
        oddFooter: `&L${this.escape(CONFIDENTIALITY_NOTICE)}&RPage &P / &N`,
      },
    });
    if (!band) return { sheet, firstRow: 1 };
    sheet.getCell(1, 1).value = this.context.title;
    sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).height = 24;
    sheet.getCell(2, 1).value = [
      SPACE_EXPORT_LABELS[this.context.space],
      this.context.scopeLabel ? `Périmètre : ${this.context.scopeLabel}` : null,
      `Édité le ${parisDateTime(this.generatedAt)}`,
    ]
      .filter(Boolean)
      .join(' · ');
    sheet.getRow(2).font = { italic: true, color: { argb: 'FFFFFFFF' } };
    for (const row of [1, 2])
      for (let column = 1; column <= 12; column += 1)
        sheet.getCell(row, column).fill = solid(this.color);
    return { sheet, firstRow: 4 };
  }

  /**
   * Feuille de liste : bandeau, puis ligne d'en-tête colorée, largeurs et formats de colonne,
   * filtres et volets figés. Les lignes s'ajoutent ensuite avec `addRow`.
   */
  listSheet(
    name: string,
    columns: readonly ListColumn[],
    options: SheetOptions = {},
  ): ExcelJS.Worksheet {
    const { sheet, firstRow } = this.sheet(name, options);
    columns.forEach((column, index) => {
      const target = sheet.getColumn(index + 1);
      target.width = column.width ?? 18;
      if (column.format) target.numFmt = column.format;
    });
    const header = sheet.getRow(firstRow);
    header.values = columns.map((column) => column.header);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.alignment = { vertical: 'middle', wrapText: true };
    header.height = 30;
    columns.forEach((_, index) => {
      const cell = header.getCell(index + 1);
      cell.fill = solid(this.color);
      cell.numFmt = 'General';
    });
    sheet.autoFilter = {
      from: { row: firstRow, column: 1 },
      to: { row: firstRow, column: Math.max(1, columns.length) },
    };
    sheet.views = [{ state: 'frozen', ySplit: firstRow }];
    if (!options.reference) this.listSheets.push({ sheet, headerRow: firstRow });
    return sheet;
  }

  /**
   * Feuille de synthèse : titre en ligne 1, sur un bandeau à la couleur de l'espace ; le contenu
   * (blocs, graphiques natifs) commence en ligne 2.
   */
  summarySheet(name: string, title: string, widths: readonly number[]): ExcelJS.Worksheet {
    const { sheet } = this.sheet(name, { band: false });
    widths.forEach((width, index) => {
      sheet.getColumn(index + 1).width = width;
    });
    sheet.getCell(1, 1).value = title;
    sheet.getRow(1).font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).height = 24;
    for (let column = 1; column <= Math.max(widths.length, 6); column += 1)
      sheet.getCell(1, column).fill = solid(this.color);
    return sheet;
  }

  /** Remplissage de cellule dans une couleur libre (hex sans « # »). */
  fill(hex: string): ExcelJS.Fill {
    return solid(hex);
  }

  /** Ligne de titre de bloc (synthèse) dans la couleur de l'espace. */
  blockTitle(sheet: ExcelJS.Worksheet, row: number, values: readonly (string | null)[]): void {
    const line = sheet.getRow(row);
    line.values = [...values];
    line.font = { bold: true, color: { argb: argb(this.color) } };
  }

  /** Feuille « Informations », puis écriture du fichier et des graphiques natifs. */
  async finalize(charts: readonly ChartSpec[] = []): Promise<Buffer> {
    const info = this.workbook.addWorksheet('Informations', {
      properties: { tabColor: { argb: argb(this.color) } },
    });
    info.columns = [{ width: 24 }, { width: 90 }];
    const lines: [string, string][] = [
      ['Document', this.context.title],
      ['Espace', SPACE_EXPORT_LABELS[this.context.space]],
      ['Périmètre', this.context.scopeLabel ?? 'Périmètre de vos droits'],
      ['Édité le', parisDateTime(this.generatedAt)],
      [
        'Lignes de données',
        String(
          this.listSheets.reduce(
            (sum, item) => sum + Math.max(0, item.sheet.rowCount - item.headerRow),
            0,
          ),
        ),
      ],
      ['Confidentialité', CONFIDENTIALITY_NOTICE],
    ];
    lines.forEach(([label, value], index) => {
      const row = info.getRow(index + 1);
      row.values = [label, value];
      row.getCell(1).font = { bold: true };
    });
    const buffer = Buffer.from(await this.workbook.xlsx.writeBuffer());
    return charts.length > 0 ? addNativeCharts(buffer, charts) : buffer;
  }

  /** Les codes « & » d'en-tête Excel sont échappés dans les textes libres. */
  private escape(text: string): string {
    return text.replace(/&/g, '&&');
  }
}

export function exportWorkbook(context: ExportContext): ExportWorkbook {
  return new ExportWorkbook(context);
}

export interface ExportTable {
  headers: string[];
  rows: (string | number | null)[][];
}

function plain(value: ExcelJS.CellValue): string | number | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('result' in value) return plain(value.result);
    if ('text' in value) return value.text;
    return null;
  }
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  return value;
}

/**
 * Relit la liste d'une feuille produite par le kit (l'en-tête est la ligne figée) : sert aux
 * tests comparant l'écran et le fichier.
 */
export async function readExportTable(buffer: Buffer, sheetName: string): Promise<ExportTable> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.getWorksheet(sheetName);
  if (!sheet) throw new Error(`Feuille absente : ${sheetName}`);
  const view = sheet.views[0];
  const headerRow = view?.state === 'frozen' && view.ySplit ? view.ySplit : 1;
  const width = sheet.getRow(headerRow).cellCount;
  const read = (row: number) =>
    Array.from({ length: width }, (_, index) => plain(sheet.getRow(row).getCell(index + 1).value));
  const rows: (string | number | null)[][] = [];
  for (let row = headerRow + 1; row <= sheet.rowCount; row += 1) {
    const values = read(row);
    if (values.some((value) => value !== null && value !== '')) rows.push(values);
  }
  return { headers: read(headerRow).map((value) => String(value ?? '')), rows };
}

/** Réponse HTTP d'un export : type, nom daté, jamais mis en cache. */
export function sendExport(
  reply: FastifyReply,
  file: { base: string; extension: 'xlsx' | 'pdf'; body: Buffer; inline?: boolean },
) {
  const name = datedFileName(file.base, file.extension);
  return reply
    .header('content-type', file.extension === 'pdf' ? 'application/pdf' : XLSX_CONTENT_TYPE)
    .header(
      'content-disposition',
      `${file.inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(name)}"`,
    )
    .header('cache-control', 'private, no-store')
    .send(file.body);
}
