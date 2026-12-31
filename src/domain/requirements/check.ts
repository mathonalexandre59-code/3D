import { heightOf, layoutBuilding, type BuildingLayout } from "../building";
import { computeMetrics, formatNumber, plural, type Program, type ProgramMetrics } from "../program";
import { measureSite, type SiteMeasure } from "../site";
import { describeExpected, describeSource, formatValue, requirementLabel } from "./describe";
import { INSIDE, KEEP_OUT, type Requirement } from "./schema";

/**
 * Compare le programme à chacune de ses consignes. Tout est mesuré par le moteur : aucune valeur
 * n'est saisie ici, et une consigne que l'on ne sait pas mesurer est annoncée comme telle.
 */
export interface RequirementCheck {
  requirement: Requirement;
  label: string;
  expected: string;
  /** La valeur mesurée, prête à lire. `null` si elle ne peut pas l'être. */
  actual: string | null;
  /** unknown : à vérifier par l'utilisateur, ou il manque une information. */
  state: "met" | "broken" | "unknown";
  /** De combien la consigne est dépassée, dans son unité. */
  gap: number;
}

/** Le programme et ce qui en est déjà calculé, pour ne pas mesurer deux fois. */
export interface Measured {
  program: Program;
  metrics: ProgramMetrics;
  layout: BuildingLayout;
  /** `null` sans terrain. */
  site: SiteMeasure | null;
}
/** Un programme n'est jamais modifié sur place : ses mesures peuvent être gardées. */
const known = new WeakMap<Program, Measured>();
export function measureProgram(program: Program): Measured {
  let measured = known.get(program);
  if (!measured) {
    const layout = layoutBuilding(program);
    measured = { program, metrics: computeMetrics(program), layout, site: program.site && measureSite(program, program.site, layout) };
    known.set(program, measured);
  }
  return measured;
}

type Value = { low: number; high: number; text?: string } | { missing: string };
const one = (value: number, text?: string): Value => ({ low: value, high: value, text });
const NO_SITE: Value = { missing: "Renseignez le terrain" };

function valueOf({ subject, typology, min }: Requirement, { program, metrics, site }: Measured): Value {
  const count = typology ? metrics.byTypology[typology].count : 0;
  switch (subject) {
    case "units":
      return one(metrics.totalUnits);
    case "typology_units":
      return one(count);
    case "typology_share":
      return one((count / metrics.totalUnits) * 100, `${formatNumber(Math.round((count / metrics.totalUnits) * 1000) / 10)} % (${count} sur ${metrics.totalUnits})`);
    case "typology_area": {
      const areas = program.units.filter((u) => u.typology === typology).map((u) => u.area);
      if (areas.length === 0) return { missing: `Aucun ${typology} dans le programme` };
      const [low, high] = [Math.min(...areas), Math.max(...areas)];
      return { low, high, text: low === high ? undefined : `de ${formatValue(subject, low)} à ${formatValue(subject, high)}` };
    }
    case "habitable_area":
      return one(metrics.habitableArea);
    case "floors":
      return one(metrics.floorCount);
    case "height":
      // Sans terrain, un seul bâtiment : sa hauteur ne dépend que du nombre de niveaux.
      return one(site?.height ?? heightOf(metrics.floorCount));
  }
  if (subject === "note") return { missing: "À vérifier par vous" };
  if (!site) return NO_SITE;
  const share = (area: number) => one((area / site.area) * 100, `${formatNumber(Math.round((area / site.area) * 1000) / 10)} % (${formatNumber(Math.round(area))} m²)`);
  /** Un bâtiment qui sort du terrain ne respecte aucun retrait. */
  const apart = (value: number | null, none: string): Value =>
    value === null ? { missing: none } : one(site.overhang > 0.01 ? -site.overhang : value, site.overhang > 0.01 ? `Dépasse du terrain de ${formatValue("height", site.overhang)}` : undefined);
  switch (subject) {
    case "footprint_share":
      return share(site.footprint);
    case "footprint_area":
      return one(site.footprint);
    case "green_share":
      return share(site.green);
    case "street_setback":
      return apart(site.toStreet, "Indiquez quel côté longe la rue");
    case "boundary_setback":
      return apart(site.toBoundary, "Aucune limite voisine");
    case "boundary_height":
      return apart(site.toBoundaryByHeight, "Aucune limite voisine");
    case "building_gap":
      return site.gap === null ? { low: Infinity, high: 0, text: "Un seul bâtiment" } : one(site.gap);
    case "parking_per_unit": {
      const text = `${plural(site.spaces, "place")} pour ${plural(metrics.totalUnits, "logement")}`;
      const needed = Math.ceil((min ?? 0) * metrics.totalUnits - 1e-9);
      // Une place ne se coupe pas : 1,5 place pour 7 logements, c'est 11 places.
      return { low: site.spaces >= needed ? Math.max(min ?? 0, site.spaces / metrics.totalUnits) : site.spaces / metrics.totalUnits, high: site.spaces / metrics.totalUnits, text };
    }
    case "parking_spaces":
      return one(site.spaces);
  }
}

