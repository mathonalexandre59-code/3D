import { FURNITURE } from "./catalogue";
import { contains, fixtureArea, grow, itemArea, placeDoors, spanOf, thicknessOf, voidsOf, type Area, type Point } from "./geometry";
import { within, type Room } from "./rooms";
import type { Interior } from "./schema";
import { entranceOf, openingPoint, type Shell } from "./shell";

/** Rayon d'une personne, en mètres. */
export const BODY = 0.22;
const STEP = 0.1;

/** Les parties pleines des cloisons : tout sauf les passages des portes. */
export function solidWalls(plan: Pick<Interior, "walls" | "doors">): Area[] {
  const doors = placeDoors(plan);
  return plan.walls.flatMap((wall) => {
    const half = thicknessOf(wall) / 2;
    const span = spanOf(wall);
    const gaps = doors.filter((d) => d.wall.id === wall.id).sort((a, b) => a.from - b.from);
    const parts: [number, number][] = [];
    let start = span.from - half;
    for (const gap of gaps) {
      if (gap.from > start) parts.push([start, gap.from]);
      start = Math.max(start, gap.to);
    }
    if (span.to + half > start) parts.push([start, span.to + half]);
    return parts.map(([a, b]): Area =>
      span.vertical
        ? { x0: span.line - half, x1: span.line + half, y0: a, y1: b }
        : { x0: a, x1: b, y0: span.line - half, y1: span.line + half },
    );
  });
}

/** Tout ce qui arrête un visiteur : les cloisons, les poteaux, les gaines, et les limites du logement. */
export const obstructions = (plan: Pick<Interior, "walls" | "doors" | "fixtures" | "survey">): Area[] => [
  ...solidWalls(plan),
  ...plan.fixtures.map(fixtureArea),
  ...voidsOf(plan),
];

/** Le sol découpé en carreaux de 10 cm : 1 si une personne peut s'y tenir. */
export interface Ground {
  columns: number;
  rows: number;
  free: Uint8Array;
}

export function groundOf(plan: Interior, shell: Pick<Shell, "width" | "depth">, withItems = true): Ground {
  const columns = Math.ceil(shell.width / STEP);
  const rows = Math.ceil(shell.depth / STEP);
  const free = new Uint8Array(columns * rows).fill(1);
  const block = (area: Area) => {
    const i1 = Math.min(columns - 1, Math.floor(area.x1 / STEP - 0.5));
    const j1 = Math.min(rows - 1, Math.floor(area.y1 / STEP - 0.5));
    for (let j = Math.max(0, Math.ceil(area.y0 / STEP - 0.5)); j <= j1; j++)
      for (let i = Math.max(0, Math.ceil(area.x0 / STEP - 0.5)); i <= i1; i++) free[j * columns + i] = 0;
  };
  const { width, depth } = shell;
  block({ x0: 0, x1: BODY, y0: 0, y1: depth });
  block({ x0: width - BODY, x1: width + 1, y0: 0, y1: depth });
  block({ x0: 0, x1: width, y0: 0, y1: BODY });
  block({ x0: 0, x1: width, y0: depth - BODY, y1: depth + 1 });
  for (const solid of obstructions(plan)) block(grow(solid, BODY - 0.01));
  if (withItems) {
    for (const item of plan.items) if (!FURNITURE[item.type].flat) block(grow(itemArea(item), BODY - 0.04));
  }
  return { columns, rows, free };
}

const cellOf = ({ columns, rows }: Ground, { x, y }: Point) => {
  const i = Math.max(0, Math.min(columns - 1, Math.floor(x / STEP)));
  const j = Math.max(0, Math.min(rows - 1, Math.floor(y / STEP)));
  return j * columns + i;
};
const pointOf = ({ columns }: Ground, cell: number): Point => ({
  x: ((cell % columns) + 0.5) * STEP,
  y: (Math.floor(cell / columns) + 0.5) * STEP,
});

