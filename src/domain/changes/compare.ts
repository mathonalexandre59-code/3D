import { z } from "zod";
import {
  TYPOLOGIES,
  computeMetrics,
  floorLabel,
  formatArea,
  plural,
  type Program,
} from "../program";

export const comparisonRowSchema = z.object({
  key: z.string(),
  label: z.string(),
  unit: z.enum(["count", "area", "euro"]),
  before: z.number().nullable(),
  after: z.number().nullable(),
});
export type ComparisonRow = z.infer<typeof comparisonRowSchema>;

/** Tableau « avant / après » entre deux programmes. Servira aussi à comparer des scénarios. */
export function comparePrograms(before: Program, after: Program): ComparisonRow[] {
  const [a, b] = [computeMetrics(before), computeMetrics(after)];
  const floors = Math.max(a.floorCount, b.floorCount);
  return [
    ...TYPOLOGIES.map((t): ComparisonRow => ({
      key: t,
      label: t,
      unit: "count",
      before: a.byTypology[t].count,
      after: b.byTypology[t].count,
    })),
    { key: "total", label: "Logements", unit: "count", before: a.totalUnits, after: b.totalUnits },
    { key: "area", label: "Surface habitable", unit: "area", before: a.habitableArea, after: b.habitableArea },
    { key: "average", label: "Surface moyenne", unit: "area", before: a.averageUnitArea, after: b.averageUnitArea },
    ...TYPOLOGIES.map((t): ComparisonRow => ({
      key: `area-${t}`,
      label: `Surface moyenne des ${t}`,
      unit: "area",
      before: a.byTypology[t].averageArea,
      after: b.byTypology[t].averageArea,
    })),
    { key: "floors", label: "Niveaux", unit: "count", before: a.floorCount, after: b.floorCount },
    ...Array.from({ length: floors }, (_, i): ComparisonRow => ({
      key: `floor-${i}`,
      label: `Logements ${floorLabel(i)}`,
      unit: "count",
      before: a.byFloor[i]?.unitCount ?? null,
      after: b.byFloor[i]?.unitCount ?? null,
    })),
    { key: "amount", label: "Montant estimatif", unit: "euro", before: a.estimatedAmount, after: b.estimatedAmount },
  ];
}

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
}

export function unitChanges(before: Program, after: Program): UnitChanges {
  const previous = new Map(before.units.map((u) => [u.id, u]));
  const next = new Set(after.units.map((u) => u.id));
  const result: UnitChanges = {
    added: [],
    removed: before.units.filter((u) => !next.has(u.id)).map((u) => u.id),
    changed: [],
    moved: [],
  };
  for (const unit of after.units) {
    const old = previous.get(unit.id);
    if (!old) result.added.push(unit.id);
    else if (old.typology !== unit.typology || old.area !== unit.area) result.changed.push(unit.id);
    else if (old.floor !== unit.floor) result.moved.push(unit.id);
  }
  return result;
}

/** « 5 modifiés, 3 déplacés », ou `null` si aucun logement ne change. */
export function describeUnitChanges({ added, removed, changed, moved }: UnitChanges): string | null {
  const parts = [
    [changed, "modifié"],
    [added, "ajouté"],
    [removed, "retiré"],
    [moved, "déplacé"],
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
  if (before.lockedTotalUnits !== after.lockedTotalUnits) {
    parts.push(
      after.lockedTotalUnits === null
        ? "total de logements libéré"
        : `total fixé à ${plural(after.lockedTotalUnits, "logement")}`,
    );
  }
  if (parts.length === 0) parts.push("nouvelle répartition par niveau");
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
