import { roundTo2 } from "../program/area";
import { FURNITURE, ROOMS } from "./catalogue";
import { TOUCH, cm, fixtureArea, placeDoors, spanOf, wallArea, type Area, type PlacedDoor, type Point } from "./geometry";
import { clearArea, gridLines, inVoid } from "./outline";
import type { FloorFinish, Interior, Paint, RoomKind, RoomLabel } from "./schema";
import { openingPoint, type Shell, type ShellOpening } from "./shell";

/** Une pièce : une zone fermée par des cloisons, et les étiquettes qui s'y trouvent. */
export interface Room {
  id: string;
  labels: RoomLabel[];
  /** Le premier usage, par ordre d'importance. */
  kind: RoomKind;
  name: string;
  /** La pièce, découpée en rectangles. */
  cells: Area[];
  bounds: Area;
  /** Un point au large dans la pièce, pour y écrire son nom ou s'y tenir. */
  center: Point;
  /**
   * En m². La somme des pièces donne exactement la surface du logement : une part de celle du
   * programme ou, dans un logement redessiné, la surface mesurée entre les cloisons.
   */
  area: number;
  floor: FloorFinish;
  paint: Paint;
  openings: ShellOpening[];
}

const IMPORTANCE: RoomKind[] = [
  "living", "bedroom", "office", "kitchen", "bathroom", "toilet", "dressing", "laundry", "storage", "entrance", "other",
];

export const within = (cells: readonly Area[], { x, y }: Point) =>
  cells.some((c) => x > c.x0 - 1e-6 && x < c.x1 + 1e-6 && y > c.y0 - 1e-6 && y < c.y1 + 1e-6);

/** Le plus grand rectangle entièrement contenu dans une réunion de cellules. */
function largestRectangle(cells: readonly Area[]): Area {
  const size = (a: Area) => Math.min(a.x1 - a.x0, a.y1 - a.y0) * 3 + Math.max(a.x1 - a.x0, a.y1 - a.y0);
  let best = cells[0];
  for (const first of cells)
    for (const last of cells) {
      const area: Area = {
        x0: Math.min(first.x0, last.x0),
        y0: Math.min(first.y0, last.y0),
        x1: Math.max(first.x1, last.x1),
        y1: Math.max(first.y1, last.y1),
      };
      if (size(area) <= size(best) + 1e-9) continue;
      const covered = cells.reduce((sum, c) => {
        const w = Math.min(c.x1, area.x1) - Math.max(c.x0, area.x0);
        const h = Math.min(c.y1, area.y1) - Math.max(c.y0, area.y0);
        return w > 0 && h > 0 ? sum + w * h : sum;
      }, 0);
      if (covered > (area.x1 - area.x0) * (area.y1 - area.y0) - 1e-6) best = area;
    }
  return best;
}

/**
 * Déduit les pièces des cloisons.
 *
 * Le logement est quadrillé par toutes les cloisons ; deux cases voisines appartiennent à la même
 * pièce si aucune cloison ne les sépare. Une porte ne réunit pas deux pièces.
 */
