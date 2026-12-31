import type { BuildingLayout, PlacedUnit } from "../building";
import { TYPOLOGIES, type Program, type Typology } from "../program";
import type { Site } from "../site";

/** Un logement à montrer, et ceux qui lui ressemblent. */
export interface UnitExample {
  unitId: string;
  typology: Typology;
  /** Les logements qui ont exactement ce plan et cette surface, celui-ci compris. */
  labels: string[];
  /** Vrai si l'intérieur a été dessiné par l'utilisateur. */
  isArranged: boolean;
}

/**
 * Les logements à montrer à un client : tous ceux dont l'intérieur a été dessiné, et pour chaque
 * type, le cas le plus fréquent parmi ceux qui ont gardé l'aménagement de départ.
 */
export function unitExamples(program: Pick<Program, "plans">, layout: BuildingLayout): UnitExample[] {
  return TYPOLOGIES.flatMap((typology) => {
    const groups = new Map<string, UnitExample>();
    for (const unit of layout.units.filter((u) => u.typology === typology)) {
      const plan = program.plans.findIndex((p) => p.unitIds.includes(unit.unitId));
      const key = `${plan}-${unit.area}`;
      const group = groups.get(key);
      if (group) group.labels.push(unit.label);
      else groups.set(key, { unitId: unit.unitId, typology, labels: [unit.label], isArranged: plan >= 0 });
    }
    const arranged = [...groups.values()].filter((g) => g.isArranged);
    const usual = [...groups.values()].filter((g) => !g.isArranged).reduce<UnitExample | null>((best, g) => (!best || g.labels.length > best.labels.length ? g : best), null);
    return usual ? [...arranged, usual] : arranged;
  });
}

const POINTS = ["au nord", "au nord-est", "à l'est", "au sud-est", "au sud", "au sud-ouest", "à l'ouest", "au nord-ouest"] as const;
/** De quel côté regarde la façade du logement, celle du séjour. `null` si le nord n'est pas connu. */
export function facingOf(site: Pick<Site, "north"> | null, layout: BuildingLayout, unit: Pick<PlacedUnit, "building" | "side">): string | null {
  if (!site || site.north === null) return null;
  const building = layout.buildings.find((b) => b.index === unit.building)!;
  // Vu de dessus, la façade avant d'un bâtiment d'angle 0 regarde vers le bas du plan.
  const azimuth = building.angle + (unit.side === "front" ? 180 : 0) - site.north;
  return POINTS[Math.round((((azimuth % 360) + 360) % 360) / 45) % 8];
}
