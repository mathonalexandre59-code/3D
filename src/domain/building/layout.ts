import type { Program, Typology, Unit } from "../program";

/**
 * Transforme un programme en volumes positionnés dans l'espace.
 *
 * Ce fichier ne dessine rien : il calcule des boîtes (position, largeur,
 * profondeur) que la maquette 3D se contente d'afficher. Il est donc testable
 * sans navigateur, et la maquette ne peut pas « mentir » sur le programme.
 *
 * Principe : le bâtiment est découpé en cages (A, B, C…). Chaque niveau d'une
 * cage comporte deux rangées de logements, de part et d'autre d'un couloir, et
 * une circulation verticale (escalier) en façade avant.
 *
 *        ┌────────┬────────┬────────┬───────┐
 *        │  B1    │  B2    │  B3    │  B4   │   rangée arrière
 *        ├────────┴────────┴────────┴───────┤
 *        │             couloir              │
 *        ├───────┬───────┬──────┬───────────┤
 *        │  G1   │  G2   │ esc. │    D1     │   rangée avant
 *        └───────┴───────┴──────┴───────────┘
 *
 * La volumétrie est INDICATIVE : pour que les façades restent alignées d'un
 * niveau à l'autre, la largeur dessinée d'un logement peut s'écarter un peu de
 * sa largeur théorique (`widthFactor`). La surface de référence est toujours
 * celle du programme.
 */
export const GEOMETRY = {
  /** Profondeur d'un logement, en mètres. */
  unitDepth: 7,
  corridorWidth: 1.6,
  coreWidth: 5,
  floorHeight: 2.9,
  /** Au-delà, on ajoute une cage d'escalier. Hypothèse de dessin, pas une règle. */
  maxUnitsPerLanding: 8,
  /** Élargissement maximal d'un logement avant de laisser un volume commun. */
  maxStretch: 1.15,
  /** Décalage en profondeur d'une cage sur deux, pour rythmer la façade. */
  cageOffset: 2.4,
} as const;

