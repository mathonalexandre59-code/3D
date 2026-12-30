import { z } from "zod";
import { layoutBuilding } from "../building";
import { savedPlanOf } from "../interior";
import {
  TYPOLOGIES,
  computeMetrics,
  floorLabel,
  formatArea,
  formatEuros,
  plural,
  type Program,
  type ProgramMetrics,
} from "../program";

export const comparisonRowSchema = z.object({
  key: z.string(),
  label: z.string(),
  unit: z.enum(["count", "area", "euro"]),
  before: z.number().nullable(),
  after: z.number().nullable(),
});
export type ComparisonRow = z.infer<typeof comparisonRowSchema>;

/** Une donnée, et sa valeur dans chacun des programmes comparés. */
export interface ComparedValue {
  key: string;
  label: string;
  unit: ComparisonRow["unit"];
  values: (number | null)[];
}

/** Compare autant de programmes que l'on veut. Tous les chiffres viennent de `computeMetrics`. */
export function compareAll(programs: readonly Program[]): ComparedValue[] {
  const all = programs.map(computeMetrics);
  const row = (
    key: string,
    label: string,
    unit: ComparedValue["unit"],
    valueOf: (metrics: ProgramMetrics) => number | null,
  ): ComparedValue => ({ key, label, unit, values: all.map(valueOf) });
  const floors = Math.max(...all.map((m) => m.floorCount));
  return [
    ...TYPOLOGIES.map((t) => row(t, t, "count", (m) => m.byTypology[t].count)),
    row("total", "Logements", "count", (m) => m.totalUnits),
    row("area", "Surface habitable", "area", (m) => m.habitableArea),
    row("average", "Surface moyenne", "area", (m) => m.averageUnitArea),
    ...TYPOLOGIES.map((t) => row(`area-${t}`, `Surface moyenne des ${t}`, "area", (m) => m.byTypology[t].averageArea)),
    row("floors", "Niveaux", "count", (m) => m.floorCount),
    ...Array.from({ length: floors }, (_, i) =>
      row(`floor-${i}`, `Logements ${floorLabel(i)}`, "count", (m) => m.byFloor[i]?.unitCount ?? null),
    ),
    row("plans", "Logements aménagés", "count", (m) => m.arrangedUnits),
    row("common", "Parties communes", "area", (m) => m.commonArea),
    row("price", "Prix au m² habitable", "euro", (m) => m.pricePerSqm),
    row("amount", "Montant estimatif", "euro", (m) => m.estimatedAmount),
    row("budget", "Budget prévisionnel", "euro", (m) => m.budget),
  ];
}

export const isDifferent = ({ values }: ComparedValue) => values.some((v) => v !== values[0]);

/** Tableau « avant / après » entre deux programmes. */
export const comparePrograms = (before: Program, after: Program): ComparisonRow[] =>
  compareAll([before, after]).map(({ values, ...row }) => ({ ...row, before: values[0], after: values[1] }));

/** Les seules lignes qui diffèrent. */
export const changedRows = (before: Program, after: Program) =>
  comparePrograms(before, after).filter((row) => row.before !== row.after);

/** Ce que devient chaque logement entre deux programmes, d'après son identifiant. */
export interface UnitChanges {
  added: string[];
  removed: string[];
  /** Typologie ou surface différente. */
  changed: string[];
  /** Même logement, à un autre niveau. */
  moved: string[];
  /** Même logement, dont seul l'intérieur est différent. */
  arranged: string[];
}

export function unitChanges(before: Program, after: Program): UnitChanges {
  const previous = new Map(before.units.map((u) => [u.id, u]));
  const next = new Set(after.units.map((u) => u.id));
  const result: UnitChanges = {
    added: [],
    removed: before.units.filter((u) => !next.has(u.id)).map((u) => u.id),
    changed: [],
    moved: [],
    arranged: [],
  };
  const samePlan = (id: string) =>
    before.plans === after.plans || JSON.stringify(savedPlanOf(before.plans, id)) === JSON.stringify(savedPlanOf(after.plans, id));
  for (const unit of after.units) {
    const old = previous.get(unit.id);
    if (!old) result.added.push(unit.id);
    else if (old.typology !== unit.typology || old.area !== unit.area) result.changed.push(unit.id);
    else if (old.floor !== unit.floor) result.moved.push(unit.id);
    else if (!samePlan(unit.id)) result.arranged.push(unit.id);
  }
  return result;
}

/** « 5 modifiés, 3 déplacés », ou `null` si aucun logement ne change. */
export function describeUnitChanges({ added, removed, changed, moved, arranged }: UnitChanges): string | null {
  const parts = [
    [changed, "modifié"],
    [added, "ajouté"],
    [removed, "retiré"],
    [moved, "déplacé"],
    [arranged, "réaménagé"],
  ] as const;
  return parts.filter(([ids]) => ids.length > 0).map(([ids, word]) => plural(ids.length, word)).join(", ") || null;
}

/** Phrase enregistrée dans l'historique, par exemple « 5 T2 en moins, 5 T3 en plus ». */
export function describeChange(before: Program, after: Program): string {
  const [a, b] = [computeMetrics(before), computeMetrics(after)];
  const parts: string[] = [];
  for (const t of TYPOLOGIES) {
    const difference = b.byTypology[t].count - a.byTypology[t].count;
    if (difference !== 0) {
      parts.push(`${Math.abs(difference)} ${t} en ${difference > 0 ? "plus" : "moins"}`);
    }
  }
  for (const t of TYPOLOGIES) {
    const [from, to] = [a.byTypology[t].averageArea, b.byTypology[t].averageArea];
    if (from !== null && to !== null && from !== to) {
      parts.push(`${t} de ${formatArea(from)} à ${formatArea(to)}`);
    }
  }
  if (a.floorCount !== b.floorCount) parts.push(`${plural(b.floorCount, "niveau", "niveaux")} au lieu de ${a.floorCount}`);
  const figures = [
    ["prix au m²", before.pricePerSqm, after.pricePerSqm, formatEuros],
    ["budget", before.budget, after.budget, formatEuros],
    ["parties communes", before.commonArea, after.commonArea, formatArea],
  ] as const;
  for (const [label, from, to, format] of figures) {
    if (from !== to) parts.push(`${label} : ${to === null ? "non renseigné" : format(to)}`);
  }
  if (before.lockedTotalUnits !== after.lockedTotalUnits) {
    parts.push(
      after.lockedTotalUnits === null
        ? "total de logements libéré"
        : `total fixé à ${plural(after.lockedTotalUnits, "logement")}`,
    );
  }
  const { arranged } = unitChanges(before, after);
  if (arranged.length > 0) {
    const labels = layoutBuilding(after).units.filter((u) => arranged.includes(u.unitId)).map((u) => u.label);
    const back = arranged.every((id) => savedPlanOf(after.plans, id) === null);
    const what = back ? "retour au plan de départ" : "aménagement intérieur";
    parts.push(labels.length <= 3 ? `${what} : ${labels.join(", ")}` : `${what} de ${labels.length} logements`);
  }
  if (parts.length === 0) parts.push("nouvelle répartition par niveau");
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