/** Tolérance : un centimètre, un centième de point. Pour une part de logements : un logement. */
const tolerance = ({ subject, min, max }: Requirement, totalUnits: number) =>
  subject === "typology_share" && min === max ? 100 / totalUnits - 1e-6 : subject === "parking_per_unit" ? 1e-6 : 0.011;

export function checkRequirements(measured: Measured): RequirementCheck[] {
  const { site } = measured;
  const isOut = site !== null && site.overhang > 0.011;
  const inside: RequirementCheck[] = site
    ? [{
        requirement: INSIDE,
        label: "Terrain",
        expected: "bâtiments entièrement dessus",
        actual: isOut ? `dépassement de ${formatValue("height", site.overhang)}` : "Rien ne dépasse",
        state: isOut ? "broken" : "met",
        gap: isOut ? site.overhang : 0,
      }]
    : [];
  const reserved: RequirementCheck[] = site && measured.program.site!.keepOut.length > 0
    ? [{
        requirement: KEEP_OUT,
        label: "Zones à ne pas construire",
        expected: "aucun bâtiment dessus",
        actual: site.trespass.area > 0 ? `${formatValue("footprint_area", site.trespass.area)} sur ${site.trespass.labels.map((l) => `« ${l} »`).join(", ")}` : "Aucun bâtiment dessus",
        state: site.trespass.area > 0 ? "broken" : "met",
        gap: site.trespass.area,
      }]
    : [];
  return inside.concat(reserved, measured.program.requirements.map((requirement): RequirementCheck => {
    const base = { requirement, label: requirementLabel(requirement), expected: describeExpected(requirement) };
    const value = valueOf(requirement, measured);
    if ("missing" in value) return { ...base, actual: value.missing, state: "unknown", gap: 0 };
    const { min, max } = requirement;
    const gap = Math.max(0, min === null ? 0 : min - value.low, max === null ? 0 : value.high - max);
    const broken = gap > tolerance(requirement, measured.metrics.totalUnits);
    return { ...base, actual: value.text ?? formatValue(requirement.subject, value.low), state: broken ? "broken" : "met", gap: broken ? gap : 0 };
  }));
}

/** Les consignes que le second programme enfreint alors que le premier les respectait, ou les enfreignait moins. */
export function newBreaches(before: readonly RequirementCheck[], after: readonly RequirementCheck[]): RequirementCheck[] {
  const was = new Map(before.map((c) => [c.requirement.id, c]));
  return after.filter((c) => c.state === "broken" && c.gap > (was.get(c.requirement.id)?.gap ?? 0) + 0.011);
}

/** « Hauteur des bâtiments : 14,2 m, pour 12 m au plus (PLU zone UB) » */
export const describeBreach = ({ requirement, label, expected, actual }: RequirementCheck) =>
  requirement === INSIDE
    ? `Un bâtiment sortirait du terrain : ${actual}`
    : requirement === KEEP_OUT
      ? `Un bâtiment empiéterait sur une zone à ne pas construire : ${actual}`
      : `${label} : ${actual}, pour ${expected} (${describeSource(requirement.source, true)})`;
