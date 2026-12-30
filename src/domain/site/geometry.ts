import { signedArea, type Site, type SitePoint } from "./schema";

/** Géométrie plane : points, polygones et grille. Rien ici ne connaît les bâtiments. */
export type Quad = readonly SitePoint[];

const RAD = Math.PI / 180;
export const direction = (angle: number): SitePoint => ({ x: Math.cos(angle * RAD), y: Math.sin(angle * RAD) });
export const add = (a: SitePoint, b: SitePoint, times = 1): SitePoint => ({ x: a.x + b.x * times, y: a.y + b.y * times });
export const dot = (a: SitePoint, b: SitePoint) => a.x * b.x + a.y * b.y;
export const distance = (a: SitePoint, b: SitePoint) => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a: SitePoint, b: SitePoint): SitePoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const polygonArea = (outline: readonly SitePoint[]) => Math.abs(signedArea(outline));

/** Un rectangle orienté : centre, longueur le long de `angle`, profondeur en travers. */
export function quadAt(center: SitePoint, angle: number, length: number, depth: number): SitePoint[] {
  const [u, v] = [direction(angle), direction(angle + 90)];
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => add(add(center, u, (a * length) / 2), v, (b * depth) / 2));
}

export function insidePolygon(outline: readonly SitePoint[], { x, y }: SitePoint): boolean {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [a, b] = [outline[i], outline[j]];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distanceToSegment(p: SitePoint, a: SitePoint, b: SitePoint): number {
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length));
  const [dx, dy] = [p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)];
  // `Math.hypot` est nettement plus lent, et cette fonction est appelée des millions de fois.
  return Math.sqrt(dx * dx + dy * dy);
}

const sides = (quad: Quad) => quad.map((p, i) => [p, quad[(i + 1) % quad.length]] as const);
const touches = (a: SitePoint, b: SitePoint, c: SitePoint, d: SitePoint) => {
  const cross = (o: SitePoint, p: SitePoint, q: SitePoint) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  return cross(c, d, a) * cross(c, d, b) < 0 && cross(a, b, c) * cross(a, b, d) < 0;
};

/** Distance entre une forme et un segment ; zéro s'ils se coupent. */
export function distanceToEdge(quad: Quad, a: SitePoint, b: SitePoint): number {
  if (insidePolygon(quad, a) || insidePolygon(quad, b) || sides(quad).some(([p, q]) => touches(p, q, a, b))) return 0;
  return Math.min(...quad.map((p) => distanceToSegment(p, a, b)), ...sides(quad).flatMap(([p, q]) => [distanceToSegment(a, p, q), distanceToSegment(b, p, q)]));
}
/** Distance entre deux formes ; zéro si elles se chevauchent. */
export function distanceBetween(a: Quad, b: Quad): number {
  if (a.some((p) => insidePolygon(b, p)) || b.some((p) => insidePolygon(a, p))) return 0;
  return Math.min(...sides(a).map(([p, q]) => distanceToEdge(b, p, q)));
}
/** De combien une forme sort du terrain, en mètres ; zéro si elle y est tout entière. */
export function overhang(outline: readonly SitePoint[], quad: Quad): number {
  const edges = sides(outline);
  const outside = quad.filter((p) => !insidePolygon(outline, p)).map((p) => Math.min(...edges.map(([a, b]) => distanceToSegment(p, a, b))));
  if (outside.length > 0) return Math.max(...outside);
  // Un angle rentrant du terrain peut mordre dans la forme sans qu'aucun de ses coins n'en sorte.
  const bites = outline.filter((p) => insidePolygon(quad, p)).map((p) => Math.min(...sides(quad).map(([a, b]) => distanceToSegment(p, a, b))));
  return Math.max(0, ...bites);
}

// ─────────────────────────── Côtés du terrain ───────────────────────────

