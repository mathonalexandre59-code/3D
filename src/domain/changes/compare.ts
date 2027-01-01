import { z } from "zod";
import { layoutBuilding } from "../building";
import { savedPlanOf } from "../interior";
import { describeRequirement, measureProgram } from "../requirements";
import { LAYOUT_LABELS, polygonArea, sunlightOf } from "../site";
import type { ChangeRequest } from "./schema";
import {
  TYPOLOGIES,
  computeMetrics,
  floorLabel,
  formatArea,
  formatEuros,
  formatNumber,
  plural,
  type Program,
  type ProgramMetrics,
} from "../program";

export const comparisonRowSchema = z.object({
  key: z.string(),
  label: z.string(),
  unit: z.enum(["count", "area", "euro", "meters", "hours"]),
  before: z.number().nullable(),
  after: z.number().nullable(),
});
export type ComparisonRow = z.infer<typeof comparisonRowSchema>;

/** La façon d'écrire une valeur comparée. */
export const COMPARED_FORMATS: Record<ComparisonRow["unit"], (value: number) => string> = {
  count: formatNumber,
  area: formatArea,
  euro: formatEuros,
  meters: (value) => `${formatNumber(value)} m`,
  hours: (value) => `${formatNumber(value)} h`,
};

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
  // Le terrain n'apparaît que si l'un des programmes en a un.
  const sites = programs.map((p) => p.site && measureProgram(p).site);
  const suns = programs.map((p) => p.site && sunlightOf(p.site, measureProgram(p).layout));
  const onSite = (key: string, label: string, unit: ComparedValue["unit"], valueOf: (index: number) => number | null): ComparedValue => ({
    key, label, unit, values: programs.map((_, i) => valueOf(i)),
  });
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
    ...(sites.some((s) => s !== null)
      ? [
          onSite("buildings", "Bâtiments", "count", (i) => (programs[i].site ? measureProgram(programs[i]).layout.buildings.length : null)),
          onSite("height", "Hauteur", "meters", (i) => sites[i]?.height ?? null),
          onSite("footprint", "Emprise au sol", "area", (i) => sites[i]?.footprint ?? null),
          onSite("green", "Espaces verts", "area", (i) => sites[i]?.green ?? null),
          onSite("spaces", "Places de stationnement", "count", (i) => sites[i]?.spaces ?? null),
          onSite("sun", "Soleil le 21 décembre, par logement", "hours", (i) => suns[i]?.average ?? null),
          onSite("shaded", "Logements sans soleil le 21 décembre", "count", (i) => suns[i]?.none ?? null),
        ]
      : []),
  ];
}

export const isDifferent = ({ values }: ComparedValue) => values.some((v) => v !== values[0]);

/** Tableau « avant / après » entre deux programmes. */
export const comparePrograms = (before: Program, after: Program): ComparisonRow[] =>
  compareAll([before, after]).map(({ values, ...row }) => ({ ...row, before: values[0], after: values[1] }));

/** Les seules lignes qui diffèrent. */
export const changedRows = (before: Program, after: Program) =>
  comparePrograms(before, after).filter((row) => row.before !== row.after);

const SECONDARY = /^(?:floor-|average$|common$|plans$|height$|sun$|shaded$|footprint$|green$)/;
/** Ce qu'il faut lire pour décider, et le reste, à déplier : par niveau, moyennes, conséquences sur le terrain. */
export function sortRows(rows: readonly ComparisonRow[]): { main: ComparisonRow[]; detail: ComparisonRow[] } {
  const counts = new Set(rows.map((r) => r.key));
  // La surface moyenne d'un type ne compte que si elle est l'objet de la demande.
  const isMain = ({ key }: ComparisonRow) => !SECONDARY.test(key) && !(key.startsWith("area-") && TYPOLOGIES.some((t) => counts.has(t)));
  const main = rows.filter(isMain);
  return main.length > 0 ? { main, detail: rows.filter((r) => !isMain(r)) } : { main: [...rows], detail: [] };
}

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

