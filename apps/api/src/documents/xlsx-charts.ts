import JSZip from 'jszip';

/**
 * Graphiques Excel **natifs** (prompt 04, tâche 12). La bibliothèque de classeurs utilisée ne sait
 * pas en écrire : on ajoute au fichier produit les parties OOXML d'un graphique (dessin, graphique,
 * relations, types de contenu). Le graphique lit les cellules du classeur : il reste modifiable
 * dans Excel et suit les données.
 */
export interface ChartSeries {
  name: string;
  /** Plage des valeurs, ex. « $B$2:$B$10 » (sur la feuille du graphique). */
  values: string;
  color?: string;
}

export interface ChartSpec {
  sheet: string;
  title: string;
  kind: 'bar' | 'column' | 'line';
  /** Plage des catégories, ex. « $A$2:$A$10 ». */
  categories: string;
  series: readonly ChartSeries[];
  /** Ancrage en cellules (colonnes et lignes numérotées à partir de 0). */
  anchor: { col: number; row: number; width?: number; height?: number };
}

const NS = {
  rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  pkg: 'http://schemas.openxmlformats.org/package/2006/relationships',
  chart: 'http://schemas.openxmlformats.org/drawingml/2006/chart',
  main: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  sd: 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
};
const PALETTE = ['1D4F7A', 'D97706', '15803D', 'B91C1C', '6D28D9'];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function ref(sheet: string, range: string): string {
  return escapeXml(`'${sheet.replace(/'/g, "''")}'!${range}`);
}

function seriesXml(spec: ChartSpec, serie: ChartSeries, index: number): string {
  const color = serie.color ?? PALETTE[index % PALETTE.length] ?? PALETTE[0];
  const fill =
    spec.kind === 'line'
      ? `<c:spPr><a:ln w="28575"><a:solidFill><a:srgbClr val="${String(color)}"/></a:solidFill></a:ln></c:spPr><c:marker><c:symbol val="circle"/><c:size val="5"/></c:marker>`
      : `<c:spPr><a:solidFill><a:srgbClr val="${String(color)}"/></a:solidFill></c:spPr><c:invertIfNegative val="0"/>`;
  return [
    `<c:ser><c:idx val="${String(index)}"/><c:order val="${String(index)}"/>`,
    `<c:tx><c:v>${escapeXml(serie.name)}</c:v></c:tx>`,
    fill,
    `<c:cat><c:strRef><c:f>${ref(spec.sheet, spec.categories)}</c:f></c:strRef></c:cat>`,
    `<c:val><c:numRef><c:f>${ref(spec.sheet, serie.values)}</c:f></c:numRef></c:val>`,
    spec.kind === 'line' ? '<c:smooth val="0"/>' : '',
    '</c:ser>',
  ].join('');
}

export function chartXml(spec: ChartSpec): string {
  const series = spec.series.map((serie, index) => seriesXml(spec, serie, index)).join('');
  const axes = '<c:axId val="500000001"/><c:axId val="500000002"/>';
  const plot =
    spec.kind === 'line'
      ? `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/>${axes}</c:lineChart>`
      : `<c:barChart><c:barDir val="${spec.kind === 'bar' ? 'bar' : 'col'}"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series}<c:gapWidth val="80"/>${axes}</c:barChart>`;
  const categoryPosition = spec.kind === 'bar' ? 'l' : 'b';
  const valuePosition = spec.kind === 'bar' ? 'b' : 'l';
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    `<c:chartSpace xmlns:c="${NS.chart}" xmlns:a="${NS.main}" xmlns:r="${NS.rel}">`,
    '<c:roundedCorners val="0"/><c:chart>',
    `<c:title><c:tx><c:rich><a:bodyPr/><a:p><a:pPr><a:defRPr sz="1200" b="1"/></a:pPr><a:r><a:rPr lang="fr-FR" sz="1200" b="1"/><a:t>${escapeXml(spec.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`,
    '<c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>',
    plot,
    `<c:catAx><c:axId val="500000001"/><c:scaling><c:orientation val="${spec.kind === 'bar' ? 'maxMin' : 'minMax'}"/></c:scaling><c:delete val="0"/><c:axPos val="${categoryPosition}"/><c:numFmt formatCode="General" sourceLinked="0"/><c:tickLblPos val="low"/><c:crossAx val="500000002"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:noMultiLvlLbl val="0"/></c:catAx>`,
    `<c:valAx><c:axId val="500000002"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${valuePosition}"/><c:majorGridlines/><c:numFmt formatCode="General" sourceLinked="1"/><c:tickLblPos val="nextTo"/><c:crossAx val="500000001"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`,
    '</c:plotArea>',
    spec.series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend>' : '',
    '<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>',
  ].join('');
}

function anchorXml(spec: ChartSpec, relId: string, id: number): string {
  const { col, row, width = 8, height = 16 } = spec.anchor;
  const point = (c: number, r: number) =>
    `<xdr:col>${String(c)}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${String(r)}</xdr:row><xdr:rowOff>0</xdr:rowOff>`;
  return [
    '<xdr:twoCellAnchor editAs="oneCell">',
    `<xdr:from>${point(col, row)}</xdr:from><xdr:to>${point(col + width, row + height)}</xdr:to>`,
    `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${String(id + 1)}" name="${escapeXml(spec.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr>`,
    '<xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>',
    `<a:graphic><a:graphicData uri="${NS.chart}"><c:chart xmlns:c="${NS.chart}" xmlns:r="${NS.rel}" r:id="${relId}"/></a:graphicData></a:graphic>`,
    '</xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>',
  ].join('');
}

