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
import { ENTRANCE_WIDTH, entranceAt } from "./template";

/** front : la façade · back : le palier (ou la façade arrière) · left et right : les côtés. */
export type Side = "front" | "back" | "left" | "right";

export interface ShellOpening {
  side: Side;
  /** Centre, le long du mur : `x` sur la façade et le palier, `y` sur les côtés. */
  at: number;
  width: number;
  bottom: number;
  height: number;
  kind: "window" | "french" | "entrance";
}

/**
 * L'enveloppe d'un logement : ce que l'éditeur ne peut pas modifier (murs extérieurs, murs
 * mitoyens, fenêtres, porte palière). Elle vient de la maquette, donc du programme.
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
  /** Côtés qui donnent dehors. */
  exterior: Record<Side, boolean>;
  outdoor: { kind: "terrace" | "balcony" | "railing"; at: number; width: number };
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
    exterior: { front: true, back: throughUnit, ...gable },
    outdoor: { kind: outdoorSpace(unit), at: cm(localX(living.x)), width: living.width },
    toBuilding: ({ x, y }) => (front ? { x: right - x, z: face - y } : { x: left + x, z: face + y }),
    as: (typology, envelope = typology) => unitShell(layout, { ...unit, typology, envelope }),
  };
}

/** Profondeur du balcon ou de la terrasse ; un simple garde-corps ne dépasse presque pas. */
export const outdoorDepth = ({ outdoor }: Pick<Shell, "outdoor">) => (outdoor.kind === "railing" ? 0.08 : BALCONY_DEPTH);

export const hasSideEntrance = (shell: Shell) => entranceOf(shell).side !== "back";
export const entranceOf = (shell: Shell) => shell.openings.find((o) => o.kind === "entrance")!;
export const windowsOf = (shell: Shell) => shell.openings.filter((o) => o.kind !== "entrance");

/** L'espace devant une ouverture, à l'intérieur du logement, sur la profondeur donnée. */
export function openingFront({ width, depth }: Pick<Shell, "width" | "depth">, o: ShellOpening, reach: number): Area {
  const [a, b] = [o.at - o.width / 2, o.at + o.width / 2];
  switch (o.side) {
    case "front":
      return { x0: a, x1: b, y0: 0, y1: reach };
    case "back":
      return { x0: a, x1: b, y0: depth - reach, y1: depth };
    case "left":
      return { y0: a, y1: b, x0: 0, x1: reach };
    case "right":
      return { y0: a, y1: b, x0: width - reach, x1: width };
  }
}
/** Le milieu d'une ouverture, à la distance donnée vers l'intérieur. */
export function openingPoint(shell: Pick<Shell, "width" | "depth">, o: ShellOpening, inside = 0): Point {
  const area = openingFront(shell, o, inside);
  const x = o.side === "left" ? area.x1 : o.side === "right" ? area.x0 : o.at;
  const y = o.side === "front" ? area.y1 : o.side === "back" ? area.y0 : o.at;
  return { x, y };
}
