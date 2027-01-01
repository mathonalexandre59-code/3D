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
 * Sur un terrain, il peut y avoir plusieurs bâtiments. Chacun suit ce même schéma dans son propre
 * repère, centré sur lui ; `toSite` le pose à sa place. Sans terrain, il n'y en a qu'un, au centre.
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
  /** Hauteur de l'acrotère, au-dessus du dernier plancher. */
  parapet: 0.6,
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
  /** Rang du bâtiment dans `BuildingLayout.buildings`. Les coordonnées sont dans son repère. */
  building: number;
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
  building: number;
  cage: string;
  kind: "corridor" | "residual";
}

export interface Cage {
  name: string;
  building: number;
  /** Emprise au sol de la cage. */
  footprint: Rect;
  /** Escalier et hall d'entrée. */
  core: Rect;
  /** Nombre de niveaux réellement construits dans cette cage. */
  levels: number;
}

/** Un bâtiment, et sa place sur le terrain. */
export interface PlacedBuilding {
  /** Rang dans `site.buildings`. */
  index: number;
  /** Où se trouve l'origine de son repère. */
  x: number;
  z: number;
  /** En degrés, dans le sens des aiguilles d'une montre vu de dessus. */
  angle: number;
  /** Longueur de la façade. */
  width: number;
  levels: number;
}

export interface BuildingLayout {
  buildings: PlacedBuilding[];
  cages: Cage[];
  units: PlacedUnit[];
  commons: CommonVolume[];
  floorCount: number;
  floorHeight: number;
  /** Encombrement de l'ensemble. */
  size: { width: number; depth: number; height: number };
  /** Milieu de l'ensemble, vu de dessus. */
  center: { x: number; z: number };
}

/** Passe du repère d'un bâtiment à celui du terrain. */
export function toSite({ x, z, angle }: Pick<PlacedBuilding, "x" | "z" | "angle">, point: { x: number; z: number }) {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return { x: x + point.x * cos - point.z * sin, z: z + point.x * sin + point.z * cos };
}
/** Les quatre coins d'un rectangle du bâtiment, sur le terrain. */
export const cornersOnSite = (building: Pick<PlacedBuilding, "x" | "z" | "angle">, { x, z, width, depth }: Rect) =>
  ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([a, b]) => toSite(building, { x: x + (a * width) / 2, z: z + (b * depth) / 2 }));

/** Vrai si l'un de ces logements montre une façade ou un pignon à qui regarde depuis ce point du terrain. */
export function isInSight({ units, buildings }: Pick<BuildingLayout, "units" | "buildings">, unitIds: ReadonlySet<string>, from: { x: number; z: number }): boolean {
  return units.some((unit) => {
    if (!unitIds.has(unit.unitId)) return false;
    const building = buildings.find((b) => b.index === unit.building)!;
    const at = toSite(building, unit);
    const length = Math.hypot(from.x - at.x, from.z - at.z) || 1;
    const outwards = [{ x: 0, z: unit.side === "front" ? 1 : -1 }, ...(unit.gables.left ? [{ x: -1, z: 0 }] : []), ...(unit.gables.right ? [{ x: 1, z: 0 }] : [])];
    return outwards.some((o) => {
      const normal = toSite({ x: 0, z: 0, angle: building.angle }, o);
      // De biais, une façade ne se lit plus.
      return (normal.x * (from.x - at.x) + normal.z * (from.z - at.z)) / length > 0.25;
    });
  });
}

/** Hauteur d'un bâtiment, acrotère compris. */
export const heightOf = (levels: number) => (levels === 0 ? 0 : levels * GEOMETRY.floorHeight + GEOMETRY.parapet);
/** Le plus grand nombre de niveaux qui tient sous une hauteur. */
export const levelsUnder = (height: number) => Math.floor((height - GEOMETRY.parapet + 1e-6) / GEOMETRY.floorHeight);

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

/** Partage les logements d'un niveau entre les bâtiments, selon la part de chacun. */
function splitAcrossBuildings(units: readonly Unit[], shares: readonly number[]): Unit[][] {
  if (shares.length === 1) return [[...units]];
  const whole = shares.reduce((a, b) => a + b, 0);
  const exact = shares.map((share) => (units.length * share) / whole);
  const rooms = exact.map(Math.floor);
  const order = exact.map((value, i) => i).sort((a, b) => (exact[b] % 1) - (exact[a] % 1) || a - b);
  const missing = units.length - rooms.reduce((a, b) => a + b, 0);
  order.slice(0, missing).forEach((i) => (rooms[i] += 1));
  const result = shares.map(() => [] as Unit[]);
  const areas = shares.map(() => 0);
  for (const unit of largestFirst(units)) {
    // Le bâtiment dont les logements déjà posés sont, en proportion, les plus petits.
    const open = rooms.flatMap((room, i) => (result[i].length < room ? [i] : []));
    const target = open.reduce((best, i) => (areas[i] / rooms[i] < areas[best] / rooms[best] - 1e-9 ? i : best));
    result[target].push(unit);
    areas[target] += bulkOf(unit);
  }
  // L'ordre du programme, dont dépend la place des logements identiques.
  const rank = new Map(units.map((u, i) => [u.id, i]));
  return result.map((list) => list.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!));
}

export function layoutBuilding(program: Pick<Program, "floorCount" | "units" | "site">): BuildingLayout {
  const placements = program.site?.buildings ?? [{ x: 0, y: 0, angle: 0, share: 1 }];
  const floors = Array.from({ length: program.floorCount }, (_, floor) =>
    splitAcrossBuildings(program.units.filter((u) => u.floor === floor), placements.map((p) => p.share)),
  );
  const result: Pick<BuildingLayout, "buildings" | "cages" | "units" | "commons"> = { buildings: [], cages: [], units: [], commons: [] };
  placements.forEach(({ x, y, angle }, index) => {
    const own = floors.map((byBuilding) => byBuilding[index]);
    // Trop peu de logements pour ce bâtiment : il n'est pas construit.
    if (own.every((units) => units.length === 0)) return;
    const { width, cages, units, commons } = layoutOne(own, index, result.cages.length);
    result.buildings.push({ index, x, z: y, angle, width, levels: Math.max(...cages.map((c) => c.levels)) });
    result.cages.push(...cages);
    result.units.push(...units);
    result.commons.push(...commons);
  });

  const points = program.site
    ? program.site.outline.map((p) => ({ x: p.x, z: p.y }))
    : result.cages.flatMap((c) => cornersOnSite({ x: 0, z: 0, angle: 0 }, c.footprint));
  const [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return {
    ...result,
    floorCount: program.floorCount,
    floorHeight: GEOMETRY.floorHeight,
    size: { width: x1 - x0, depth: z1 - z0, height: program.floorCount * GEOMETRY.floorHeight },
    center: program.site ? { x: (x0 + x1) / 2, z: (z0 + z1) / 2 } : { x: 0, z: 0 },
  };
}

/** Un bâtiment, dans son repère. `firstCage` : le nombre de cages déjà nommées. */
function layoutOne(floors: readonly (readonly Unit[])[], building: number, firstCage: number) {
  const { unitDepth, corridorWidth, coreWidth, maxStretch } = GEOMETRY;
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
    const name = cageName(firstCage + c);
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
      building,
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
              building,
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
            building,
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
          building,
          cage: name,
          x: x0 + dim.total / 2,
          z: zOffset,
          width: dim.total,
          depth: corridorWidth,
        });
      }
    });
  });

  return { width: buildingWidth, cages, units: placed, commons };
}