async function text(zip: JSZip, path: string): Promise<string | null> {
  const file = zip.file(path);
  return file ? file.async('string') : null;
}

function nextRelId(rels: string): string {
  const ids = [...rels.matchAll(/Id="rId(\d+)"/g)].map((match) => Number(match[1]));
  return `rId${String(Math.max(0, ...ids) + 1)}`;
}

/** Sections de CT_Worksheet qui suivent l'élément <drawing> (ordre imposé par le schéma). */
const AFTER_DRAWING = [
  '<legacyDrawing',
  '<legacyDrawingHF',
  '<picture',
  '<oleObjects',
  '<controls',
  '<webPublishItems',
  '<tableParts',
  '<extLst',
  '</worksheet>',
];

/** Ajoute les graphiques au classeur (feuilles désignées par leur nom). */
export async function addNativeCharts(
  workbook: Buffer,
  charts: readonly ChartSpec[],
): Promise<Buffer> {
  if (charts.length === 0) return workbook;
  const zip = await JSZip.loadAsync(workbook);
  const book = (await text(zip, 'xl/workbook.xml')) ?? '';
  const bookRels = (await text(zip, 'xl/_rels/workbook.xml.rels')) ?? '';
  let types = (await text(zip, '[Content_Types].xml')) ?? '';
  let chartNumber = Object.keys(zip.files).filter((name) =>
    /^xl\/charts\/chart\d+\.xml$/.test(name),
  ).length;
  let drawingNumber = Object.keys(zip.files).filter((name) =>
    /^xl\/drawings\/drawing\d+\.xml$/.test(name),
  ).length;

  const bySheet = new Map<string, ChartSpec[]>();
  for (const chart of charts)
    bySheet.set(chart.sheet, [...(bySheet.get(chart.sheet) ?? []), chart]);

  for (const [sheetName, specs] of bySheet) {
    const sheetTag = [...book.matchAll(/<sheet\b[^>]*\/>/g)]
      .map((match) => match[0])
      .find((tag) => tag.includes(`name="${escapeXml(sheetName)}"`));
    const relId = /r:id="([^"]+)"/.exec(sheetTag ?? '')?.[1];
    const target = [...bookRels.matchAll(/<Relationship\b[^>]*\/>/g)]
      .map((match) => match[0])
      .find((tag) => tag.includes(`Id="${String(relId)}"`));
    const targetPath = /Target="([^"]+)"/.exec(target ?? '')?.[1];
    if (!targetPath) throw new Error(`Feuille introuvable pour le graphique : ${sheetName}`);
    const sheetPath = `xl/${targetPath.replace(/^\/?xl\//, '')}`;
    const sheetFile = sheetPath.split('/').pop() ?? '';
    const sheetRelsPath = `xl/worksheets/_rels/${sheetFile}.rels`;

    drawingNumber += 1;
    const drawingPath = `xl/drawings/drawing${String(drawingNumber)}.xml`;
    const anchors: string[] = [];
    const drawingRels: string[] = [];
    specs.forEach((spec, index) => {
      chartNumber += 1;
      const chartRel = `rId${String(index + 1)}`;
      zip.file(`xl/charts/chart${String(chartNumber)}.xml`, chartXml(spec));
      drawingRels.push(
        `<Relationship Id="${chartRel}" Type="${NS.rel}/chart" Target="../charts/chart${String(chartNumber)}.xml"/>`,
      );
      anchors.push(anchorXml(spec, chartRel, index + 1));
      types = types.replace(
        '</Types>',
        `<Override PartName="/xl/charts/chart${String(chartNumber)}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`,
      );
    });
    zip.file(
      drawingPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="${NS.sd}" xmlns:a="${NS.main}">${anchors.join('')}</xdr:wsDr>`,
    );
    zip.file(
      `xl/drawings/_rels/drawing${String(drawingNumber)}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS.pkg}">${drawingRels.join('')}</Relationships>`,
    );
    types = types.replace(
      '</Types>',
      `<Override PartName="/${drawingPath}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`,
    );

    let sheetRels =
      (await text(zip, sheetRelsPath)) ??
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS.pkg}"></Relationships>`;
    const drawingRel = nextRelId(sheetRels);
    sheetRels = sheetRels.replace(
      '</Relationships>',
      `<Relationship Id="${drawingRel}" Type="${NS.rel}/drawing" Target="../drawings/drawing${String(drawingNumber)}.xml"/></Relationships>`,
    );
    zip.file(sheetRelsPath, sheetRels);

    let sheetXml = (await text(zip, sheetPath)) ?? '';
    if (!sheetXml.includes('xmlns:r=')) {
      sheetXml = sheetXml.replace('<worksheet ', `<worksheet xmlns:r="${NS.rel}" `);
    }
    const position = Math.min(
      ...AFTER_DRAWING.map((tag) => sheetXml.indexOf(tag)).filter((index) => index >= 0),
    );
    sheetXml = `${sheetXml.slice(0, position)}<drawing r:id="${drawingRel}"/>${sheetXml.slice(position)}`;
    zip.file(sheetPath, sheetXml);
  }
  zip.file('[Content_Types].xml', types);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