/** Rectangle au sol. `x` suit la façade, `z` va vers l'avant ; (x, z) est le centre. */
export interface Rect {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface PlacedUnit extends Rect {
  unitId: string;
  /** Repère lisible, par exemple « A102 » : cage A, niveau 1, logement 02. */
  label: string;
  typology: Typology;
  /** Le type pour lequel la façade est dessinée : un T2 devenu T3 peut garder ses fenêtres. */
  envelope: Typology;
  area: number;
  floor: number;
  cage: string;
  side: "front" | "back";
  /** Largeur dessinée ÷ largeur théorique. */
  widthFactor: number;
  /** Façades latérales donnant sur l'extérieur (pignons du bâtiment). */
  gables: { left: boolean; right: boolean };
}

export interface CommonVolume extends Rect {
  id: string;
  floor: number;
  cage: string;
  kind: "corridor" | "residual";
}

export interface Cage {
  name: string;
  /** Emprise au sol de la cage. */
  footprint: Rect;
  /** Escalier et hall d'entrée. */
  core: Rect;
  /** Nombre de niveaux réellement construits dans cette cage. */
  levels: number;
}

export interface BuildingLayout {
  cages: Cage[];
  units: PlacedUnit[];
  commons: CommonVolume[];
  floorCount: number;
  floorHeight: number;
  size: { width: number; depth: number; height: number };
}

type Bins = { left: Unit[]; right: Unit[]; back: Unit[] };
type BinWidths = { left: number; right: number; back: number };

/** Un logement redessiné sur un plan importé garde la place qu'il avait : la maquette ne se réorganise pas autour de lui. */
const bulkOf = (unit: Unit) => unit.plannedArea ?? unit.area;
const theoreticalWidth = (unit: Unit) => bulkOf(unit) / GEOMETRY.unitDepth;
const totalWidth = (units: readonly Unit[]) =>
  units.reduce((sum, u) => sum + theoreticalWidth(u), 0);
const largestFirst = (units: readonly Unit[]) => [...units].sort((a, b) => bulkOf(b) - bulkOf(a));

/** Partage les logements d'un niveau entre les cages, à nombre puis à surface équilibrés. */
function splitAcrossCages(units: readonly Unit[], cageCount: number): Unit[][] {
  const base = Math.floor(units.length / cageCount);
  const extra = units.length % cageCount;
  const cages = Array.from({ length: cageCount }, (_, i) => ({
    room: base + (i < extra ? 1 : 0),
    area: 0,
    units: [] as Unit[],
  }));
  for (const unit of largestFirst(units)) {
    const target = cages.reduce((best, cage) =>
      cage.room > 0 && (best.room === 0 || cage.area < best.area) ? cage : best,
    );
    target.units.push(unit);
    target.room -= 1;
    target.area += bulkOf(unit);
  }
  return cages.map((c) => c.units);
}

/**
 * Essaie toutes les façons de placer les logements dans les trois rangées et
 * garde la moins coûteuse. Au plus 8 logements par palier : 3⁸ = 6 561 essais.
 */
function bestBins(units: readonly Unit[], cost: (widths: BinWidths) => number): Bins {
  const widths = units.map(theoreticalWidth);
  const names = ["back", "left", "right"] as const;
  const choice: (typeof names)[number][] = [];
  let best = { cost: Infinity, choice: [] as (typeof names)[number][] };
  const sums: BinWidths = { left: 0, right: 0, back: 0 };

  const explore = (index: number) => {
    if (index === units.length) {
      const value = cost(sums);
      if (value < best.cost - 1e-9) best = { cost: value, choice: [...choice] };
      return;
    }
    for (const name of names) {
      choice[index] = name;
      sums[name] += widths[index];
      explore(index + 1);
      sums[name] -= widths[index];
    }
  };
  explore(0);

  const bins: Bins = { left: [], right: [], back: [] };
  units.forEach((unit, i) => bins[best.choice[i]].push(unit));
  return bins;
}

/** Dimensionne une cage à partir de son niveau le plus chargé. */
function dimensionCage(floors: readonly (readonly Unit[])[]): BinWidths & { total: number } {
  const { coreWidth } = GEOMETRY;
  const reference = [...floors].sort(
    (a, b) => b.length - a.length || totalWidth(b) - totalWidth(a),
  )[0];

  if (reference.length === 1) {
    const left = Math.max(...floors.map(totalWidth));
    return { left, right: 0, back: 0, total: left + coreWidth };
  }

  const bins = bestBins(largestFirst(reference), ({ left, right, back }) => {
    const front = left + right + coreWidth;
    const missingWing = reference.length >= 4 && (left < 0.01 || right < 0.01) ? 20 : 0;
    const missingRow = back < 0.01 || left + right < 0.01 ? 1000 : 0;
    return Math.abs(back - front) + 0.15 * Math.abs(left - right) + missingWing + missingRow;
  });
  const left = totalWidth(bins.left);
  const right = totalWidth(bins.right);
  const total = Math.max(
    totalWidth(bins.back),
    left + right + coreWidth,
    ...floors.map((units) => (totalWidth(units) + coreWidth) / 2),
  );
  const slack = (total - coreWidth) / (left + right);
  return { left: left * slack, right: right * slack, back: total, total };
}

/** Écart entre la place disponible et les logements posés ; comprimer coûte plus que dilater. */
function misfit(capacity: number, used: number): number {
  if (capacity < 0.01) return used < 0.01 ? 0 : 1e6;
  if (used < 0.01) return capacity * 0.6;
  const ratio = Math.log(capacity / used);
  return capacity * (ratio >= 0 ? 1 : 4) * ratio * ratio;
}

/** Place les grands logements aux extrémités de la rangée, les petits au centre. */
function largestAtEnds(units: readonly Unit[]): Unit[] {
  const sorted = largestFirst(units);
  const start = sorted.filter((_, i) => i % 2 === 0);
  const end = sorted.filter((_, i) => i % 2 === 1).reverse();
  return [...start, ...end];
}

const cageName = (index: number): string =>
  (index >= 26 ? cageName(Math.floor(index / 26) - 1) : "") +
  String.fromCharCode(65 + (index % 26));

export function layoutBuilding(program: Program): BuildingLayout {
  const { unitDepth, corridorWidth, coreWidth, floorHeight, maxStretch } = GEOMETRY;
  const floors = Array.from({ length: program.floorCount }, (_, floor) =>
    program.units.filter((u) => u.floor === floor),
  );
  const busiest = Math.max(...floors.map((units) => units.length));
  const cageCount = Math.max(1, Math.ceil(busiest / GEOMETRY.maxUnitsPerLanding));
  const unitsByFloorAndCage = floors.map((units) => splitAcrossCages(units, cageCount));

  const cages: Cage[] = [];
  const placed: PlacedUnit[] = [];
  const commons: CommonVolume[] = [];

  const dimensions = Array.from({ length: cageCount }, (_, c) =>
    dimensionCage(unitsByFloorAndCage.map((byCage) => byCage[c])),
  );
  const buildingWidth = dimensions.reduce((sum, d) => sum + d.total, 0);
  let cursor = -buildingWidth / 2;

  dimensions.forEach((dim, c) => {
    const name = cageName(c);
    const x0 = cursor;
    cursor += dim.total;

    const hasBack = dim.back > 0;
    const depth = hasBack ? 2 * unitDepth + corridorWidth : unitDepth;
    const zOffset = cageCount > 1 && c % 2 === 1 ? -GEOMETRY.cageOffset : 0;
    const frontZ = zOffset + (depth - unitDepth) / 2;
    const backZ = zOffset - (depth - unitDepth) / 2;

    const cageFloors = unitsByFloorAndCage.map((byCage) => byCage[c]);
    const levels = cageFloors.reduce((top, units, i) => (units.length > 0 ? i + 1 : top), 0);

    cages.push({
      name,
      footprint: { x: x0 + dim.total / 2, z: zOffset, width: dim.total, depth },
      core: { x: x0 + dim.left + coreWidth / 2, z: frontZ, width: coreWidth, depth: unitDepth },
      levels,
    });

    cageFloors.slice(0, levels).forEach((units, floor) => {
      const bins = bestBins(
        largestFirst(units),
        ({ left, right, back }) =>
          misfit(dim.left, left) + misfit(dim.right, right) + misfit(dim.back, back),
      );
      let number = 0;

      /** Pose une rangée de gauche à droite ; le volume restant est placé à l'index `gapAt`. */
      const placeRow = (
        row: readonly Unit[],
        side: "front" | "back",
        start: number,
        capacity: number,
        gapAt: number,
        wing: string,
      ): PlacedUnit[] => {
        if (capacity < 0.01) return [];
        const z = side === "front" ? frontZ : backZ;
        const used = totalWidth(row);
        const widthFactor = used < 0.01 ? 1 : Math.min(capacity / used, maxStretch);
        const gap = capacity - used * widthFactor;
        const result: PlacedUnit[] = [];
        let x = start;
        for (let i = 0; i <= row.length; i++) {
          if (i === gapAt && gap > 0.01) {
            commons.push({
              id: `${name}-${floor}-${wing}`,
              kind: "residual",
              floor,
              cage: name,
              x: x + gap / 2,
              z,
              width: gap,
              depth: unitDepth,
            });
            x += gap;
          }
          const unit = row[i];
          if (!unit) continue;
          const width = theoreticalWidth(unit) * widthFactor;
          result.push({
            unitId: unit.id,
            label: "",
            typology: unit.typology,
            envelope: unit.envelope ?? unit.typology,
            area: unit.area,
            floor,
            cage: name,
            side,
            widthFactor,
            gables: {
              left: c === 0 && Math.abs(x - x0) < 0.01,
              right: c === cageCount - 1 && Math.abs(x + width - (x0 + dim.total)) < 0.01,
            },
            x: x + width / 2,
            z,
            width,
            depth: unitDepth,
          });
          x += width;
        }
        return result;
      };

      const left = largestFirst(bins.left);
      const right = largestFirst(bins.right).reverse();
      const back = largestAtEnds(bins.back);
      const rightStart = x0 + dim.left + coreWidth;

      // Numérotation en tournant : façade avant de gauche à droite, puis arrière en revenant.
      const ordered = [
        ...placeRow(left, "front", x0, dim.left, left.length, "left"),
        ...placeRow(right, "front", rightStart, dim.right, 0, "right"),
        ...placeRow(back, "back", x0, dim.back, Math.ceil(back.length / 2), "back").reverse(),
      ];
      for (const unit of ordered) {
        number += 1;
        placed.push({ ...unit, label: `${name}${floor}${String(number).padStart(2, "0")}` });
      }

      if (hasBack) {
        commons.push({
          id: `${name}-${floor}-corridor`,
          kind: "corridor",
          floor,
          cage: name,
          x: x0 + dim.total / 2,
          z: zOffset,
          width: dim.total,
          depth: corridorWidth,
        });
      }
    });
  });

  const front = Math.max(...cages.map((c) => c.footprint.z + c.footprint.depth / 2));
  const back = Math.min(...cages.map((c) => c.footprint.z - c.footprint.depth / 2));
  return {
    cages,
    units: placed,
    commons,
    floorCount: program.floorCount,
    floorHeight,
    size: {
      width: buildingWidth,
      depth: front - back,
      height: program.floorCount * floorHeight,
    },
  };
}
