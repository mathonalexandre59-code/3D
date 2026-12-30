import { FURNITURE } from "./catalogue";
import type { Door, Fixture, Interior, Item, Rotation, Wall } from "./schema";

/** Rectangle aligné sur les murs. */
export interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Point {
  x: number;
  y: number;
}

/** Épaisseur des cloisons, en mètres. */
export const WALL_THICKNESS = 0.07;
/** Épaisseur dessinée d'un mur porteur. Hypothèse de dessin : l'épaisseur réelle se relève sur place. */
export const BEARING_THICKNESS = 0.18;
export const isBearing = (wall: Pick<Wall, "role">) => wall.role === "bearing";
export const thicknessOf = (wall: Pick<Wall, "role">) => (isBearing(wall) ? BEARING_THICKNESS : WALL_THICKNESS);
/** Deux points plus proches que cela sont considérés comme confondus. */
export const TOUCH = 0.015;
/** Tout est enregistré au centimètre. */
export const cm = (value: number) => Math.round(value * 100) / 100;
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

export const overlaps = (a: Area, b: Area, margin = 0) =>
  a.x0 < b.x1 - margin && a.x1 > b.x0 + margin && a.y0 < b.y1 - margin && a.y1 > b.y0 + margin;
export const contains = (a: Area, { x, y }: Point) => x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1;
export const grow = (a: Area, by: number): Area => ({ x0: a.x0 - by, y0: a.y0 - by, x1: a.x1 + by, y1: a.y1 + by });
export const around = ({ x, y }: Point, width: number, depth: number): Area => ({
  x0: x - width / 2,
  y0: y - depth / 2,
  x1: x + width / 2,
  y1: y + depth / 2,
});

// ─────────────────────────── Cloisons ───────────────────────────

/** Une cloison décrite le long de son axe : `line` est fixe, elle va de `from` à `to`. */
export interface Span {
  vertical: boolean;
  line: number;
  from: number;
  to: number;
}
export function spanOf({ x1, y1, x2, y2 }: Omit<Wall, "id">): Span {
  return x1 === x2
    ? { vertical: true, line: x1, from: Math.min(y1, y2), to: Math.max(y1, y2) }
    : { vertical: false, line: y1, from: Math.min(x1, x2), to: Math.max(x1, x2) };
}
export function wallOf(id: string, { vertical, line, from, to }: Span): Wall {
  const [l, a, b] = [cm(line), cm(from), cm(to)];
  return vertical ? { id, x1: l, y1: a, x2: l, y2: b } : { id, x1: a, y1: l, x2: b, y2: l };
}
/** La même cloison, à une autre place : elle garde sa nature. */
export const reshape = (wall: Wall, span: Span): Wall => ({ ...wall, ...wallOf(wall.id, span) });
export const lengthOf = ({ from, to }: Span) => to - from;
export const pointOn = ({ vertical, line }: Pick<Span, "vertical" | "line">, along: number): Point =>
  vertical ? { x: line, y: along } : { x: along, y: line };

export function wallArea(wall: Wall): Area {
  const half = thicknessOf(wall) / 2;
  const { vertical, line, from, to } = spanOf(wall);
  return vertical
    ? { x0: line - half, y0: from - half, x1: line + half, y1: to + half }
    : { x0: from - half, y0: line - half, x1: to + half, y1: line + half };
}

/** Positions, le long d'une cloison, où d'autres cloisons la touchent ou la croisent. */
export function junctions(walls: readonly Wall[], wall: Wall): number[] {
  const span = spanOf(wall);
  const found = walls.flatMap((other) => {
    const o = spanOf(other);
    if (other.id === wall.id || o.vertical === span.vertical) return [];
    const touches = o.from - TOUCH <= span.line && span.line <= o.to + TOUCH;
    const inside = o.line > span.from + TOUCH && o.line < span.to - TOUCH;
    return touches && inside ? [o.line] : [];
  });
  return [...new Set(found)].sort((a, b) => a - b);
}

/** Les portions d'une cloison comprises entre deux jonctions : c'est ce que l'on supprime d'un geste. */
export function sectionsOf(walls: readonly Wall[], wall: Wall): Span[] {
  const span = spanOf(wall);
  const cuts = [span.from, ...junctions(walls, wall), span.to];
  return cuts.slice(1).map((to, i) => ({ ...span, from: cuts[i], to }));
}

export const fixtureArea = ({ x, y, width, depth }: Pick<Fixture, "x" | "y" | "width" | "depth">): Area => around({ x, y }, width, depth);
/** Les parties du rectangle qui ne sont pas dans un logement redessiné sur un plan importé. */
export const voidsOf = (plan: Pick<Interior, "survey">): readonly Area[] => plan.survey?.voids ?? [];
/** Ce qu'un meuble ne peut pas traverser : cloisons, poteaux, gaines, et ce qui est hors du logement. */
export const solidsOf = (plan: Pick<Interior, "walls" | "fixtures" | "survey">): Area[] => [
  ...plan.walls.map(wallArea),
  ...plan.fixtures.map(fixtureArea),
  ...voidsOf(plan),
];

