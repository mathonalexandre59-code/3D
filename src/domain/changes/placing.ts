import { heightOf, type BuildingLayout } from "../building";
import { TYPOLOGIES, byTypology, type ByTypology, type Program } from "../program";
import { findRequirement, type Requirement, type Subject } from "../requirements";
import { buildingQuads, direction, roundPoint, slotFinder, type Clearances, type Placement } from "../site";

/** La borne d'une consigne, si elle existe. */
export const value = (list: readonly Requirement[], subject: Subject, side: "min" | "max") => findRequirement(list, subject)?.[side] ?? null;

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
