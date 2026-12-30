import { GEOMETRY, heightOf, layoutBuilding, levelsUnder, type BuildingLayout } from "../building";
import { DEFAULT_AREAS, LIMITS, TYPOLOGIES, buildProgram, byTypology, computeMetrics, plural, type ByTypology, type Program } from "../program";
import { checkRequirements, findRequirement, type Requirement, type RequirementCheck, type Subject } from "../requirements";
import {
  LAYOUT_LABELS,
  add,
  buildingQuads,
  direction,
  measureBuildings,
  measureSite,
  roundPoint,
  slotFinder,
  sunlightOf,
  type Clearances,
  type LayoutKind,
  type Placement,
  type Site,
  type SiteMeasure,
  type Slot,
  type Sunlight,
} from "../site";

/**
 * L'étude de faisabilité : ce que l'on peut construire sur un terrain, avec les consignes du projet.
 *
 * Pour chaque parti d'implantation, le moteur cherche les emplacements libres, puis le plus grand
 * programme qui respecte TOUTES les consignes, hypothèses comprises. Chaque solution est réellement
 * posée et mesurée (bâtiments, places, voies, espaces verts) : aucun ratio de constructibilité.
 */
export interface StudyOption {
  kind: Exclude<LayoutKind, "custom">;
  title: string;
  floorCount: number;
  totalUnits: number;
  buildings: Placement[];
  habitableArea: number;
  measure: SiteMeasure;
  sunlight: Sunlight | null;
}
export interface Study {
  options: StudyOption[];
  /** Ce qui a manqué ou limité l'étude, en clair. */
  notes: string[];
}

const KINDS = ["street", "corner", "parallel", "blocks", "perpendicular", "back"] as const;
/** Pour proposer des solutions vraiment différentes, on prend d'abord une solution par famille. */
const FAMILY: Record<(typeof KINDS)[number], number> = { street: 0, back: 0, perpendicular: 0, corner: 1, parallel: 1, blocks: 2 };
/** Sans hauteur ni nombre de niveaux, l'étude ne monte pas plus haut. C'est annoncé. */
const DEFAULT_FLOORS = 4;

const value = (list: readonly Requirement[], subject: Subject, side: "min" | "max") => findRequirement(list, subject)?.[side] ?? null;

/** Les distances imposées à une hauteur donnée. */
export function clearancesFor(requirements: readonly Requirement[], height: number): Clearances {
  return {
    street: value(requirements, "street_setback", "min") ?? 0,
    boundary: Math.max(value(requirements, "boundary_setback", "min") ?? 0, (value(requirements, "boundary_height", "min") ?? 0) * height),
    gap: Math.max(value(requirements, "building_gap", "min") ?? 0, 3),
  };
}

/** Garde les proportions d'un programme pour un autre nombre de logements. */
export function scaleMix(mix: ByTypology<number>, total: number): ByTypology<number> {
  const whole = TYPOLOGIES.reduce((n, t) => n + mix[t], 0);
  const exact = byTypology((t) => (mix[t] / whole) * total);
  const result = byTypology((t) => Math.floor(exact[t] + 1e-9));
  const missing = total - TYPOLOGIES.reduce((n, t) => n + result[t], 0);
  [...TYPOLOGIES].sort((a, b) => (exact[b] % 1) - (exact[a] % 1) || mix[b] - mix[a]).slice(0, missing).forEach((t) => (result[t] += 1));
  return result;
}

