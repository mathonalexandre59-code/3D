import {
  BALCONY_DEPTH,
  facadeOpenings,
  GABLE_WINDOWS,
  livingBay,
  outdoorSpace,
  outwardSide,
  rearOpenings,
  type BuildingLayout,
  type FacadeOpening,
  type PlacedUnit,
} from "../building";
import type { Typology } from "../program";
import { cm, type Area, type Point } from "./geometry";
import type { Side } from "./outline";
import type { Survey } from "./schema";
import { ENTRANCE_WIDTH, entranceAt } from "./template";

export interface ShellOpening {
  side: Side;
  /** Retrait du mur qui la porte, dans un décrochement du contour. */
  inset?: number;
  /** Centre, le long du mur : `x` sur la façade et le palier, `y` sur les côtés. */
  at: number;
  width: number;
  bottom: number;
  height: number;
  kind: "window" | "french" | "entrance";
}

/**
 * L'enveloppe d'un logement : ce que l'éditeur ne peut pas modifier (murs extérieurs, murs
 * mitoyens, fenêtres, porte palière). Elle vient de la maquette, donc du programme, sauf si le
 * logement a été redessiné sur un plan importé (`shellFor`).
 */
export interface Shell {
  unitId: string;
  label: string;
  typology: Typology;
  /** Le type pour lequel les fenêtres et la porte palière sont dessinées. */
  envelope: Typology;
  /** Surface habitable du programme, en m². C'est elle qui fait foi. */
  area: number;
  floor: number;
  width: number;
  depth: number;
  flipped: boolean;
  openings: ShellOpening[];
  /** Parties du rectangle qui ne sont pas dans le logement. */
  voids: readonly Area[];
  /** Le relevé dont vient l'enveloppe, si le logement a été redessiné sur un plan importé. */
  survey: Survey | null;
  /** Côtés qui donnent dehors. */
  exterior: Record<Side, boolean>;
  /** none : rien n'est indiqué. */
  outdoor: { kind: "terrace" | "balcony" | "railing" | "none"; at: number; width: number };
  /** Passe d'un point du logement à un point du bâtiment. */
  toBuilding: (point: Point) => { x: number; z: number };
  /** Le même logement, d'un autre type. `envelope` : le type pour lequel sa façade est dessinée. */
  as: (typology: Typology, envelope?: Typology) => Shell;
}

export function unitShell(layout: BuildingLayout, unit: PlacedUnit): Shell {
  const front = unit.side === "front";
  const [left, right] = [unit.x - unit.width / 2, unit.x + unit.width / 2];
  const face = unit.z + ((front ? 1 : -1) * unit.depth) / 2;
  const [width, depth] = [cm(unit.width), cm(unit.depth)];
  const localX = (x: number) => (front ? right - x : x - left);
  // Vu de dessus, façade en haut : le séjour est à gauche d'un côté du bâtiment, à droite de l'autre.
  const flipped = front === (outwardSide(unit) === 1);

  const cage = layout.cages.find((c) => c.name === unit.cage)!;
  const throughUnit = cage.footprint.depth === unit.depth;
  const inside = (side: Side) => ({ kind, x, width, bottom, height }: FacadeOpening): ShellOpening => ({
    side, kind, at: cm(localX(x)), width, bottom, height,
  });
  const openings = facadeOpenings(unit).map(inside("front"));
  if (throughUnit) openings.push(...rearOpenings(unit).map(inside("back")));

  const gable = { left: front ? unit.gables.right : unit.gables.left, right: front ? unit.gables.left : unit.gables.right };
  for (const side of ["left", "right"] as const) {
    if (!gable[side]) continue;
    const { from, width, bottom, height } = GABLE_WINDOWS;
    openings.push(...from.map((at): ShellOpening => ({ side, at, kind: "window", width, bottom, height })));
  }

  const canonical = entranceAt(unit.envelope, width, depth, throughUnit);
  // Sans couloir, le logement s'ouvre du côté de l'escalier.
  const stairsSide: Side = localX(cage.core.x) < width / 2 ? "left" : "right";
  openings.push({
    kind: "entrance",
    side: throughUnit ? stairsSide : "back",
    at: cm(throughUnit ? canonical : flipped ? width - canonical : canonical),
    width: ENTRANCE_WIDTH,
    bottom: 0,
    height: 2.1,
  });

  const living = livingBay(unit);
  return {
    unitId: unit.unitId,
    label: unit.label,
    typology: unit.typology,
    envelope: unit.envelope,
    area: unit.area,
    floor: unit.floor,
    width,
    depth,
    flipped,
    openings,
    voids: [],
    survey: null,
    exterior: { front: true, back: throughUnit, ...gable },
    outdoor: { kind: outdoorSpace(unit), at: cm(localX(living.x)), width: living.width },
    toBuilding: ({ x, y }) => (front ? { x: right - x, z: face - y } : { x: left + x, z: face + y }),
    as: (typology, envelope = typology) => unitShell(layout, { ...unit, typology, envelope }),
  };
}

/** Profondeur du balcon ou de la terrasse ; un simple garde-corps ne dépasse presque pas. */
export const outdoorDepth = ({ outdoor }: Pick<Shell, "outdoor">) => ({ none: 0, railing: 0.08, balcony: BALCONY_DEPTH, terrace: BALCONY_DEPTH })[outdoor.kind];

export const hasSideEntrance = (shell: Shell) => entranceOf(shell).side !== "back";
export const entranceOf = (shell: Shell) => shell.openings.find((o) => o.kind === "entrance")!;
export const windowsOf = (shell: Shell) => shell.openings.filter((o) => o.kind !== "entrance");

/** La face intérieure du mur qui porte une ouverture. */
export function openingLine({ width, depth }: Pick<Shell, "width" | "depth">, { side, inset = 0 }: Pick<ShellOpening, "side" | "inset">): number {
  return side === "back" ? depth - inset : side === "right" ? width - inset : inset;
}
/** L'espace devant une ouverture, à l'intérieur du logement, sur la profondeur donnée. */
export function openingFront(shell: Pick<Shell, "width" | "depth">, o: ShellOpening, reach: number): Area {
  const [a, b] = [o.at - o.width / 2, o.at + o.width / 2];
  const line = openingLine(shell, o);
  switch (o.side) {
    case "front":
      return { x0: a, x1: b, y0: line, y1: line + reach };
    case "back":
      return { x0: a, x1: b, y0: line - reach, y1: line };
    case "left":
      return { y0: a, y1: b, x0: line, x1: line + reach };
    case "right":
      return { y0: a, y1: b, x0: line - reach, x1: line };
  }
}
/** Le milieu d'une ouverture, à la distance donnée vers l'intérieur. */
export function openingPoint(shell: Pick<Shell, "width" | "depth">, o: ShellOpening, inside = 0): Point {
  const area = openingFront(shell, o, inside);
  const x = o.side === "left" ? area.x1 : o.side === "right" ? area.x0 : o.at;
  const y = o.side === "front" ? area.y1 : o.side === "back" ? area.y0 : o.at;
  return { x, y };
}
