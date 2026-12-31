import type { BuildingLayout } from "../building";
import type { Program } from "../program";
import { floorPages, floorPlans, type FloorPlan } from "./floors";
import { unitExamples, type UnitExample } from "./units";

/*
 * Les planches d'un document à remettre à un client : lesquelles, dans quel ordre, à quelle échelle.
 * Rien n'est dessiné ici, et aucun chiffre n'est recalculé : les planches lisent les mêmes mesures
 * que les écrans (`computeMetrics`, `measureProgram`, `roomsOf`).
 */
export * from "./floors";
export * from "./labels";
export * from "./scale";
export * from "./units";

/** Les parties que l'on peut retirer du document d'un projet. */
export const SECTIONS = ["site", "floors", "units"] as const;
export type Section = (typeof SECTIONS)[number];

export type Sheet =
  | { kind: "summary" }
  | { kind: "site" }
  | { kind: "floors"; plans: FloorPlan[]; scale: number }
  | { kind: "unit"; example: UnitExample };

export function projectSheets(program: Program, layout: BuildingLayout, left: ReadonlySet<Section> = new Set()): Sheet[] {
  const { scale, pages } = floorPages(floorPlans(program, layout));
  return [
    { kind: "summary" },
    ...(program.site && !left.has("site") ? [{ kind: "site" as const }] : []),
    ...(left.has("floors") ? [] : pages.map((plans) => ({ kind: "floors" as const, plans, scale }))),
    ...(left.has("units") ? [] : unitExamples(program, layout).map((example) => ({ kind: "unit" as const, example }))),
  ];
}

/** La planche d'un seul logement. */
export function unitSheet(program: Pick<Program, "plans">, layout: BuildingLayout, unitId: string): Extract<Sheet, { kind: "unit" }> | null {
  const unit = layout.units.find((u) => u.unitId === unitId);
  if (!unit) return null;
  const planOf = (id: string) => program.plans.findIndex((p) => p.unitIds.includes(id));
  const plan = planOf(unitId);
  const same = layout.units.filter((u) => u.typology === unit.typology && u.area === unit.area && planOf(u.unitId) === plan);
  return { kind: "unit", example: { unitId, typology: unit.typology, labels: [unit.label, ...same.filter((u) => u !== unit).map((u) => u.label)], isArranged: plan >= 0 } };
}

/** « Résidence des Lilas, logement A102.pdf », sans les signes qu'un ordinateur refuse dans un nom de fichier. */
export const fileName = (parts: readonly string[]) =>
  `${parts.join(", ").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120)}.pdf`;