export function roomsOf(
  plan: Pick<Interior, "walls" | "rooms"> & Partial<Pick<Interior, "fixtures">>,
  shell: Pick<Shell, "width" | "depth" | "area" | "openings" | "voids" | "survey">,
): Room[] {
  const spans = plan.walls.map(spanOf);
  const { width, depth, voids } = shell;
  const xs = gridLines([...plan.walls.flatMap((w) => [w.x1, w.x2]), ...voids.flatMap((v) => [v.x0, v.x1])], width);
  const ys = gridLines([...plan.walls.flatMap((w) => [w.y1, w.y2]), ...voids.flatMap((v) => [v.y0, v.y1])], depth);
  const columns = xs.length - 1;
  const rows = ys.length - 1;

  const separated = (vertical: boolean, line: number, from: number, to: number) => {
    const middle = (from + to) / 2;
    return spans.some((s) => s.vertical === vertical && Math.abs(s.line - line) <= TOUCH && s.from < middle && s.to > middle);
  };
  /** Une case hors du logement n'appartient à aucune pièce. */
  const OUT = Number.MAX_SAFE_INTEGER;
  const group = Array.from({ length: columns * rows }, (_, index) => {
    if (voids.length === 0) return -1;
    const [i, j] = [index % columns, Math.floor(index / columns)];
    return inVoid(voids, { x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2 }) ? OUT : -1;
  });
  const groups: Area[][] = [];
  for (let start = 0; start < group.length; start++) {
    if (group[start] >= 0) continue;
    const cells: Area[] = [];
    const queue = [start];
    group[start] = groups.length;
    while (queue.length > 0) {
      const index = queue.pop()!;
      const [i, j] = [index % columns, Math.floor(index / columns)];
      cells.push({ x0: xs[i], y0: ys[j], x1: xs[i + 1], y1: ys[j + 1] });
      const visit = (ni: number, nj: number, blocked: boolean) => {
        if (ni < 0 || nj < 0 || ni >= columns || nj >= rows || blocked) return;
        const next = nj * columns + ni;
        if (group[next] >= 0) return;
        group[next] = groups.length;
        queue.push(next);
      };
      visit(i + 1, j, i + 1 < columns && separated(true, xs[i + 1], ys[j], ys[j + 1]));
      visit(i - 1, j, i > 0 && separated(true, xs[i], ys[j], ys[j + 1]));
      visit(i, j + 1, j + 1 < rows && separated(false, ys[j + 1], xs[i], xs[i + 1]));
      visit(i, j - 1, j > 0 && separated(false, ys[j], xs[i], xs[i + 1]));
    }
    groups.push(cells);
  }

  const cellArea = (c: Area) => (c.x1 - c.x0) * (c.y1 - c.y0);
  // Un logement redessiné est à l'échelle : la surface se mesure entre les cloisons. Sinon, la
  // surface du programme est partagée selon le dessin.
  const solids = shell.survey ? [...plan.walls.map(wallArea), ...(plan.fixtures ?? []).map(fixtureArea)] : [];
  const sizes = groups.map((cells) => cells.reduce((sum, c) => sum + (shell.survey ? clearArea(c, solids) : cellArea(c)), 0));
  const drawn = sizes.reduce((a, b) => a + b, 0);
  const total = shell.survey ? roundTo2(drawn) : shell.area;
  const labels = [...plan.rooms];
  const found = groups.map((cells, index) => {
    const own = labels.filter((l) => within(cells, l)).sort((a, b) => IMPORTANCE.indexOf(a.kind) - IMPORTANCE.indexOf(b.kind));
    // Une étiquette posée pile sur une cloison n'est comptée qu'une fois.
    for (const label of own) labels.splice(labels.indexOf(label), 1);
    const kind = own[0]?.kind ?? "other";
    const best = largestRectangle(cells);
    const names = own.filter((l, i) => own.findIndex((o) => o.kind === l.kind && o.name === l.name) === i);
    return {
      id: own[0]?.id ?? `piece-${index}`,
      labels: own,
      kind,
      name: names.map((l) => l.name ?? ROOMS[l.kind].label).join(" · ") || ROOMS.other.label,
      cells,
      bounds: {
        x0: Math.min(...cells.map((c) => c.x0)),
        y0: Math.min(...cells.map((c) => c.y0)),
        x1: Math.max(...cells.map((c) => c.x1)),
        y1: Math.max(...cells.map((c) => c.y1)),
      },
      center: { x: cm((best.x0 + best.x1) / 2), y: cm((best.y0 + best.y1) / 2) },
      area: roundTo2((total * sizes[index]) / drawn),
      floor: own.find((l) => l.floor)?.floor ?? ROOMS[kind].floor,
      paint: own.find((l) => l.paint)?.paint ?? "white",
      openings: shell.openings.filter((o) => within(cells, openingPoint(shell, o, 0.05))),
    } satisfies Room;
  });

  // L'arrondi est reporté sur la plus grande pièce : la somme est exactement la surface du logement.
  const largest = found.reduce((a, b) => (b.area > a.area ? b : a));
  largest.area = roundTo2(largest.area + total - found.reduce((sum, r) => sum + r.area, 0));
  return numbered(found);
}

/** « Chambre 1 », « Chambre 2 »… quand plusieurs pièces portent le même nom, de gauche à droite. */
function numbered(rooms: Room[]): Room[] {
  const sorted = [...rooms].sort((a, b) => a.center.x - b.center.x || a.center.y - b.center.y);
  return rooms.map((room) => {
    const same = sorted.filter((r) => r.name === room.name);
    return same.length > 1 ? { ...room, name: `${room.name} ${same.indexOf(room) + 1}` } : room;
  });
}

export const roomAt = (rooms: readonly Room[], point: Point) => rooms.find((r) => within(r.cells, point));

/** Les deux pièces que relie une porte. */
export function roomsBeside(rooms: readonly Room[], { span, center }: Pick<PlacedDoor, "span" | "center">) {
  const step = (d: number) => (span.vertical ? { x: center.x + d, y: center.y } : { x: center.x, y: center.y + d });
  return [roomAt(rooms, step(-0.05)), roomAt(rooms, step(0.05))] as const;
}

/** Les pièces que l'on peut atteindre depuis la porte palière, en passant par les portes. */
export function reachableRooms(plan: Interior, shell: Shell, rooms: readonly Room[]): Set<string> {
  const start = rooms.find((r) => r.openings.some((o) => o.kind === "entrance"));
  const links = placeDoors(plan).map((d) => roomsBeside(rooms, d));
  const reached = new Set(start ? [start.id] : []);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [a, b] of links) {
      if (!a || !b || reached.has(a.id) === reached.has(b.id)) continue;
      reached.add(a.id).add(b.id);
      grew = true;
    }
  }
  return reached;
}

export const itemsIn = (plan: Interior, room: Room) => plan.items.filter((i) => within(room.cells, i) && FURNITURE[i.type]);