/** « A103 redessiné d'après « Plan T3 » : 64,3 m² », un texte par plan qui change. */
function describeSurveys(before: Program, after: Program, labels: () => Map<string, string>): { parts: string[]; unitIds: Set<string> } {
  const parts: string[] = [];
  const unitIds = new Set<string>();
  const areas = new Map(after.units.map((u) => [u.id, u.area]));
  for (const { plan, unitIds: ids } of after.plans) {
    if (!plan.survey) continue;
    const changed = ids.filter((id) => JSON.stringify(savedPlanOf(before.plans, id)) !== JSON.stringify(plan));
    if (changed.length === 0) continue;
    changed.forEach((id) => unitIds.add(id));
    const was = savedPlanOf(before.plans, changed[0])?.survey;
    const names = changed.length <= 3 ? changed.map((id) => labels().get(id)).join(", ") : plural(changed.length, "logement");
    const what =
      was?.finished && plan.survey.finished
        ? `aménagement intérieur : ${names}`
        : !was
          ? `${names} ${changed.length > 1 ? "redessinés" : "redessiné"} d'après « ${plan.survey.document.name} »`
          : `relevé ${plan.survey.finished ? "terminé" : "mis à jour"} : ${names}`;
    parts.push(`${what} (${formatArea(areas.get(changed[0])!)})`);
  }
  // Un relevé abandonné : le logement retrouve la surface du programme.
  const dropped = before.plans.filter((p) => p.plan.survey).flatMap((p) => p.unitIds).filter((id) => areas.has(id) && !savedPlanOf(after.plans, id)?.survey);
  if (dropped.length > 0) {
    dropped.forEach((id) => unitIds.add(id));
    const names = dropped.length <= 3 ? dropped.map((id) => labels().get(id)).join(", ") : plural(dropped.length, "logement");
    parts.push(`relevé retiré : ${names} (${formatArea(areas.get(dropped[0])!)})`);
  }
  return { parts, unitIds };
}

function describeSite({ site: was }: Program, { site: is }: Program): string[] {
  if (JSON.stringify(was) === JSON.stringify(is)) return [];
  if (!is) return ["terrain retiré"];
  const area = formatArea(polygonArea(is.outline));
  if (!was) return [`terrain renseigné : ${area}`];
  const parts: string[] = [];
  const ground = (site: typeof is) => JSON.stringify({ ...site, kind: null, buildings: null });
  if (ground(was) !== ground(is)) parts.push(polygonArea(was.outline) === polygonArea(is.outline) ? "terrain modifié" : `terrain : ${area}`);
  if (JSON.stringify([was.kind, was.buildings]) !== JSON.stringify([is.kind, is.buildings])) {
    parts.push(was.kind === is.kind ? "bâtiments déplacés sur le terrain" : `implantation : ${LAYOUT_LABELS[is.kind].name.toLocaleLowerCase("fr")}`);
  }
  return parts;
}

function describeRequirements({ requirements: was }: Program, { requirements: is }: Program): string[] {
  if (JSON.stringify(was) === JSON.stringify(is)) return [];
  const [old, now] = [new Map(was.map((r) => [r.id, r])), new Map(is.map((r) => [r.id, r]))];
  const groups = [
    ["ajoutée", is.filter((r) => !old.has(r.id))],
    ["modifiée", is.filter((r) => old.has(r.id) && JSON.stringify(old.get(r.id)) !== JSON.stringify(r))],
    ["retirée", was.filter((r) => !now.has(r.id))],
  ] as const;
  return groups.flatMap(([word, list]) => {
    if (list.length === 0) return [];
    if (list.length > 2) return [`${list.length} consignes ${word}s`];
    return [`consigne${list.length > 1 ? "s" : ""} ${word}${list.length > 1 ? "s" : ""} : ${list.map((r) => `« ${describeRequirement(r)} »`).join(", ")}`];
  });
}

/** « A102 devient un T3 », « A102 retiré » : quand la demande ne vise que quelques logements précis. */
function describeChosen(before: Program, request: ChangeRequest): string | null {
  const labels = new Map(layoutBuilding(before).units.map((u) => [u.unitId, u.label]));
  const parts = request.operations.map((o) => {
    if (o.action === "add_units") return `${o.count} ${o.typology} en plus au ${floorLabel(o.floor)}`;
    if (o.action !== "change_units" || (o.change.type !== "remove" && o.change.type !== "typology") || o.unitIds.length > 3) return null;
    const names = o.unitIds.map((id) => labels.get(id) ?? "?").sort().join(", ");
    const several = o.unitIds.length > 1;
    return o.change.type === "remove" ? `${names} ${several ? "retirés" : "retiré"}` : `${names} ${several ? "deviennent des" : "devient un"} ${o.change.typology}`;
  });
  return parts.every((p) => p !== null) && parts.length <= 3 ? parts.join(", ") : null;
}

/**
 * Phrase enregistrée dans l'historique, par exemple « 5 T2 en moins, 5 T3 en plus ». La demande, si on
 * la donne, permet de nommer les logements qu'elle désigne.
 */