export function studySite(program: Program, count = 3): Study {
  const { site, requirements } = program;
  if (!site) return { options: [], notes: ["Renseignez d'abord le terrain."] };
  const metrics = computeMetrics(program);
  const mix = byTypology((t) => metrics.byTypology[t].count);
  const areas = byTypology((t) => metrics.byTypology[t].averageArea ?? DEFAULT_AREAS[t]);
  const averageWidth = metrics.habitableArea / metrics.totalUnits / GEOMETRY.unitDepth;
  const notes: string[] = [];

  // ───────────── Ce que demandent les consignes ─────────────
  const maxHeight = value(requirements, "height", "max");
  const maxFloors = value(requirements, "floors", "max");
  const top = Math.min(maxFloors ?? LIMITS.maxFloors, maxHeight === null ? LIMITS.maxFloors : levelsUnder(maxHeight), maxFloors === null && maxHeight === null ? DEFAULT_FLOORS : LIMITS.maxFloors);
  if (maxFloors === null && maxHeight === null) notes.push(`Ni hauteur ni nombre de niveaux maximal : l'étude s'arrête à R+${DEFAULT_FLOORS - 1}. Ajoutez cette consigne pour aller plus loin.`);
  if (top < 1) return { options: [], notes: ["La hauteur maximale ne permet pas de construire un niveau : vérifiez cette consigne."] };
  const lowest = Math.max(1, value(requirements, "floors", "min") ?? 1);
  const maxUnits = Math.min(program.lockedTotalUnits ?? LIMITS.maxUnits, value(requirements, "units", "max") ?? LIMITS.maxUnits, LIMITS.maxUnits);
  const wanted = program.lockedTotalUnits ?? value(requirements, "units", "min") ?? value(requirements, "units", "max");

  // ───────────── Une solution ─────────────
  interface Trial {
    program: Program;
    buildings: Placement[];
    layout: BuildingLayout;
    fits: boolean;
  }
  /** Nombre de logements par niveau qui tient environ sur cette longueur. */
  const capacity = (length: number) => {
    const n = (cages: number) => Math.floor((2 * length - cages * GEOMETRY.coreWidth) / averageWidth);
    const cages = Math.max(1, Math.ceil(n(1) / GEOMETRY.maxUnitsPerLanding));
    return Math.max(0, n(cages));
  };
  /** `align` : au milieu de la place disponible, ou à l'une de ses extrémités, pour garder une réserve d'un seul tenant. */
  const setup = (slots: readonly Slot[], floorCount: number, totalUnits: number, align: -1 | 0 | 1 = 0): Trial => {
    const capacities = slots.map((s) => Math.max(1, capacity(s.length)));
    const whole = capacities.reduce((a, b) => a + b, 0);
    const buildings = slots.map((s, i): Placement => ({ ...roundPoint(s.center), angle: s.angle, share: Math.round((capacities[i] / whole) * 1000) / 1000 }));
    const sample = buildProgram({ floorCount, mix: scaleMix(mix, totalUnits), areas }, counter());
    const layout = layoutBuilding({ ...sample, site: { ...site, buildings } });
    const fits = layout.buildings.length === slots.length && layout.buildings.every((b) => b.width <= slots[b.index].length + 0.01);
    if (fits && align !== 0) {
      for (const b of layout.buildings) {
        const along = direction(b.angle);
        const { x, y } = roundPoint(add({ x: b.x, y: b.z }, along, (align * (slots[b.index].length - b.width)) / 2));
        Object.assign(buildings[b.index], { x, y });
        Object.assign(b, { x, z: y });
      }
    }
    return { program: { ...sample, requirements, site: { ...site, buildings } }, buildings, layout, fits };
  };
  const breaches = (trial: Trial, measure: SiteMeasure): RequirementCheck[] =>
    checkRequirements({ program: trial.program, metrics: computeMetrics(trial.program), layout: trial.layout, site: measure }).filter(
      // Le nombre de logements est l'inconnue ; la répartition est celle du programme.
      (c) => c.state === "broken" && !["units", "typology_units", "typology_share", "typology_area", "habitable_area"].includes(c.requirement.subject),
    );

  /** Le plus grand programme possible à cette hauteur, sans dépasser `limit`. */
  const largest = (kind: StudyOption["kind"], floorCount: number, limit: number): StudyOption | null => {
    const height = floorCount * GEOMETRY.floorHeight + GEOMETRY.parapet;
    const slots = slotsAt(kind, height);
    if (!slots) return null;
    const perFloor = slots.reduce((n, s) => n + capacity(s.length), 0);
    let high = Math.min(limit, perFloor * floorCount);
    const least = Math.max(floorCount, slots.length * floorCount);
    // La longueur d'abord : elle ne demande que de poser les logements.
    let trial: Trial | null = null;
    for (; high >= least; high -= high > 3 * floorCount && high % floorCount === 0 ? Math.ceil(floorCount / 2) : 1) {
      trial = setup(slots, floorCount, high);
      if (trial.fits) break;
    }
    if (!trial?.fits) return null;
    const share = value(requirements, "footprint_share", "max");
    const maxFootprint = Math.min(share === null ? Infinity : (share / 100) * measureBuildings(site, trial.layout).area, value(requirements, "footprint_area", "max") ?? Infinity);
    const footprint = measureBuildings(site, trial.layout).footprint;
    if (footprint > maxFootprint) high = Math.max(least, Math.min(high, Math.ceil((high * maxFootprint) / footprint) + 1));

    // Puis tout le reste, places et espaces verts compris, par dichotomie.
    const attempt = (units: number) => {
      for (const align of slots.length === 1 ? ([0, -1, 1] as const) : ([0] as const)) {
        const t = setup(slots, floorCount, units, align);
        if (!t.fits) return null;
        const measure = measureSite(t.program, t.program.site!, t.layout, true);
        if (breaches(t, measure).length === 0) return { t, measure };
        // Moins de cinq mètres de jeu : déplacer le bâtiment ne change rien.
        if (slots[0].length - t.layout.buildings[0].width < 5) return null;
      }
      return null;
    };
    let found = attempt(high);
    if (!found) {
      let [low, up] = [least, high - 1];
      while (low <= up) {
        const middle = Math.ceil((low + up) / 2);
        const result = attempt(middle);
        if (result) {
          found = result;
          low = middle + 1;
        } else up = middle - 1;
      }
    }
    if (!found) return null;
    const { t, measure } = found;
    return {
      kind,
      title: LAYOUT_LABELS[kind].name,
      floorCount,
      totalUnits: t.program.units.length,
      buildings: t.buildings,
      habitableArea: computeMetrics(t.program).habitableArea,
      measure,
      sunlight: null,
    };
  };

  const depends = value(requirements, "boundary_height", "min") !== null;
  const finders = new Map<number, ReturnType<typeof slotFinder>>();
  const cached = new Map<string, Slot[] | null>();
  /** Sans règle liée à la hauteur, les emplacements sont les mêmes à tous les niveaux. */
  const slotsAt = (kind: StudyOption["kind"], height: number) => {
    const key = depends ? height : 0;
    if (!finders.has(key)) finders.set(key, slotFinder(site, clearancesFor(requirements, height)));
    const id = `${kind}-${key}`;
    if (!cached.has(id)) cached.set(id, finders.get(key)!.slots(kind));
    return cached.get(id)!;
  };

  // ───────────── Toutes les solutions ─────────────
  const found: StudyOption[] = [];
  for (const kind of KINDS) {
    const limit = Math.min(maxUnits, wanted ?? maxUnits);
    let best: StudyOption | null = null;
    // Une règle « H/2 » peut rendre un bâtiment plus bas plus grand au total : on compare les hauteurs.
    for (let floors = top; floors >= lowest; floors--) {
      const option = largest(kind, floors, limit);
      if (option && (!best || option.totalUnits > best.totalUnits)) best = option;
      if (best && !depends) break;
      if (best && option && option.totalUnits < best.totalUnits * 0.8) break;
    }
    // L'objectif est atteint : inutile de monter plus haut que nécessaire.
    if (best && best.totalUnits >= limit) {
      const reached = best;
      for (let floors = Math.max(lowest, Math.ceil(reached.floorCount / 2)); floors < reached.floorCount; floors++) {
        const option = largest(kind, floors, limit);
        if (option && option.totalUnits >= limit) {
          best = option;
          break;
        }
      }
    }
    if (best) found.push(best);
  }
  if (found.length === 0) {
    return { options: [], notes: ["Aucune implantation ne respecte toutes vos consignes sur ce terrain. Vérifiez les retraits, la hauteur et le stationnement, ou réduisez les logements."] };
  }

  const ranked = [...found].sort((a, b) => b.totalUnits - a.totalUnits || a.floorCount - b.floorCount || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const chosen: StudyOption[] = [];
  for (const option of ranked) if (chosen.length < count && !chosen.some((o) => FAMILY[o.kind] === FAMILY[option.kind])) chosen.push(option);
  for (const option of ranked) if (chosen.length < count && !chosen.includes(option)) chosen.push(option);
  chosen.sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
  if (chosen.length < count) {
    notes.push(`${plural(chosen.length, "implantation")} sur les ${count} demandées : les autres formes ne tiennent pas sur ce terrain avec vos consignes.`);
  }
  if (wanted !== null && chosen[0].totalUnits < wanted) {
    notes.push(`L'objectif de ${plural(wanted, "logement")} n'est pas atteint : ${chosen[0].totalUnits} au plus avec ces consignes.`);
  }
  if (site.assumedShape) notes.push("La forme du terrain est supposée : un rectangle de la surface indiquée. Dessinez le vrai contour pour une étude plus juste.");
  if (site.north === null) notes.push("L'orientation du terrain n'est pas indiquée : l'ensoleillement n'est pas comparé.");
  const missing = missingRules(requirements);
  if (missing.length > 0) notes.push(`Non renseigné, donc non limité : ${missing.join(", ")}.`);

  return {
    options: chosen.map((option) => {
      const placed: Site = { ...site, buildings: option.buildings };
      const sample = { ...buildProgram({ floorCount: option.floorCount, mix: scaleMix(mix, option.totalUnits), areas }, counter()), requirements };
      const layout = layoutBuilding({ ...sample, site: placed });
      return { ...option, measure: measureSite(sample, placed, layout), sunlight: sunlightOf(placed, layout) };
    }),
    notes,
  };
}

/**
 * Un bâtiment qui s'allonge peut mordre sur un retrait. On cherche alors, tout près, une place où
 * il tient ; l'angle et les autres bâtiments ne changent pas. `null` : il n'y en a pas.
 */
export function settleBuildings(program: Program, layout: BuildingLayout): Placement[] | null {
  const site = program.site!;
  const height = Math.max(...layout.buildings.map((b) => heightOf(b.levels)));
  const { isFree } = slotFinder(site, clearancesFor(program.requirements, height));
  const buildings = site.buildings.map((b) => ({ ...b }));
  const quads = new Map(buildingQuads(layout).map(({ building, quads }) => [building.index, quads]));
  const shifted = (index: number, dx: number, dy: number) => quads.get(index)!.map((quad) => quad.map((p) => ({ x: p.x + dx, y: p.y + dy })));
  const offsets = Array.from({ length: 41 }, (_, i) => i - 20).flatMap((s) => Array.from({ length: 41 }, (_, j) => [s, j - 20] as const));
  offsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const { index, angle } of layout.buildings) {
    const others = [...quads].filter(([i]) => i !== index).flatMap(([, list]) => list);
    const [u, v] = [direction(angle), direction(angle + 90)];
    const place = offsets
      .map(([s, t]) => [u.x * s + v.x * t, u.y * s + v.y * t] as const)
      .find(([dx, dy]) => shifted(index, dx, dy).every((quad) => isFree(quad, others)));
    if (!place) return null;
    quads.set(index, shifted(index, ...place));
    Object.assign(buildings[index], roundPoint({ x: buildings[index].x + place[0], y: buildings[index].y + place[1] }));
  }
  return buildings;
}

const counter = () => {
  let n = 0;
  return () => `u${++n}`;
};

/** Les règles d'urbanisme courantes qui n'ont pas été données. */
export function missingRules(requirements: readonly Requirement[]): string[] {
  const has = (...subjects: Subject[]) => subjects.some((s) => findRequirement(requirements, s));
  return [
    has("height", "floors") ? "" : "hauteur maximale",
    has("footprint_share", "footprint_area") ? "" : "emprise au sol",
    has("green_share") ? "" : "espaces verts",
    has("street_setback") ? "" : "retrait par rapport à la rue",
    has("boundary_setback", "boundary_height") ? "" : "retrait par rapport aux limites",
    has("parking_per_unit", "parking_spaces") ? "" : "stationnement",
  ].filter(Boolean);
}