export interface SiteEdge {
  index: number;
  a: SitePoint;
  b: SitePoint;
  length: number;
  street: boolean;
  /** Direction de la façade d'un bâtiment qui longe ce côté et le regarde. */
  angle: number;
  /** Vers l'intérieur du terrain, de longueur 1. */
  inward: SitePoint;
}

export function siteEdges({ outline, streets }: Pick<Site, "outline" | "streets">): SiteEdge[] {
  const clockwise = signedArea(outline) > 0;
  return outline.map((a, index) => {
    const b = outline[(index + 1) % outline.length];
    const length = distance(a, b);
    const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    // À l'écran, dans le sens des aiguilles d'une montre, l'intérieur est à droite de la marche.
    const inward = clockwise ? { x: -along.y, y: along.x } : { x: along.y, y: -along.x };
    // La façade avant d'un bâtiment d'angle 0 regarde vers le bas (+y) : elle doit tourner le dos à l'intérieur.
    // `+ 0` : un « moins zéro » ne survit pas à l'enregistrement et ferait croire à un changement.
    const angle = Math.round((Math.atan2(inward.x, -inward.y) / RAD) * 100) / 100 + 0;
    return { index, a, b, length, street: streets.includes(index), angle, inward };
  });
}
/** La rue principale : la plus longue, ou à défaut le côté le plus bas du plan. */
export function mainStreet(edges: readonly SiteEdge[]): SiteEdge {
  const streets = edges.filter((e) => e.street);
  if (streets.length > 0) return streets.reduce((best, e) => (e.length > best.length + 0.01 ? e : best));
  return edges.reduce((best, e) => (mid(e.a, e.b).y > mid(best.a, best.b).y + 0.01 ? e : best));
}
export const pointOnEdge = ({ a, b }: SiteEdge, at: number): SitePoint => ({ x: a.x + (b.x - a.x) * at, y: a.y + (b.y - a.y) * at });

// ─────────────────────────── Grille ───────────────────────────

/** Le terrain découpé en petits carrés, pour chercher un chemin et mesurer ce qui reste libre. */
export interface Grid {
  x0: number;
  y0: number;
  cell: number;
  cols: number;
  rows: number;
}
const MAX_CELLS = 20_000;

export function gridOver(outline: readonly SitePoint[]): Grid {
  const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [width, depth] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  const cell = Math.max(0.5, Math.sqrt((width * depth) / MAX_CELLS));
  return { x0, y0, cell, cols: Math.ceil(width / cell), rows: Math.ceil(depth / cell) };
}
export const cellCenter = ({ x0, y0, cell, cols }: Grid, index: number): SitePoint => ({
  x: x0 + ((index % cols) + 0.5) * cell,
  y: y0 + (Math.floor(index / cols) + 0.5) * cell,
});
export function cellAt({ x0, y0, cell, cols, rows }: Grid, { x, y }: SitePoint): number {
  const [c, r] = [Math.floor((x - x0) / cell), Math.floor((y - y0) / cell)];
  return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
}
/** Marque les carrés dont le centre est dans la forme, élargie de `margin`. */
export function paint(grid: Grid, mask: Uint8Array, quad: Quad, value = 1, margin = 0) {
  const { x0, y0, cell, cols, rows } = grid;
  const [xs, ys] = [quad.map((p) => p.x), quad.map((p) => p.y)];
  const range = (min: number, max: number, from: number, count: number) => [
    Math.max(0, Math.floor((min - margin - from) / cell)),
    Math.min(count - 1, Math.floor((max + margin - from) / cell)),
  ];
  const [c0, c1] = range(Math.min(...xs), Math.max(...xs), x0, cols);
  const [r0, r1] = range(Math.min(...ys), Math.max(...ys), y0, rows);
  const edges = sides(quad);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const index = r * cols + c;
      const p = cellCenter(grid, index);
      if (insidePolygon(quad, p) || (margin > 0 && edges.some(([a, b]) => distanceToSegment(p, a, b) < margin))) mask[index] = value;
    }
  }
}
/** Distance de chaque carré à la limite la plus proche ; négative hors du terrain. Gardée en mémoire : elle ne dépend que du contour. */
const fields = new WeakMap<readonly SitePoint[], { cell: number; field: Float32Array }>();
export function boundaryField(grid: Grid, outline: readonly SitePoint[]): Float32Array {
  const known = fields.get(outline);
  if (known?.cell === grid.cell) return known.field;
  const edges = sides(outline);
  const field = new Float32Array(grid.cols * grid.rows);
  for (let i = 0; i < field.length; i++) {
    const p = cellCenter(grid, i);
    let nearest = Infinity;
    for (const [a, b] of edges) nearest = Math.min(nearest, distanceToSegment(p, a, b));
    field[i] = insidePolygon(outline, p) ? nearest : -nearest - 1e-6;
  }
  fields.set(outline, { cell: grid.cell, field });
  return field;
}
/** Les carrés du terrain situés à au moins `margin` de ses limites. */
export function interiorMask(grid: Grid, outline: readonly SitePoint[], margin: number): Uint8Array {
  const field = boundaryField(grid, outline);
  const mask = new Uint8Array(field.length);
  for (let i = 0; i < mask.length; i++) if (field[i] >= margin) mask[i] = 1;
  return mask;
}

