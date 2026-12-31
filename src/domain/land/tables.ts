/*
 * Beaucoup de règlements donnent leurs règles dans un tableau : une colonne par zone. Lu ligne après
 * ligne, il mélange les zones. On le reconstitue ici à partir de la place des mots sur la page.
 */
export interface Word {
  text: string;
  /** Coin haut gauche et taille, l'axe vertical vers le bas. */
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface ZoneTable {
  rows: { label: string; cells: { zones: string[]; text: string }[] }[];
}
/** Une ligne de cette forme, dans le texte d'une page, dit où se trouvait le tableau. */
export const tableMark = (index: number) => `[[tableau ${index}]]`;
export const tableAt = (line: string): number | null => {
  const match = /^\[\[tableau (\d+)\]\]$/.exec(line.trim());
  return match ? Number(match[1]) : null;
};

const ZONE = "\\d?(?:U|AU|N|A)[A-Z]{0,3}\\d{0,2}(?:\\.\\d)?[a-z]{0,3}\\d{0,2}";
const HEADER = new RegExp(`^(?:zones?\\s+|secteurs?\\s+)?(${ZONE}(?:\\s*(?:,|et|/|-|–|;|\\+|\\s)\\s*${ZONE})*)\\s*:?$`);
/** Les zones nommées par une case d'en-tête, ou `null` si ce n'en est pas une. */
function headerZones(text: string): string[] | null {
  const match = HEADER.exec(text.trim());
  if (!match) return null;
  const zones = match[1].split(/\s*(?:,|\bet\b|\/|–|;|\+|\s|-)\s*/).filter(Boolean);
  // « A » et « N » seuls sont aussi des mots : il faut au moins une vraie zone à côté (voir plus bas).
  return zones.length > 0 && zones.length <= 8 ? zones : null;
}

interface Chunk extends Word {
  /** Les mots dont il est fait. */
  from: number[];
}
const middle = ({ y, height }: Word) => y + height / 2;
const right = ({ x, width }: Word) => x + width;

/** Rassemble les morceaux qui se suivent sur une ligne : un PDF coupe souvent un mot en deux. */
function chunksOf(words: readonly Word[]): Chunk[] {
  const chunks: Chunk[] = [];
  const order = words.map((word, i) => ({ word, i })).filter(({ word }) => word.text.trim() !== "").sort((a, b) => middle(a.word) - middle(b.word) || a.word.x - b.word.x);
  const lines: { word: Word; i: number }[][] = [];
  for (const item of order) {
    const line = lines.at(-1);
    if (line && Math.abs(middle(line[0].word) - middle(item.word)) < 0.45 * Math.min(line[0].word.height, item.word.height)) line.push(item);
    else lines.push([item]);
  }
  for (const line of lines) {
    line.sort((a, b) => a.word.x - b.word.x);
    for (const { word, i } of line) {
      const last = chunks.at(-1);
      const gap = last && Math.abs(middle(last) - middle(word)) < 0.6 * word.height ? word.x - right(last) : Infinity;
      if (last && gap < 0.75 * word.height && gap > -2 * word.height) {
        last.text += `${gap > 0.16 * word.height && !/\s$/.test(last.text) ? " " : ""}${word.text}`;
        last.width = Math.max(right(last), right(word)) - last.x;
        last.from.push(i);
      } else chunks.push({ ...word, from: [i] });
    }
  }
  return chunks;
}

interface Column {
  zones: string[];
  center: number;
  left: number;
  right: number;
}

/** Les tableaux d'une page dont les colonnes sont des zones, et les mots qu'ils ont utilisés. */
export function zoneTables(words: readonly Word[]): { tables: ZoneTable[]; used: Set<number>[] } {
  const chunks = chunksOf(words);
  const tables: ZoneTable[] = [];
  const used: Set<number>[] = [];
  let from = 0;
  while (from < chunks.length) {
    const start = chunks.findIndex((c, i) => i >= from && headerZones(c.text) !== null);
    if (start < 0) break;
    const line = chunks.filter((c) => Math.abs(middle(c) - middle(chunks[start])) < 0.6 * chunks[start].height);
    const heads = line.flatMap((c) => {
      const zones = headerZones(c.text);
      return zones ? [{ zones, chunk: c }] : [];
    });
    const names = heads.flatMap((h) => h.zones);
    const others = line.filter((c) => !heads.some((h) => h.chunk === c));
    const isHeader = heads.length >= 2 && new Set(names).size === names.length && names.some((n) => n.length > 1) && others.length <= 1 && others.every((c) => c.x < heads[0].chunk.x);
    if (!isHeader) {
      from = start + 1;
      continue;
    }
    const centers = heads.map(({ chunk }) => chunk.x + chunk.width / 2);
    const columns = heads.map(({ zones }, i): Column => {
      const [before, after] = [i > 0 ? (centers[i] - centers[i - 1]) / 2 : (centers[1] - centers[0]) / 2, i < centers.length - 1 ? (centers[i + 1] - centers[i]) / 2 : (centers[i] - centers[i - 1]) / 2];
      return { zones, center: centers[i], left: centers[i] - before, right: centers[i] + after };
    });
    const { rows, body } = rowsUnder(chunks, line, columns);
    from = Math.max(start + 1, ...line.map((c) => chunks.indexOf(c) + 1), ...body.map((c) => chunks.indexOf(c) + 1));
    if (rows.length === 0) continue;
    tables.push({ rows });
    used.push(new Set([...line, ...body].flatMap((c) => c.from)));
  }
  return { tables, used };
}

function rowsUnder(chunks: readonly Chunk[], header: readonly Chunk[], columns: readonly Column[]): { rows: ZoneTable["rows"]; body: Chunk[] } {
  const edge = columns[0].left;
  const top = Math.max(...header.map((c) => c.y + c.height));
  const size = header[0].height;
  const body: Chunk[] = [];
  let bottom = top;
  for (const chunk of chunks) {
    if (header.includes(chunk) || middle(chunk) <= top) continue;
    // Un paragraphe traverse les colonnes, un autre tableau commence, ou il y a un grand vide : c'est fini.
    const crosses = chunk.x < edge && right(chunk) > columns[0].center + 0.2 * (columns[0].right - columns[0].left);
    if (crosses || chunk.y - bottom > 3.2 * size) break;
    if (chunk.x > columns.at(-1)!.right + size) continue;
    if (body.length > 0 && headerZones(chunk.text) && chunks.filter((c) => Math.abs(middle(c) - middle(chunk)) < 0.6 * chunk.height && headerZones(c.text)).length >= 2) break;
    body.push(chunk);
    bottom = Math.max(bottom, chunk.y + chunk.height);
  }
  const labels = body.filter((c) => c.x + c.width / 2 < edge);
  const cells = body.filter((c) => !labels.includes(c));
  if (cells.length === 0) return { rows: [], body };
  /** Une ligne du tableau commence avec un nom qui prend une majuscule. */
  const rows: { lines: Chunk[]; cells: Map<Column, Chunk[]> }[] = [];
  for (const label of labels) {
    const last = rows.at(-1);
    const isNew = !last || /^[^\p{L}]*\p{Lu}/u.test(label.text) || label.y - (last.lines.at(-1)!.y + last.lines.at(-1)!.height) > 1.2 * size;
    if (isNew) rows.push({ lines: [label], cells: new Map() });
    else last.lines.push(label);
  }
  if (rows.length === 0) rows.push({ lines: [], cells: new Map() });
  const isAligned = (row: (typeof rows)[number], c: Chunk) => row.lines.some((l) => Math.abs(middle(l) - middle(c)) < 0.4 * c.height);
  const nearest = (c: Chunk) =>
    rows.reduce((best, row) => {
      const away = (r: typeof row) => (r.lines.length === 0 ? 0 : Math.min(...r.lines.map((l) => Math.abs(middle(l) - middle(c)))));
      return away(row) < away(best) ? row : best;
    });
  for (const column of columns) {
    const width = column.right - column.left;
    const own = cells
      .filter((c) => {
        const center = c.x + c.width / 2;
        // Une case fusionnée est centrée entre deux colonnes, ou les traverse.
        const isBetween = Math.abs(center - column.left) < 0.14 * width || Math.abs(center - column.right) < 0.14 * width;
        return (center >= column.left && center <= column.right) || (isBetween && c.width < 1.6 * width) || (c.width > 1.25 * width && c.x < column.center && right(c) > column.center);
      })
      .sort((a, b) => middle(a) - middle(b) || a.x - b.x);
    const place = own.map((c) => rows.find((row) => isAligned(row, c)) ?? null);
    own.forEach((c, i) => {
      // Entre deux lignes : avec le texte le plus proche de la même colonne.
      const [before, after] = [own[i - 1], own[i + 1]];
      const [up, down] = [before && place[i - 1] ? middle(c) - middle(before) : Infinity, after && place[i + 1] ? middle(after) - middle(c) : Infinity];
      place[i] ??= up === Infinity && down === Infinity ? nearest(c) : down < 0.8 * up ? place[i + 1] : place[i - 1];
      const row = place[i]!;
      row.cells.set(column, [...(row.cells.get(column) ?? []), c]);
    });
  }
  return {
    body,
    rows: rows.flatMap((row) => {
      const list = [...row.cells].map(([column, texts]) => ({ zones: column.zones, text: texts.map((c) => c.text.trim()).join(" ") }));
      return list.length > 0 ? [{ label: row.lines.map((l) => l.text.trim()).join(" "), cells: list }] : [];
    }),
  };
}