/** Le carreau libre le plus proche, dans le rayon donné. */
function nearestFree(ground: Ground, point: Point, reach: number): number | null {
  const start = cellOf(ground, point);
  if (ground.free[start]) return start;
  let best: { cell: number; distance: number } | null = null;
  const n = Math.ceil(reach / STEP);
  const [ci, cj] = [start % ground.columns, Math.floor(start / ground.columns)];
  for (let j = Math.max(0, cj - n); j <= Math.min(ground.rows - 1, cj + n); j++)
    for (let i = Math.max(0, ci - n); i <= Math.min(ground.columns - 1, ci + n); i++) {
      const cell = j * ground.columns + i;
      if (!ground.free[cell]) continue;
      const p = pointOf(ground, cell);
      const distance = Math.hypot(p.x - point.x, p.y - point.y);
      if (distance <= reach && (!best || distance < best.distance)) best = { cell, distance };
    }
  return best?.cell ?? null;
}

/** Parcourt le sol de proche en proche. `from` vaut −1 là où l'on ne peut pas aller. */
function explore(ground: Ground, start: number): Int32Array {
  const { columns, rows, free } = ground;
  const from = new Int32Array(free.length).fill(-1);
  from[start] = start;
  const queue = new Int32Array(free.length);
  let [head, tail] = [0, 1];
  queue[0] = start;
  while (head < tail) {
    const cell = queue[head++];
    const [i, j] = [cell % columns, Math.floor(cell / columns)];
    const visit = (next: number) => {
      if (!free[next] || from[next] >= 0) return;
      from[next] = cell;
      queue[tail++] = next;
    };
    if (i > 0) visit(cell - 1);
    if (i < columns - 1) visit(cell + 1);
    if (j > 0) visit(cell - columns);
    if (j < rows - 1) visit(cell + columns);
  }
  return from;
}

/** Peut-on aller de `start` à chacun de ces points (à 25 cm près) ? */
export function reachable(ground: Ground, start: Point, targets: readonly Point[], tolerance = 0.25): boolean[] {
  const origin = nearestFree(ground, start, 0.6);
  if (origin === null) return targets.map(() => false);
  const from = explore(ground, origin);
  const only: Ground = { ...ground, free: Uint8Array.from(from, (f) => (f >= 0 ? 1 : 0)) };
  return targets.map((t) => nearestFree(only, t, tolerance) !== null);
}

/** Le chemin à suivre à pied, par les portes. `null` si l'on ne peut pas s'y rendre. */
export function findPath(ground: Ground, start: Point, end: Point): Point[] | null {
  const origin = nearestFree(ground, start, 0.8);
  if (origin === null) return null;
  const from = explore(ground, origin);
  const only: Ground = { ...ground, free: Uint8Array.from(from, (f) => (f >= 0 ? 1 : 0)) };
  const target = nearestFree(only, end, 1.2);
  if (target === null) return null;

  const cells = [target];
  while (cells[0] !== origin) cells.unshift(from[cells[0]]);
  const clear = (a: Point, b: Point) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (STEP / 2));
    for (let i = 0; i <= n; i++) {
      if (!ground.free[cellOf(ground, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n })]) return false;
    }
    return true;
  };
  // Coupe au plus court tant que rien ne gêne.
  const points = cells.map((c) => pointOf(ground, c));
  const path = [points[0]];
  for (let i = 0; i < points.length - 1; ) {
    let next = i + 1;
    for (let j = points.length - 1; j > i + 1; j--)
      if (clear(points[i], points[j])) {
        next = j;
        break;
      }
    path.push(points[next]);
    i = next;
  }
  return path;
}