/** Distance de marche depuis un point, à travers les carrés libres. `Infinity` : inaccessible. */
export function flood({ cell, cols, rows }: Grid, free: Uint8Array, start: number): Float64Array {
  const cost = new Float64Array(free.length).fill(Infinity);
  if (start < 0 || !free[start]) return cost;
  // File à godets : les distances croissent par petits pas, une file triée serait plus lente.
  const buckets: number[][] = [[start]];
  cost[start] = 0;
  for (let b = 0; b < buckets.length; b++) {
    for (const index of buckets[b] ?? []) {
      if (Math.floor(cost[index] / cell) < b) continue;
      const [c, r] = [index % cols, Math.floor(index / cols)];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const [nc, nr] = [c + dc, r + dr];
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const next = nr * cols + nc;
          if (!free[next]) continue;
          const total = cost[index] + (dc !== 0 && dr !== 0 ? Math.SQRT2 : 1) * cell;
          if (total >= cost[next] - 1e-9) continue;
          cost[next] = total;
          (buckets[Math.floor(total / cell)] ??= []).push(next);
        }
      }
    }
  }
  return cost;
}
/** Remonte d'un point jusqu'au départ, puis retire les détours inutiles. */
export function pathFrom(grid: Grid, free: Uint8Array, cost: Float64Array, from: number): SitePoint[] {
  if (from < 0 || !Number.isFinite(cost[from])) return [];
  const { cols, rows, cell } = grid;
  const cells = [from];
  for (let index = from; cost[index] > 0; ) {
    const [c, r] = [index % cols, Math.floor(index / cols)];
    let best = index;
    for (let dr = -1; dr <= 1; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const [nc, nr] = [c + dc, r + dr];
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        if (cost[nr * cols + nc] < cost[best]) best = nr * cols + nc;
      }
    if (best === index) return [];
    cells.push((index = best));
  }
  const sees = (a: number, b: number) => {
    const [p, q] = [cellCenter(grid, a), cellCenter(grid, b)];
    const steps = Math.ceil((distance(p, q) / cell) * 2);
    for (let i = 1; i < steps; i++) if (!free[cellAt(grid, { x: p.x + ((q.x - p.x) * i) / steps, y: p.y + ((q.y - p.y) * i) / steps })]) return false;
    return true;
  };
  const path = [cells[0]];
  for (let i = 0; i < cells.length - 1; ) {
    let next = i + 1;
    for (let j = cells.length - 1; j > next; j -= Math.max(1, Math.floor((j - next) / 12))) if (sees(cells[i], cells[j])) next = j;
    path.push(cells[(i = next)]);
  }
  return path.map((index) => cellCenter(grid, index));
}
