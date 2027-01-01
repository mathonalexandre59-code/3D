import {
  edgeArea,
  edgesOf,
  facesOf,
  isAcross,
  isTurned,
  onOutline,
  openingLine,
  outlineCells,
  placeDoors,
  solidWalls,
  thicknessOf,
  WALL_THICKNESS,
  type Area,
  type Edge,
  type Face,
  type Interior,
  type PlacedDoor,
  type Room,
  type Shell,
  type ShellOpening,
  type Wall,
} from "@/domain/interior";
import { WALL_HEIGHT } from "@/features/viewer3d/geometry";

/*
 * Les volumes d'un logement en 3D, calculés à partir de son plan. Repère de la scène : `x` comme
 * sur le plan, `z` pour le `y` du plan (la façade est au fond), `y` vers le haut.
 */

export const CEILING = WALL_HEIGHT;
/** Hauteur à laquelle la maquette est coupée, pour voir à l'intérieur. */
export const CUT = 1.35;
export const DOOR_HEIGHT = 2.1;
/** Teinte des murs non peints. */
export const WALL_COLOR = "#f4f3ef";
/** Épaisseur des murs extérieurs et mitoyens. */
export const OUTER = 0.22;

export interface Box {
  at: [number, number, number];
  size: [number, number, number];
}
/** Un rectangle vertical contre un mur, tourné vers l'intérieur de la pièce. */
export interface Panel {
  face: Face;
  from: number;
  to: number;
  bottom: number;
  top: number;
}
interface Hole {
  from: number;
  to: number;
  bottom: number;
  top: number;
}

/** Un volume posé sur une emprise au sol, entre deux hauteurs. */
export const boxOn = ({ x0, x1, y0, y1 }: Area, bottom: number, top: number): Box => ({
  at: [(x0 + x1) / 2, (bottom + top) / 2, (y0 + y1) / 2],
  size: [x1 - x0, top - bottom, y1 - y0],
});

/** Découpe un mur autour de ses ouvertures, sous une hauteur donnée. */
function pierce(from: number, to: number, holes: readonly Hole[], height: number): Hole[] {
  const parts: Hole[] = [];
  const add = (a: number, b: number, bottom: number, top: number) => {
    if (b - a > 0.005 && Math.min(top, height) - bottom > 0.005) parts.push({ from: a, to: b, bottom, top: Math.min(top, height) });
  };
  let start = from;
  for (const hole of [...holes].sort((a, b) => a.from - b.from)) {
    const [a, b] = [Math.max(hole.from, start), Math.min(hole.to, to)];
    if (b <= a) continue;
    add(start, a, 0, height);
    add(a, b, 0, hole.bottom);
    add(a, b, hole.top, height);
    start = b;
  }
  add(start, to, 0, height);
  return parts;
}

const holeOf = (o: ShellOpening): Hole => ({ from: o.at - o.width / 2, to: o.at + o.width / 2, bottom: o.bottom, top: o.bottom + o.height });

const NO_CORNERS = { from: false, to: false };
/** L'emprise de la portion du mur extérieur où se trouve une ouverture, élargie de `more` de chaque côté. */
export const outerArea = (shell: Pick<Shell, "width" | "depth">, o: ShellOpening, more = 0): Area =>
  edgeArea({ side: o.side, line: openingLine(shell, o), from: o.at - o.width / 2 - more, to: o.at + o.width / 2 + more, corners: NO_CORNERS, behind: Infinity }, OUTER);

/** Les ouvertures d'un pan du contour. */
const holesIn = (shell: Shell, edge: Pick<Edge, "side" | "line">) =>
  shell.openings.filter((o) => o.side === edge.side && Math.abs(openingLine(shell, o) - edge.line) < 0.001).map(holeOf);

/** Les murs extérieurs et mitoyens, percés de leurs ouvertures. */
export function outerWalls(shell: Shell, height: number): Box[] {
  return edgesOf(shell).flatMap((edge) => {
    const whole = edgeArea(edge, OUTER);
    const across = isAcross(edge.side);
    const [from, to] = across ? [whole.x0, whole.x1] : [whole.y0, whole.y1];
    return pierce(from, to, holesIn(shell, edge), height).map((p) => boxOn(across ? { ...whole, x0: p.from, x1: p.to } : { ...whole, y0: p.from, y1: p.to }, p.bottom, p.top));
  });
}

/** Le plancher ou le plafond du logement, murs extérieurs compris. */
export const slabOf = (shell: Shell, bottom: number, top: number): Box[] =>
  outlineCells(shell).map((c) => boxOn({ x0: c.x0 - OUTER, y0: c.y0 - OUTER, x1: c.x1 + OUTER, y1: c.y1 + OUTER }, bottom, top));

/** Les mêmes murs, dessinés vers l'intérieur : dans la maquette du bâtiment, les logements se touchent. */
export function insideWalls(shell: Shell, thick: number, height: number): Box[] {
  const { width, depth } = shell;
  // Un peu plus larges que le logement : un meuble posé contre un mur ne se voit pas de l'autre côté.
  const beyond = 0.012;
  const area = (side: Edge["side"], a: number, b: number): Area =>
    ({
      front: { x0: a, x1: b, y0: -beyond, y1: thick },
      back: { x0: a, x1: b, y0: depth - thick, y1: depth + beyond },
      left: { x0: -beyond, x1: thick, y0: a, y1: b },
      right: { x0: width - thick, x1: width + beyond, y0: a, y1: b },
    })[side];
  return (["front", "back", "left", "right"] as const).flatMap((side) => {
    const holes = shell.openings.filter((o) => o.side === side).map(holeOf);
    return pierce(0, side === "front" || side === "back" ? width : depth, holes, height).map((p) => boxOn(area(side, p.from, p.to), p.bottom, p.top));
  });
}