export function describeChange(before: Program, after: Program, request: ChangeRequest | null = null): string {
  const chosen = request && describeChosen(before, request);
  if (chosen) return chosen;
  const [a, b] = [computeMetrics(before), computeMetrics(after)];
  const parts: string[] = [];
  const previous = new Map(before.units.map((u) => [u.id, u]));
  let names: Map<string, string> | null = null;
  const labelsOf = () => (names ??= new Map(layoutBuilding(after).units.map((u) => [u.unitId, u.label])));
  /** Les numéros d'avant, que l'on connaît : ils suivent la place dans l'étage, et celle-ci change avec la surface. */
  const numbersBefore = () => new Map(layoutBuilding(before).units.map((u) => [u.unitId, u.label]));
  const surveys = describeSurveys(before, after, labelsOf);

  // Un logement dont l'aménagement change le type : « A104 : T2 transformé en T3 ».
  const converted = after.units.filter((u) => {
    const old = previous.get(u.id);
    return old && old.typology !== u.typology && (old.area === u.area || surveys.unitIds.has(u.id)) && savedPlanOf(after.plans, u.id) !== null;
  });
  const moves = new Map<string, string[]>();
  for (const u of converted) {
    const move = `${previous.get(u.id)!.typology} transformé en ${u.typology}`;
    moves.set(move, [...(moves.get(move) ?? []), u.id]);
  }
  for (const [move, ids] of moves) {
    parts.push(ids.length <= 3 ? `${ids.map((id) => labelsOf().get(id)).join(", ")} : ${move}` : `${ids.length} ${move.replace("transformé", "transformés")}`);
  }

  for (const t of TYPOLOGIES) {
    const own = converted.filter((u) => u.typology === t).length - converted.filter((u) => previous.get(u.id)!.typology === t).length;
    const difference = b.byTypology[t].count - a.byTypology[t].count - own;
    if (difference !== 0) {
      parts.push(`${Math.abs(difference)} ${t} en ${difference > 0 ? "plus" : "moins"}`);
    }
  }
  // Une moyenne qui ne bouge que par le nombre de logements n'est pas un changement de surface.
  const resized = new Set(
    after.units.flatMap((u) => {
      const old = previous.get(u.id);
      // Un logement redessiné a sa propre phrase : sa surface n'est pas celle de son type.
      return old?.typology === u.typology && old.area !== u.area && !surveys.unitIds.has(u.id) ? [u.typology] : [];
    }),
  );
  for (const t of TYPOLOGIES) {
    const [from, to] = [a.byTypology[t].averageArea, b.byTypology[t].averageArea];
    // Seuls quelques logements changent de surface : on dit lesquels, pas la moyenne de leur type.
    const own = after.units.filter((u) => previous.get(u.id)?.typology === t && u.typology === t && previous.get(u.id)!.area !== u.area && !surveys.unitIds.has(u.id));
    if (own.length > 0 && own.length < b.byTypology[t].count && new Set(own.map((u) => u.area)).size === 1) {
      const names = own.length <= 3 ? own.map((u) => numbersBefore().get(u.id)).sort().join(", ") : `${own.length} ${t}`;
      const was = new Set(own.map((u) => previous.get(u.id)!.area));
      parts.push(`${names} : ${was.size === 1 ? `de ${formatArea([...was][0])} à ` : ""}${formatArea(own[0].area)}`);
      continue;
    }
    if (from !== null && to !== null && from !== to && resized.has(t)) {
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
  parts.push(...surveys.parts);
  const arranged = unitChanges(before, after).arranged.filter((id) => !surveys.unitIds.has(id));
  if (arranged.length > 0) {
    const labels = [...labelsOf()].filter(([id]) => arranged.includes(id)).map(([, label]) => label);
    const back = arranged.every((id) => savedPlanOf(after.plans, id) === null);
    const what = back ? "retour au plan de départ" : "aménagement intérieur";
    parts.push(labels.length <= 3 ? `${what} : ${labels.join(", ")}` : `${what} de ${labels.length} logements`);
  }
  if (JSON.stringify(before.design) !== JSON.stringify(after.design)) parts.push("règles de conception mises à jour");
  parts.push(...describeSite(before, after), ...describeRequirements(before, after));
  if (parts.length === 0) {
    const { moved } = unitChanges(before, after);
    const floors = new Set(after.units.filter((u) => moved.includes(u.id)).map((u) => u.floor));
    const old = moved.length <= 3 && floors.size === 1 ? [...numbersBefore()].filter(([id]) => moved.includes(id)).map(([, label]) => label) : [];
    parts.push(old.length > 0 ? `${old.join(", ")} ${old.length > 1 ? "déplacés" : "déplacé"} au ${floorLabel([...floors][0])}` : "nouvelle répartition par niveau");
  }
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