// ─────────────────────────── Portes ───────────────────────────

export interface PlacedDoor {
  door: Door;
  wall: Wall;
  span: Span;
  /** Début et fin du passage, le long de la cloison. */
  from: number;
  to: number;
  center: Point;
}

export function placeDoors({ walls, doors }: Pick<Interior, "walls" | "doors">): PlacedDoor[] {
  return doors.flatMap((door) => {
    const wall = walls.find((w) => w.id === door.wallId);
    if (!wall) return [];
    const span = spanOf(wall);
    const middle = span.from + door.at;
    return [{ door, wall, span, from: middle - door.width / 2, to: middle + door.width / 2, center: pointOn(span, middle) }];
  });
}

/** L'espace devant une porte, de chaque côté, sur une profondeur donnée. */
export function doorFront({ span, from, to }: Pick<PlacedDoor, "span" | "from" | "to">, side: 1 | -1, depth: number): Area {
  const [near, far] = [span.line, span.line + side * depth].sort((a, b) => a - b);
  return span.vertical ? { x0: near, y0: from, x1: far, y1: to } : { x0: from, y0: near, x1: to, y1: far };
}

/** L'espace à laisser libre autour d'une porte : son débattement, et de quoi passer. */
export function doorClearance(placed: PlacedDoor): Area[] {
  const { kind, swing, width } = placed.door;
  return [
    doorFront(placed, 1, kind === "hinged" && swing === 1 ? width : 0.5),
    doorFront(placed, -1, kind === "hinged" && swing === -1 ? width : 0.5),
  ];
}

// ─────────────────────────── Meubles ───────────────────────────

export const isTurned = (rotation: Rotation) => rotation === 90 || rotation === 270;

export function itemArea({ type, x, y, rotation }: Pick<Item, "type" | "x" | "y" | "rotation">): Area {
  const { width, depth } = FURNITURE[type];
  return isTurned(rotation) ? around({ x, y }, depth, width) : around({ x, y }, width, depth);
}

/** Vers où regarde un meuble : à 0, son dos est vers la façade et il regarde le palier. */
export const FACING: Record<Rotation, Point> = {
  0: { x: 0, y: 1 },
  90: { x: -1, y: 0 },
  180: { x: 0, y: -1 },
  270: { x: 1, y: 0 },
};

/** L'espace devant un meuble, sur la profondeur donnée. */
export function frontArea(item: Pick<Item, "type" | "x" | "y" | "rotation">, depth: number): Area {
  const area = itemArea(item);
  const { x, y } = FACING[item.rotation];
  if (y > 0) return { ...area, y0: area.y1, y1: area.y1 + depth };
  if (y < 0) return { ...area, y0: area.y0 - depth, y1: area.y0 };
  if (x > 0) return { ...area, x0: area.x1, x1: area.x1 + depth };
  return { ...area, x0: area.x0 - depth, x1: area.x0 };
}

/** Un identifiant court, libre dans ce plan. */
export function freeId(prefix: string, used: Iterable<{ id: string }>): string {
  const taken = new Set([...used].map((u) => u.id));
  let n = taken.size + 1;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** Distances libres de part et d'autre d'une cloison, à la hauteur d'un point : pour les cotes. */
export function gapsBeside(walls: readonly Wall[], shell: { width: number; depth: number; voids?: readonly Area[] }, wall: Wall, along: number) {
  const { vertical, line } = spanOf(wall);
  const half = thicknessOf(wall) / 2;
  let [low, high] = [0, vertical ? shell.width : shell.depth];
  for (const other of walls) {
    const o = spanOf(other);
    if (other.id === wall.id || o.vertical !== vertical || along < o.from || along > o.to) continue;
    if (o.line < line - TOUCH) low = Math.max(low, o.line + thicknessOf(other) / 2);
    else if (o.line > line + TOUCH) high = Math.min(high, o.line - thicknessOf(other) / 2);
  }
  for (const v of shell.voids ?? []) {
    const [a, b, from, to] = vertical ? [v.x0, v.x1, v.y0, v.y1] : [v.y0, v.y1, v.x0, v.x1];
    if (along < from || along > to) continue;
    if (b <= line) low = Math.max(low, b);
    else if (a >= line) high = Math.min(high, a);
  }
  return [
    { from: pointOn({ vertical, line: low }, along), to: pointOn({ vertical, line: line - half }, along), length: line - half - low },
    { from: pointOn({ vertical, line: line + half }, along), to: pointOn({ vertical, line: high }, along), length: high - line - half },
  ];
}