/** Les cloisons, une par une : on peut ainsi les désigner. */
export function innerWalls(plan: Pick<Interior, "walls" | "doors">, height: number): { id: string; boxes: Box[] }[] {
  const doors = placeDoors(plan);
  return plan.walls.map((wall) => {
    const own = doors.filter((d) => d.wall.id === wall.id);
    const boxes = solidWalls({ walls: [wall], doors: own.map((d) => d.door) }).map((area) => boxOn(area, 0, height));
    if (height > DOOR_HEIGHT) boxes.push(...own.map((d) => boxOn(passage(d, thicknessOf(wall) / 2), DOOR_HEIGHT, height)));
    return { id: wall.id, boxes };
  });
}

/** Le passage d'une porte, élargi de part et d'autre de la cloison. */
export const passage = ({ span, from, to }: Pick<PlacedDoor, "span" | "from" | "to">, reach: number): Area =>
  span.vertical
    ? { x0: span.line - reach, x1: span.line + reach, y0: from, y1: to }
    : { x0: from, x1: to, y0: span.line - reach, y1: span.line + reach };

const SIDE_OF: Record<Face["rotation"], Edge["side"]> = { 0: "front", 90: "right", 180: "back", 270: "left" };

/** Les surfaces à peindre d'une pièce : ses murs, moins les portes et les fenêtres. */
export function wallPanels(room: Room, shell: Shell, walls: readonly Wall[], doors: readonly PlacedDoor[], height: number): Panel[] {
  return facesOf(room, shell, walls).flatMap((face) => {
    const vertical = isTurned(face.rotation);
    const holes =
      onOutline(shell, vertical, face.line, (face.from + face.to) / 2)
        ? holesIn(shell, { side: SIDE_OF[face.rotation], line: face.line })
        : doors
            .filter((d) => d.span.vertical === vertical && Math.abs(d.span.line - face.line) < thicknessOf(d.wall))
            .map((d) => ({ from: d.from, to: d.to, bottom: 0, top: DOOR_HEIGHT }));
    // Déborde dans l'épaisseur des cloisons, pour couvrir les angles.
    const over = WALL_THICKNESS / 2 - 0.001;
    return pierce(face.from - over, face.to + over, holes, height).map((p) => ({ face, ...p }));
  });
}

/** Vers l'intérieur de la pièce, sur l'axe perpendiculaire au mur. */
export const inwardOf = ({ rotation }: Pick<Face, "rotation">) => (rotation === 0 || rotation === 270 ? 1 : -1);

/** Une bande contre un mur : plinthe, ombre au sol… */
export function stripOn({ face, from, to }: Pick<Panel, "face" | "from" | "to">, reach: number): Area {
  const [a, b] = inwardOf(face) === 1 ? [face.line, face.line + reach] : [face.line - reach, face.line];
  return isTurned(face.rotation) ? { x0: a, x1: b, y0: from, y1: to } : { x0: from, x1: to, y0: a, y1: b };
}

/** L'encadrement d'une ouverture : montants, traverse haute et, pour une fenêtre, traverse basse. */
export function frameOf(area: Area, along: "x" | "y", bottom: number, top: number, thick: number, sill: boolean): Box[] {
  const [a, b] = along === "x" ? ([area.x0, area.x1] as const) : ([area.y0, area.y1] as const);
  const part = (from: number, to: number, low: number, high: number) =>
    boxOn(along === "x" ? { ...area, x0: from, x1: to } : { ...area, y0: from, y1: to }, low, high);
  const frame = [part(a, a + thick, bottom, top), part(b - thick, b, bottom, top), part(a, b, top - thick, top)];
  if (sill) frame.push(part(a, b, bottom, bottom + thick));
  return frame;
}

/** Une porte ouverte à angle droit, comme sur le plan : elle n'arrête pas la visite. */
export function leafOf({ door, span, from, to }: PlacedDoor): Box | null {
  const thick = 0.04;
  if (door.kind === "opening") return null;
  const place = (along: [number, number], across: [number, number]): Box =>
    boxOn(
      span.vertical
        ? { x0: span.line + across[0], x1: span.line + across[1], y0: along[0], y1: along[1] }
        : { x0: along[0], x1: along[1], y0: span.line + across[0], y1: span.line + across[1] },
      0.01,
      DOOR_HEIGHT - 0.04,
    );
  if (door.kind === "sliding") {
    const slide = (door.hinge === "start" ? -1 : 1) * door.width * 0.94;
    const near = 0.04 * door.swing;
    return place([from + slide, to + slide], near > 0 ? [near, near + thick] : [near - thick, near]);
  }
  const pivot = door.hinge === "start" ? from + 0.045 : to - 0.045;
  const along: [number, number] = door.hinge === "start" ? [pivot, pivot + thick] : [pivot - thick, pivot];
  const reach = door.width - 0.07;
  return place(along, door.swing === 1 ? [0.02, reach] : [-reach, -0.02]);
}