/** Avance d'un pas en glissant le long des murs. */
export function moveBody(walls: readonly Area[], shell: Pick<Shell, "width" | "depth">, at: Point, dx: number, dy: number): Point {
  let [x, y] = [at.x + dx, at.y + dy];
  const limit = (v: number, max: number) => Math.max(BODY, Math.min(v, max - BODY));
  for (let pass = 0; pass < 2; pass++) {
    for (const w of walls) {
      const nx = Math.max(w.x0, Math.min(x, w.x1));
      const ny = Math.max(w.y0, Math.min(y, w.y1));
      const distance = Math.hypot(x - nx, y - ny);
      if (distance >= BODY) continue;
      if (distance > 1e-6) {
        x = nx + ((x - nx) / distance) * BODY;
        y = ny + ((y - ny) / distance) * BODY;
      } else {
        // Le centre est dans la cloison : on revient du côté d'où l'on vient.
        if (w.x1 - w.x0 < w.y1 - w.y0) x = at.x < (w.x0 + w.x1) / 2 ? w.x0 - BODY : w.x1 + BODY;
        else y = at.y < (w.y0 + w.y1) / 2 ? w.y0 - BODY : w.y1 + BODY;
      }
    }
  }
  return { x: limit(x, shell.width), y: limit(y, shell.depth) };
}

/** Une position et un regard, en radians. */
export interface Viewpoint {
  at: Point;
  /** 0 vers la façade, puis dans le sens des aiguilles d'une montre. */
  heading: number;
  /** 0 à l'horizontale, négatif vers le sol. */
  pitch: number;
}
export const headingTo = (from: Point, to: Point) => Math.atan2(to.x - from.x, from.y - to.y);

/** L'endroit d'où l'on voit le mieux une pièce : accessible à pied, avec du recul, tourné vers ce qu'elle a à montrer. */
export function viewpointOf(plan: Interior, shell: Shell, room: Pick<Room, "cells" | "center" | "openings">): Viewpoint {
  const ground = groundOf(plan, shell);
  const origin = nearestFree(ground, openingPoint(shell, entranceOf(shell), 0.45), 0.8);
  const from = origin === null ? null : explore(ground, origin);
  const walls = obstructions(plan);
  const visible = (a: Point, b: Point) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05);
    for (let i = 1; i < n; i++) {
      const [x, y] = [a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n];
      if (walls.some((w) => x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1)) return false;
    }
    return true;
  };

  // Ce que l'on regarde : les fenêtres ou, dans une pièce aveugle, les meubles.
  const windows = room.openings.filter((o) => o.kind !== "entrance").map((o) => openingPoint(shell, o));
  const furniture = plan.items.filter((i) => !FURNITURE[i.type].flat && within(room.cells, i));
  const subjects: Point[] = windows.length > 0 ? windows : furniture;
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const subject = subjects.length > 0 ? { x: mean(subjects.map((s) => s.x)), y: mean(subjects.map((s) => s.y)) } : room.center;
  const target = { x: (room.center.x + subject.x) / 2, y: (room.center.y + subject.y) / 2 };

  // On se tient franchement dans la pièce, pas sur le seuil.
  const standing = (at: Point) => [-0.18, 0.18].every((d) => within(room.cells, { x: at.x + d, y: at.y }) && within(room.cells, { x: at.x, y: at.y + d }));
  // Une armoire ou un réfrigérateur juste à côté boucherait la vue.
  const tall = furniture.filter((i) => FURNITURE[i.type].height > 1.5).map((i) => grow(itemArea(i), 0.55));
  let best = { at: room.center, score: -Infinity };
  ground.free.forEach((free, cell) => {
    if (!free || (from && from[cell] < 0)) return;
    const at = pointOf(ground, cell);
    if (!standing(at)) return;
    const heading = headingTo(at, target);
    const inView = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y) > 0.7 && Math.cos(headingTo(at, p) - heading) > 0.8;
    const shown = 2 * windows.filter(inView).length + furniture.filter(inView).length;
    // Un endroit d'où la vue est bouchée ne sert qu'à défaut d'un autre.
    const score = Math.hypot(at.x - target.x, at.y - target.y) + 0.4 * shown + (visible(at, target) ? 20 : 0) - (tall.some((a) => contains(a, at)) ? 3 : 0);
    if (score > best.score) best = { at, score };
  });
  const distance = Math.hypot(best.at.x - target.x, best.at.y - target.y);
  // Dans une petite pièce sans fenêtre, tout se passe plus bas que les yeux.
  const pitch = windows.length > 0 ? -0.12 : -Math.min(0.42, Math.atan2(0.75, Math.max(distance, 0.1)));
  return { at: best.at, heading: headingTo(best.at, target), pitch };
}
