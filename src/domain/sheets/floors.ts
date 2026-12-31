import { BALCONY_DEPTH, type BuildingLayout, type Cage, type CommonVolume, type PlacedUnit } from "../building";
import { floorLabel, type Program } from "../program";
import { sumAreas } from "../program/area";
import { WIDE, onPaper, scaleFor } from "./scale";

/** Le plan d'un niveau d'un bâtiment. Des niveaux identiques n'en ont qu'un. */
export interface FloorPlan {
  building: number;
  /** « cage A » : la partie montrée d'un bâtiment trop long pour une feuille. `null` : le bâtiment entier. */
  part: string | null;
  /** Les niveaux que montre ce plan, du plus bas au plus haut. Le premier est celui qui est dessiné. */
  floors: number[];
  units: PlacedUnit[];
  /** Surface habitable d'un de ces niveaux, en m². */
  area: number;
  commons: CommonVolume[];
  cages: Cage[];
  /** L'emprise du dessin dans le repère du bâtiment, balcons compris. */
  frame: { x: number; z: number; width: number; depth: number };
}

/** « R+1 à R+3 », « RDC et R+2 ». */
export function floorsLabel(floors: readonly number[]): string {
  const follow = floors.every((f, i) => i === 0 || f === floors[i - 1] + 1);
  if (floors.length > 2 && follow) return `${floorLabel(floors[0])} à ${floorLabel(floors.at(-1)!)}`;
  const labels = floors.map(floorLabel);
  return labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} et ${labels.at(-1)}`;
}

/** L'emprise du dessin de plusieurs cages, balcons compris. */
export function floorFrame(cages: readonly Cage[]): FloorPlan["frame"] {
  const [x0, x1] = [Math.min(...cages.map((c) => c.footprint.x - c.footprint.width / 2)), Math.max(...cages.map((c) => c.footprint.x + c.footprint.width / 2))];
  const [z0, z1] = [Math.min(...cages.map((c) => c.footprint.z - c.footprint.depth / 2)), Math.max(...cages.map((c) => c.footprint.z + c.footprint.depth / 2))];
  const around = BALCONY_DEPTH + 0.35;
  return { x: x0 - 0.3, z: z0 - around, width: x1 - x0 + 0.6, depth: z1 - z0 + 2 * around };
}

/** Au-delà de cette échelle, les cloisons d'un logement ne se lisent plus sur une feuille A4. */
const READABLE = 200;

/** Un bâtiment trop long est coupé entre deux cages d'escalier, en parties qui restent lisibles. */
function partsOf(cages: readonly Cage[]): Cage[][] {
  const parts: Cage[][] = [];
  for (const cage of [...cages].sort((a, b) => a.footprint.x - b.footprint.x)) {
    const last = parts.at(-1);
    if (last && onPaper(floorFrame([...last, cage]).width, READABLE) <= WIDE.width) last.push(cage);
    else parts.push([cage]);
  }
  return parts;
}

/** Les plans des niveaux, bâtiment par bâtiment. */
export function floorPlans(program: Pick<Program, "plans">, layout: BuildingLayout): FloorPlan[] {
  const planOf = (unitId: string) => program.plans.findIndex((p) => p.unitIds.includes(unitId));
  return layout.buildings.flatMap(({ index }) => {
    const parts = partsOf(layout.cages.filter((c) => c.building === index));
    return parts.flatMap((cages) => {
      const names = cages.map((c) => c.name);
      const part = parts.length === 1 ? null : names.length === 1 ? `cage ${names[0]}` : `cages ${names.slice(0, -1).join(", ")} et ${names.at(-1)}`;
      const frame = floorFrame(cages);
      const found = new Map<string, FloorPlan>();
      for (let floor = 0; floor < layout.floorCount; floor++) {
        const isHere = (v: { building: number; floor: number; cage: string }) => v.building === index && v.floor === floor && names.includes(v.cage);
        const units = layout.units.filter(isHere);
        const own = cages.filter((c) => c.levels > floor);
        if (units.length === 0) continue;
        const key = JSON.stringify([
          // Au rez-de-chaussée, les balcons sont des terrasses et l'escalier donne sur l'entrée.
          floor === 0,
          own.map((c) => c.name),
          units.map((u) => [u.typology, u.envelope, u.area, u.x.toFixed(2), u.z.toFixed(2), u.width.toFixed(2), planOf(u.unitId)]),
        ]);
        const same = found.get(key);
        if (same) same.floors.push(floor);
        else found.set(key, { building: index, part, floors: [floor], units, area: sumAreas(units.map((u) => u.area)), commons: layout.commons.filter(isHere), cages: own, frame });
      }
      return [...found.values()];
    });
  });
}

/** Au-dessus de chaque plan : son titre, en millimètres. */
export const FLOOR_TITLE = 9;
const BETWEEN = 5;

/** Répartit les plans des niveaux sur des feuilles, tous à la même échelle pour rester comparables. */
export function floorPages(plans: readonly FloorPlan[]): { scale: number; pages: FloorPlan[][] } {
  if (plans.length === 0) return { scale: 100, pages: [] };
  const size = { width: Math.max(...plans.map((p) => p.frame.width)), height: Math.max(...plans.map((p) => p.frame.depth)) };
  const scale = scaleFor(size, { width: WIDE.width, height: WIDE.height - FLOOR_TITLE });
  const pages: FloorPlan[][] = [];
  let left = -1;
  for (const plan of plans) {
    const needed = onPaper(plan.frame.depth, scale) + FLOOR_TITLE;
    if (left >= needed) pages.at(-1)!.push(plan);
    else {
      pages.push([plan]);
      left = WIDE.height;
    }
    left -= needed + BETWEEN;
  }
  return { scale, pages };
}
