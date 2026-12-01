import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  CONFIDENTIALITY_NOTICE,
  datedFileName,
  exportWorkbook,
  readExportTable,
  SPACE_COLORS,
} from './export-kit.js';
import { render } from './pdf.js';

const SRC = fileURLToPath(new URL('..', import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'generated' ? [] : sourceFiles(path);
    return name.endsWith('.ts') && !name.endsWith('.test.ts') ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({
  path: relative(SRC, path).replaceAll('\\', '/'),
  text: readFileSync(path, 'utf8'),
}));

const using = (pattern: RegExp) =>
  files.filter((file) => pattern.test(file.text)).map((file) => file.path);

describe('kit d’export', () => {
  it('nom de fichier daté et sans caractère risqué', () => {
    const date = new Date('2026-03-04T23:30:00Z'); // 5 mars, 0 h 30 à Paris
    expect(datedFileName('Écarts de caisse / Nord', 'xlsx', date)).toBe(
      'ecarts-de-caisse-nord-2026-03-05.xlsx',
    );
    expect(datedFileName('"; rm -rf', 'pdf', date)).toBe('rm-rf-2026-03-05.pdf');
  });

  it('classeur : bandeau, couleur d’espace, confidentialité, feuille « Informations »', async () => {
    const book = exportWorkbook({
      title: 'Liste fictive',
      space: 'LEGAL',
      scopeLabel: 'enseigne fictive',
    });
    const sheet = book.listSheet('Liste', [{ header: 'Numéro' }, { header: 'Montant' }]);
    sheet.addRow(['A-1', 12]);
    sheet.addRow(['A-2', 13]);
    const buffer = await book.finalize();

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const list = workbook.getWorksheet('Liste');
    expect(list?.properties.tabColor).toEqual({ argb: `FF${SPACE_COLORS.LEGAL}` });
    expect(list?.getCell(1, 1).value).toBe('Liste fictive');
    expect(list?.getCell(2, 1).text).toContain('enseigne fictive');
    expect(list?.headerFooter.oddFooter).toContain(CONFIDENTIALITY_NOTICE);
    const info = workbook.getWorksheet('Informations');
    expect(JSON.stringify(info?.getSheetValues())).toContain(CONFIDENTIALITY_NOTICE);
    expect(JSON.stringify(info?.getSheetValues())).toContain('"Lignes de données","2"');

    const table = await readExportTable(buffer, 'Liste');
    expect(table).toEqual({
      headers: ['Numéro', 'Montant'],
      rows: [
        ['A-1', 12],
        ['A-2', 13],
      ],
    });
  });

  it('classeur relu par l’import : en-tête en ligne 1, sans bandeau', async () => {
    const book = exportWorkbook({ title: 'Référentiel', space: 'GENERAL' });
    book.listSheet('Magasins', [{ header: 'Gescode' }], { band: false }).addRow(['123']);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await book.finalize()) as unknown as ArrayBuffer);
    expect(workbook.worksheets[0]?.name).toBe('Magasins');
    expect(workbook.worksheets[0]?.getCell(1, 1).value).toBe('Gescode');
  });

  it('PDF : le pied de page n’ajoute aucune page', async () => {
    const pages = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    const short = await render((doc) => doc.text('Contenu fictif.'), 'Fictif');
    expect(pages(short)).toBe(1);
    const long = await render((doc) => {
      for (let index = 0; index < 120; index += 1) doc.text(`Ligne fictive ${String(index)}`);
    }, 'Fictif');
    const bare = await render(
      (doc) => {
        for (let index = 0; index < 120; index += 1) doc.text(`Ligne fictive ${String(index)}`);
      },
      'Fictif',
      { confidential: false },
    );
    expect(pages(long)).toBe(pages(bare));
    expect(long.length).toBeGreaterThan(bare.length);
  });

  it('tous les fichiers Excel et PDF passent par le kit', () => {
    // Seul le kit écrit un classeur, ajoute des graphiques natifs ou crée un PDF.
    expect(using(/\.xlsx\.writeBuffer\(/)).toEqual(['documents/export-kit.ts']);
    expect(using(/\baddNativeCharts\(/).sort()).toEqual([
      'documents/export-kit.ts',
      'documents/xlsx-charts.ts',
    ]);
    expect(using(/new PDFDocument\(/)).toEqual(['documents/pdf.ts']);
    // Aucun nom de fichier .xlsx / .pdf écrit à la main dans une réponse.
    expect(using(/filename="[^"$]*\.(xlsx|pdf)"/)).toEqual([]);
    // Toute route « /exports/… » répond par sendExport.
    for (const file of files.filter((item) => /'\/exports\/[a-z]/.test(item.text)))
      expect(file.text, file.path).toContain('sendExport(');
  });
});
