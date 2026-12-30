import type { ByTypology } from "../program";
import type { RoomKind } from "../interior/schema";
import type { PlacedUnit } from "./layout";

/** Une ouverture en façade, en mètres. `bottom` est la hauteur de l'allège. */
export interface FacadeOpening {
  kind: "window" | "french";
  /** Centre, le long de la façade (axe `x` du bâtiment). */
  x: number;
  width: number;
  bottom: number;
  height: number;
}

/** Part de la façade occupée par le séjour. Hypothèse de dessin, modifiable dans le plan du logement. */
const LIVING_SHARE: ByTypology<number> = { T1: 1, T2: 0.5, T3: 0.43, T4: 0.36, T5: 0.31 };
/** La première chambre, la plus éloignée du séjour, est un peu plus large que les autres. */
const MAIN_BEDROOM = 1.16;

/**
 * Découpe la façade d'un logement en travées : le séjour côté extérieur du bâtiment, puis une
 * travée par chambre. La maquette et l'intérieur du logement partent tous les deux d'ici : une
 * fenêtre vue de la rue est au même endroit vue de la chambre.
 */
export function facadeBays({ typology, width }: Pick<PlacedUnit, "typology" | "width">) {
  const count = Number(typology[1]) - 1;
  const living = width * LIVING_SHARE[typology];
  const share = (width - living) / (count - 1 + MAIN_BEDROOM);
  return {
    living,
    /** De la plus éloignée du séjour à la plus proche. */
    bedrooms: Array.from({ length: count }, (_, i) => (i === 0 ? share * MAIN_BEDROOM : share)),
  };
}

/** Une pièce de service, le long du palier. */
export interface ServiceCell {
  kind: RoomKind;
  name?: string;
  width: number;
  /** Prend la place qui reste, sans descendre sous `width`. */
  flex?: boolean;
}

/** Les pièces de service, du fond du logement vers le séjour ; la dernière est l'entrée. */
const SERVICES: ByTypology<ServiceCell[]> = {
  T1: [],
  T2: [{ kind: "bathroom", width: 1.8, flex: true }, { kind: "entrance", width: 1.25 }],
  T3: [{ kind: "bathroom", width: 1.8, flex: true }, { kind: "toilet", width: 0.98 }, { kind: "entrance", width: 1.4 }],
  T4: [
    { kind: "bathroom", width: 2.4 },
    { kind: "laundry", width: 1.2, flex: true },
    { kind: "toilet", width: 0.98 },
    { kind: "entrance", width: 1.45 },
  ],
  T5: [
    { kind: "bathroom", width: 2.4 },
    { kind: "bathroom", name: "Salle d'eau", width: 1.9 },
    { kind: "laundry", width: 1.2, flex: true },
    { kind: "toilet", width: 0.98 },
    { kind: "entrance", width: 1.5 },
  ],
};

/** Les pièces de service, avec leur largeur ramenée à la place disponible derrière les chambres. */
export function serviceCells(unit: Pick<PlacedUnit, "typology" | "width">): ServiceCell[] {
  const cells = SERVICES[unit.typology];
  const available = unit.width - facadeBays(unit).living;
  const minimum = cells.reduce((sum, c) => sum + c.width, 0);
  return cells.map((c) => ({
    ...c,
    width: minimum >= available ? (c.width * available) / minimum : c.flex ? c.width + available - minimum : c.width,
  }));
}
/** Largeur de la salle d'eau d'un T1, placée à côté de l'entrée. */
export const studioBathroom = (width: number) => Math.min(2.3, width * 0.6);

/** Vers l'extérieur du bâtiment (−1 ou +1 selon `x`) : c'est là que se trouve le séjour. */
export const outwardSide = (unit: Pick<PlacedUnit, "x">): 1 | -1 => (unit.x < 0 ? -1 : 1);

/** Le devant du séjour : porte-fenêtre, balcon ou terrasse. */
export function livingBay(unit: PlacedUnit) {
  const width = Math.min(facadeBays(unit).living - 0.3, 4.4);
  const outward = outwardSide(unit);
  return { width, outward, x: unit.x + outward * (unit.width / 2 - width / 2 - 0.2) };
}

const window = (x: number, bay: number): FacadeOpening => ({
  kind: "window",
  x,
  width: Math.min(bay > 3.4 ? 1.6 : 1.15, Math.max(0.5, bay - 0.4)),
  bottom: 0.85,
  height: 1.36,
});

export function facadeOpenings(unit: PlacedUnit): FacadeOpening[] {
  const { living, bedrooms } = facadeBays(unit);
  const { width, outward, x } = livingBay(unit);
  const inner = unit.x - outward * (unit.width / 2);
  const openings: FacadeOpening[] = [
    { kind: "french", x, width: Math.min(Math.max(width - 1.1, 0.9), 3), bottom: 0.06, height: 2.15 },
  ];
  let start = 0;
  for (const bay of bedrooms) {
    openings.push(window(inner + outward * (start + bay / 2), bay));
    start += bay;
  }
  // Un séjour plus large que son balcon reçoit d'autres fenêtres.
  const rest = living - width - 0.4;
  const extra = Math.floor(rest / 2.1);
  for (let i = 0; i < extra; i++) {
    openings.push(window(inner + outward * (start + 0.2 + (rest * (i + 0.5)) / extra), rest / extra));
  }
  return openings;
}

/** Façade arrière d'un logement traversant : une fenêtre par pièce, petite dans les pièces de service. */
export function rearOpenings(unit: PlacedUnit): FacadeOpening[] {
  const { width, typology } = unit;
  const outward = outwardSide(unit);
  const inner = unit.x - outward * (width / 2);
  const small = (x: number): FacadeOpening => ({ kind: "window", x, width: 0.6, bottom: 1.3, height: 0.9 });
  const openings: FacadeOpening[] = [];
  const cells: Pick<ServiceCell, "kind" | "width">[] =
    typology === "T1" ? [{ kind: "bathroom", width: studioBathroom(width) }] : serviceCells(unit);
  let start = 0;
  for (const cell of cells) {
    if (cell.width >= 1 && cell.kind !== "entrance") openings.push(small(inner + outward * (start + cell.width / 2)));
    start += cell.width;
  }
  const rest = width - start;
  openings.push(window(inner + outward * (start + rest / 2), rest));
  return openings;
}

/** Fenêtres des pignons. `from` : distance de leur milieu à la façade principale. */
export const GABLE_WINDOWS = { from: [1.8, 5.95], width: 1.15, bottom: 0.85, height: 1.36 } as const;

export const BALCONY_DEPTH = 1.45;
/** Ce qui prolonge le séjour dehors. */
export const outdoorSpace = (unit: Pick<PlacedUnit, "floor" | "typology">): "terrace" | "balcony" | "railing" =>
  unit.floor === 0 ? "terrace" : unit.typology === "T1" ? "railing" : "balcony";
