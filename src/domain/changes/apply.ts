import {
  DEFAULT_AREAS,
  LIMITS,
  TYPOLOGIES,
  byTypology,
  computeMetrics,
  distributeByFloor,
  formatArea,
  formatEuros,
  floorLabel,
  formatNumber,
  plural,
  programSchema,
  roundTo2,
  type ByTypology,
  type Program,
  type Typology,
  type Unit,
} from "../program";
import { layoutBuilding } from "../building";
import { newBlocking, ruleTitle } from "../design";
import { interiorOf, isSurveyed, MAX_PLANS, measuredArea, planProblem, type SavedPlan, type UnitInterior } from "../interior";
import { INSIDE, KEEP_OUT, checkRequirements, describeBreach, measureProgram, newBreaches, type RequirementCheck, type Subject } from "../requirements";
import type { ChangeRequest, Operation } from "./schema";
import type { Site } from "../site";
import { scaleMix, settleBuildings } from "./placing";

export type ProblemCode =
  | "not_enough_units"
  | "missing_typology"
  | "total_changed"
  | "total_locked"
  | "limit"
  | "invalid_plan"
  | "blocked"
  | "requirement"
  | "no_change";

export type ChangeResult =
  | {
      ok: true;
      program: Program;
      /** Hypothèses prises par le moteur, à montrer à l'utilisateur. */
      notes: string[];
    }
  | { ok: false; code: ProblemCode; message: string };

const FIGURES = {
  price_per_sqm: { field: "pricePerSqm", max: LIMITS.maxPricePerSqm, format: formatEuros },
  budget: { field: "budget", max: LIMITS.maxBudget, format: formatEuros },
  common_area: { field: "commonArea", max: LIMITS.maxCommonArea, format: formatArea },
} as const;

const sum = (counts: ByTypology<number>) => TYPOLOGIES.reduce((n, t) => n + counts[t], 0);
const refuse = (code: ProblemCode, message: string): ChangeResult => ({ ok: false, code, message });

function find<A extends Operation["action"]>(request: ChangeRequest, action: A) {
  type Match = Extract<Operation, { action: A }>;
  return request.operations.filter((o): o is Match => o.action === action);
}

/**
 * Applique des modifications étage par étage, en touchant le moins de logements
 * possible. Utilisé quand l'utilisateur n'a pas demandé de nouvelle répartition.
 */
function adjustFloors(
  current: ByTypology<number>[],
  changes: ByTypology<number>,
  /** Par niveau, les logements relevés sur un plan importé : on les retire en dernier. */
  precious: ByTypology<number>[],
): ByTypology<number>[] {
  const floors = current.map((counts) => ({ ...counts }));
  /** Combien de logements de ce type on peut prendre à ce niveau. Très bas s'il n'y en a aucun. */
  const spare = (counts: ByTypology<number>, index: number, type: Typology) => (counts[type] === 0 ? -LIMITS.maxUnits : counts[type] - precious[index][type]);
  const expand = (sign: 1 | -1) =>
    TYPOLOGIES.flatMap((t) => Array.from({ length: Math.max(0, sign * changes[t]) }, () => t));
  const removed = expand(-1);
  const added = expand(1);

  /** Choisit l'étage dont le score est le plus grand ; à égalité, le premier de la liste. */
  const best = (score: (floor: ByTypology<number>, index: number) => number[]) =>
    floors.reduce((winner, _, index) => {
      const [a, b] = [score(floors[index], index), score(floors[winner], winner)];
      const difference = a.map((value, i) => value - b[i]).find((d) => d !== 0) ?? 0;
      return difference > 0 ? index : winner;
    }, 0);

  const replacements = Math.min(removed.length, added.length);
  for (let i = 0; i < replacements; i++) {
    const [from, to] = [removed[i], added[i]];
    const floor = best((counts, index) => [spare(counts, index, from), -counts[to]]);
    floors[floor][from] -= 1;
    floors[floor][to] += 1;
  }
  for (const type of removed.slice(replacements)) {
    floors[best((counts, index) => [spare(counts, index, type), sum(counts)])][type] -= 1;
  }
  for (const type of added.slice(replacements)) {
    // Le rez-de-chaussée est servi en dernier, comme à la création du projet.
    floors[best((counts, index) => [-sum(counts), index === 0 ? 0 : 1, -counts[type]])][type] += 1;
  }
  return floors;
}

/**
 * Passe des logements existants à la répartition voulue en conservant leur
 * identité : un T2 transformé en T3 reste « le même logement ». On saura ainsi
 * montrer ce qui a changé.
 */
function rebuildUnits(
  units: readonly Unit[],
  target: ByTypology<number>[],
  areaOf: (typology: Typology) => number,
  createId: () => string,
  /** Les logements à garder tels quels autant que possible. */
  precious: ReadonlySet<string>,
): Unit[] {
  const missing = target.map((counts) => ({ ...counts }));
  const kept: Unit[] = [];
  const available: Unit[] = [];
  const first = [...units].sort((a, b) => Number(precious.has(b.id)) - Number(precious.has(a.id)));
  for (const unit of first) {
    if ((missing[unit.floor]?.[unit.typology] ?? 0) > 0) {
      missing[unit.floor][unit.typology] -= 1;
      kept.push(unit);
    } else {
      available.push(unit);
    }
  }

  const rank = new Map(units.map((u, i) => [u.id, i]));
  kept.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);

  const take = (matches: (unit: Unit) => boolean) => {
    const index = available.findIndex(matches);
    return index < 0 ? undefined : available.splice(index, 1)[0];
  };
  const slots = missing.flatMap((counts, floor) =>
    TYPOLOGIES.flatMap((typology) =>
      Array.from({ length: counts[typology] }, () => ({ floor, typology })),
    ),
  );
  const fill = (slot: { floor: number; typology: Typology }, unit?: Unit): Unit => ({
    id: unit?.id ?? createId(),
    ...slot,
    area: unit?.typology === slot.typology ? unit.area : areaOf(slot.typology),
    // La façade gardée d'un ancien type, ou la surface d'avant un relevé, n'a de sens qu'avec le plan du logement.
    ...(unit?.envelope && unit.typology === slot.typology ? { envelope: unit.envelope } : {}),
    ...(unit?.plannedArea && unit.typology === slot.typology ? { plannedArea: unit.plannedArea } : {}),
  });

  // Par ordre de préférence : même étage, puis même type ailleurs, puis n'importe lequel.
  const sameFloor = slots.map((slot) => take((u) => u.floor === slot.floor));
  const result = slots.map((slot, i) =>
    fill(slot, sameFloor[i] ?? take((u) => u.typology === slot.typology) ?? take(() => true)),
  );
  return [...kept, ...result].sort(
    (a, b) => a.floor - b.floor || a.typology.localeCompare(b.typology),
  );
}

/** La surface la plus courante d'un type : celle que reçoivent les logements ajoutés. */
function usualArea(units: readonly Unit[], typology: Typology): number | null {
  const counts = new Map<number, number>();
  for (const { typology: type, area, plannedArea = area } of units) if (type === typology) counts.set(plannedArea, (counts.get(plannedArea) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;
}

/** Taille maximale de tous les plans d'un programme, une fois écrits. La base refuse au-delà de 1 Mo. */
const MAX_PLANS_SIZE = 600_000;

/** Les logements redessinés sur un plan importé : leur surface vient du relevé. */
const surveyedUnits = ({ plans }: Pick<Program, "plans">) => new Set(plans.filter((p) => p.plan.survey).flatMap((p) => p.unitIds));

/** Retire ces logements des plans enregistrés. Un plan que plus personne n'utilise disparaît. */
const withoutUnits = (plans: readonly SavedPlan[], removed: (unitId: string) => boolean): SavedPlan[] =>
  plans.flatMap((p) => {
    const unitIds = p.unitIds.filter((id) => !removed(id));
    return unitIds.length > 0 ? [{ ...p, unitIds }] : [];
  });

/** Ajoute un logement en dernier à son niveau : les autres gardent leur rang, donc leur place. */
function placeUnit(units: readonly Unit[], unit: Unit): Unit[] {
  const after = units.findLastIndex((u) => u.floor <= unit.floor) + 1;
  return [...units.slice(0, after), unit, ...units.slice(after)];
}

/** Les changements de logements précis. Chacun garde sa place, et le même identifiant. */
function changeChosenUnits(origin: Program, request: ChangeRequest, createId: () => string): ChangeResult {
  const notes: string[] = [];
  let { units, plans } = origin;
  const labels = new Map<string, string>();
  const namesOf = (ids: readonly string[]) => {
    if (labels.size === 0) for (const u of layoutBuilding(origin).units) labels.set(u.unitId, u.label);
    const known = ids.flatMap((id) => labels.get(id) ?? []).sort();
    return known.length === 0 ? null : known.length > 4 ? plural(known.length, "logement") : known.join(", ").replace(/, ([^,]*)$/, " et $1");
  };
  const areaFor = (typology: Typology) => {
    const usual = usualArea(origin.units, typology);
    if (usual === null) notes.push(`Aucun ${typology} n'existait : une surface de départ de ${formatArea(DEFAULT_AREAS[typology])} est utilisée. C'est une hypothèse à ajuster.`);
    return usual ?? DEFAULT_AREAS[typology];
  };
  const hasFloor = (floor: number) => floor < origin.floorCount;
  const noFloor = (floor: number) => refuse("limit", `Le bâtiment n'a pas de niveau ${floorLabel(floor)} : il va du RDC au ${floorLabel(origin.floorCount - 1)}.`);

  for (const operation of request.operations) {
    if (operation.action === "add_units") {
      const { typology, count, floor } = operation;
      if (!hasFloor(floor)) return noFloor(floor);
      const area = areaFor(typology);
      for (let i = 0; i < count; i++) units = placeUnit(units, { id: createId(), floor, typology, area });
      continue;
    }
    if (operation.action !== "change_units") continue;
    const { change } = operation;
    const chosen = new Set(operation.unitIds);
    const own = units.filter((u) => chosen.has(u.id));
    if (own.length < chosen.size) return refuse("invalid_plan", "Ce logement n'existe plus dans le programme.");
    const names = namesOf([...chosen]);
    if (change.type === "remove") {
      units = units.filter((u) => !chosen.has(u.id));
      plans = withoutUnits(plans, (id) => chosen.has(id));
    } else if (change.type === "typology") {
      const converted = own.filter((u) => u.typology !== change.typology);
      if (converted.length === 0) return refuse("no_change", `${own.length > 1 ? "Ces logements sont déjà des" : "Ce logement est déjà un"} ${change.typology}.`);
      const area = areaFor(change.typology);
      const ids = new Set(converted.map((u) => u.id));
      if (plans.some((p) => p.unitIds.some((id) => ids.has(id)))) notes.push("L'aménagement que vous aviez dessiné ne convient plus : le plan de départ du nouveau type le remplace.");
      plans = withoutUnits(plans, (id) => ids.has(id));
      units = units.map((u) => (ids.has(u.id) ? { id: u.id, floor: u.floor, typology: change.typology, area } : u));
      notes.push(`${names ?? (ids.size > 1 ? "Ils" : "Il")} ${ids.size > 1 ? "prennent" : "prend"} la surface courante des ${change.typology} : ${formatArea(area)}. ${ids.size > 1 ? "Leur niveau ne change pas." : "Son niveau ne change pas."}`);
    } else if (change.type === "area") {
      const surveyed = surveyedUnits({ plans });
      const free = own.filter((u) => !surveyed.has(u.id));
      if (free.length === 0) return refuse("limit", `${own.length > 1 ? "Ces logements ont été redessinés" : "Ce logement a été redessiné"} sur un plan importé : la surface vient du relevé, et non d'une demande.`);
      if (free.length < own.length) notes.push("Les logements redessinés sur un plan importé gardent leur surface relevée.");
      const ids = new Set(free.map((u) => u.id));
      units = units.map((u) => (ids.has(u.id) ? { ...u, area: roundTo2(change.area) } : u));
    } else {
      if (!hasFloor(change.floor)) return noFloor(change.floor);
      const moved = own.filter((u) => u.floor !== change.floor);
      if (moved.length === 0) return refuse("no_change", `${own.length > 1 ? "Ces logements sont déjà" : "Ce logement est déjà"} au ${floorLabel(change.floor)}.`);
      for (const unit of moved) units = placeUnit(units.filter((u) => u !== unit), { ...unit, floor: change.floor });
    }
  }
  if (units.length === 0) return refuse("limit", "Le programme doit garder au moins un logement.");
  const empty = units === origin.units ? undefined : Array.from({ length: origin.floorCount }, (_, floor) => floor).find((floor) => origin.units.some((u) => u.floor === floor) && !units.some((u) => u.floor === floor));
  if (empty !== undefined) {
    return refuse("limit", `Il ne resterait aucun logement au ${floorLabel(empty)}. Pour supprimer un niveau, demandez par exemple « Passe le bâtiment à ${plural(Math.max(1, origin.floorCount - 1), "niveau", "niveaux")} ».`);
  }
  return { ok: true, program: units === origin.units ? origin : { ...origin, units, plans }, notes };
}

/**
 * Vérifie une demande et calcule le programme qui en résulte.
 *
 * Ne modifie jamais le programme reçu et n'enregistre rien : le résultat est une
 * PROPOSITION, que l'utilisateur accepte ou refuse.
 */
export function applyChange(
  origin: Program,
  request: ChangeRequest,
  createId: () => string = () => crypto.randomUUID(),
): ChangeResult {
  // 0. Les logements désignés un par un. Le reste de la demande s'applique ensuite.
  const precise = changeChosenUnits(origin, request, createId);
  if (!precise.ok) return precise;
  const { program, notes } = precise;
  const metrics = computeMetrics(program);

  const requirements = find(request, "set_requirements").at(-1)?.requirements ?? program.requirements;
  const sites = find(request, "set_site");
  let site = sites.length > 0 ? sites.at(-1)!.site : program.site;
  const build = find(request, "build_on_site").at(-1);
  if (build && !site) return refuse("limit", "Renseignez d'abord le terrain : l'implantation a besoin de sa forme.");

  // 1. Nombre de logements par type.
  const asked = byTypology((t) =>
    find(request, "update_typology_distribution").reduce((n, o) => n + o.changes[t], 0),
  );
  const resized = build && scaleMix(byTypology((t) => Math.max(0, metrics.byTypology[t].count + asked[t])), build.totalUnits);
  const changes = resized ? byTypology((t) => resized[t] - metrics.byTypology[t].count) : asked;
  const mix = byTypology((t) => metrics.byTypology[t].count + changes[t]);
  for (const t of TYPOLOGIES) {
    if (mix[t] < 0) {
      const have = metrics.byTypology[t].count;
      return refuse(
        "not_enough_units",
        have === 0
          ? `Impossible de retirer ${-changes[t]} ${t} : le programme n'en contient aucun.`
          : `Impossible de retirer ${-changes[t]} ${t} : le programme n'en compte que ${have}.`,
      );
    }
  }

  // 2. Total de logements et contraintes.
  const total = sum(mix);
  const locks = find(request, "lock_total_units");
  const lockedTotalUnits = locks.length > 0 ? locks.at(-1)!.totalUnits : program.lockedTotalUnits;
  if (request.preserveTotalUnits && total !== origin.units.length) {
    return refuse(
      "total_changed",
      `Vous voulez conserver ${plural(origin.units.length, "logement")}, mais cette demande donnerait un total de ${formatNumber(total)}. Précisez quels logements retirer ou ajouter en contrepartie.`,
    );
  }
  if (lockedTotalUnits !== null && total !== lockedTotalUnits) {
    return refuse(
      "total_locked",
      locks.length > 0
        ? `Le programme compte ${plural(total, "logement")}, et non ${formatNumber(lockedTotalUnits)}. Ajoutez ou retirez d'abord des logements, puis fixez le total.`
        : `Le total est fixé à ${plural(lockedTotalUnits, "logement")}, et cette demande le porterait à ${formatNumber(total)}. Prévoyez une contrepartie, ou demandez « libère le total de logements ».`,
    );
  }
  if (total === 0) return refuse("limit", "Le programme doit garder au moins un logement.");
  if (total > LIMITS.maxUnits) {
    return refuse("limit", `Un projet est limité à ${LIMITS.maxUnits} logements ; celui-ci en aurait ${formatNumber(total)}.`);
  }

  // 3. Surfaces.
  const areas = byTypology((t) => metrics.byTypology[t].averageArea ?? DEFAULT_AREAS[t]);
  const imposed = new Set<Typology>();
  for (const operation of request.operations) {
    if (operation.action !== "set_typology_area" && operation.action !== "adjust_typology_area") continue;
    const { typology } = operation;
    if (mix[typology] === 0) {
      return refuse("missing_typology", `Le programme ne contient aucun ${typology} : il n'y a pas de surface à modifier.`);
    }
    const area =
      operation.action === "set_typology_area"
        ? operation.area
        : areas[typology] + (operation.unit === "m2" ? operation.delta : (areas[typology] * operation.delta) / 100);
    areas[typology] = roundTo2(area);
    if (areas[typology] <= 0 || areas[typology] > LIMITS.maxUnitArea) {
      return refuse("limit", `Une surface de ${formatArea(areas[typology])} pour les ${typology} n'est pas possible.`);
    }
    imposed.add(typology);
  }
  for (const t of TYPOLOGIES) {
    const current = program.units.filter((u) => u.typology === t).map((u) => u.area);
    if (current.length === 0 && mix[t] > 0 && !imposed.has(t)) {
      notes.push(`Aucun ${t} n'existait : une surface de départ de ${formatArea(DEFAULT_AREAS[t])} est utilisée. C'est une hypothèse à ajuster.`);
    }
    const [min, max] = [Math.min(...current), Math.max(...current)];
    if (imposed.has(t) && max > min) {
      notes.push(`Les ${t} ont aujourd'hui des surfaces différentes, de ${formatArea(min)} à ${formatArea(max)}. Ils auront tous la même.`);
    }
  }

  // 4. Étages.
  const floorCount = build?.floorCount ?? find(request, "set_floor_count").at(-1)?.floorCount ?? program.floorCount;
  if (total < floorCount) {
    return refuse("limit", `Il faut au moins un logement par niveau : ${formatNumber(total)} pour ${floorCount} niveaux.`);
  }
  const mustRedistribute =
    floorCount !== program.floorCount || find(request, "redistribute_floors").length > 0;
  if (floorCount !== program.floorCount) {
    notes.push(`Les ${plural(total, "logement")} sont répartis à nouveau sur ${plural(floorCount, "niveau", "niveaux")}, rez-de-chaussée compris.`);
  }
  const surveyed = surveyedUnits(program);
  const precious = metrics.byFloor.map(({ floor }) =>
    byTypology((t) => program.units.filter((u) => u.floor === floor && u.typology === t && surveyed.has(u.id)).length),
  );
  const target = mustRedistribute
    ? distributeByFloor(mix, areas, floorCount)
    : adjustFloors(metrics.byFloor.map((f) => f.counts), changes, precious);

  // Sans changement de nombre ni d'étage, les logements gardent leur ordre, donc leur place.
  const rebuilt = mustRedistribute || TYPOLOGIES.some((t) => changes[t] !== 0);
  const areaOf = (t: Typology) => (imposed.has(t) ? areas[t] : (usualArea(program.units, t) ?? areas[t]));
  const typeBefore = new Map(program.units.map((u) => [u.id, u.typology]));
  /** Un logement relevé est mesuré : une nouvelle surface moyenne ne s'applique pas à lui. */
  const isMeasured = (unit: Unit) => surveyed.has(unit.id) && typeBefore.get(unit.id) === unit.typology;
  let units = (rebuilt ? rebuildUnits(program.units, target, areaOf, createId, surveyed) : program.units).map((unit) =>
    imposed.has(unit.typology) ? { ...unit, [isMeasured(unit) ? "plannedArea" : "area"]: areas[unit.typology] } : unit,
  );
  const measured = units.filter((u) => imposed.has(u.typology) && isMeasured(u)).length;
  if (measured > 0) {
    notes.push(
      measured === 1
        ? "Un logement redessiné sur un plan importé garde sa surface relevée."
        : `${measured} logements redessinés sur un plan importé gardent leur surface relevée.`,
    );
  }

  // 5. Prix, budget et parties communes : repris tels que l'utilisateur les donne.
  const figures = { pricePerSqm: program.pricePerSqm, budget: program.budget, commonArea: program.commonArea };
  for (const { figure, value } of find(request, "set_project_figure")) {
    const { field, max, format } = FIGURES[figure];
    if (value !== null && value > max) return refuse("limit", `${format(value)} : cette valeur est trop élevée.`);
    figures[field] = value;
  }

  // 6. Intérieurs : un plan suit son logement tant que celui-ci garde le même type.
  const before = new Map(program.units.map((u) => [u.id, u.typology]));
  const typologies = new Map(units.map((u) => [u.id, u.typology]));
  let plans = withoutUnits(program.plans, (id) => typologies.get(id) !== before.get(id));
  const lost = program.plans.flatMap((p) => p.unitIds).filter((id) => typologies.has(id) && typologies.get(id) !== before.get(id)).length;
  if (lost > 0) {
    notes.push(
      lost === 1
        ? "Un logement que vous aviez aménagé change de type : il reprend le plan de départ de son nouveau type."
        : `${lost} logements que vous aviez aménagés changent de type : ils reprennent le plan de départ de leur nouveau type.`,
    );
  }
  const arranged = new Set<string>();
  for (const { unitIds, plan, typology, envelope } of find(request, "set_unit_plan")) {
    if (unitIds.some((id) => !typologies.has(id))) return refuse("invalid_plan", "Ce logement n'existe plus dans le programme.");
    const problem = plan && planProblem(plan);
    if (problem) return refuse("invalid_plan", problem);
    // La surface d'un relevé est recalculée ici : elle n'est jamais reçue du navigateur.
    const area = plan && isSurveyed(plan) ? measuredArea(plan) : null;
    if (area !== null && (area <= 0 || area > LIMITS.maxUnitArea)) {
      return refuse("limit", `Un logement de ${formatArea(area)} n'est pas possible : vérifiez l'échelle du plan.`);
    }
    const chosen = new Set(unitIds);
    plans = withoutUnits(plans, (id) => chosen.has(id));
    if (plan) plans = [...plans, { unitIds: [...chosen], plan }];
    unitIds.forEach((id) => arranged.add(id));
    units = units.map((unit) => {
      if (!chosen.has(unit.id)) return unit;
      const { plannedArea = unit.area, ...rest } = unit;
      return area === null ? { ...rest, area: plannedArea } : { ...rest, area, plannedArea };
    });
    if (!typology && plan) continue;
    // Le logement change de type sur place : même niveau, même place, même rang.
    units = units.map((unit) => {
      if (!chosen.has(unit.id)) return unit;
      const { envelope: _, ...rest } = unit;
      const type = typology ?? unit.typology;
      return { ...rest, typology: type, ...(plan && envelope && envelope !== type ? { envelope } : {}) };
    });
  }
  if (plans.length > MAX_PLANS || JSON.stringify(plans).length > MAX_PLANS_SIZE) {
    return refuse("limit", `Un programme peut contenir ${MAX_PLANS} plans différents au plus. Appliquez un même plan à plusieurs logements, ou revenez au plan de départ pour certains.`);
  }

  const design = find(request, "set_design_rules").at(-1)?.design ?? program.design;
  if (site && build) site = { ...site, kind: build.kind, buildings: build.buildings };

  let next = programSchema.parse({ ...program, ...figures, floorCount, units, lockedTotalUnits, plans, design, requirements, site });
  const blocked = blockedBy(program, next, arranged);
  if (blocked) return refuse("blocked", blocked);

  // 7. Consignes. Changer les consignes ou le terrain est toujours permis : on voit alors les écarts.
  //    Toute autre modification est jugée face aux règles telles qu'elles sont maintenant.
  const isBuildingMove = sites.length > 0 && program.site !== null && site !== null && sameGround(program.site, site);
  const setsRules = request.operations.every((o) => o.action === "set_requirements" || (o.action === "set_site" && !isBuildingMove));
  if (setsRules) {
    const all = checkRequirements(measureProgram(next));
    notes.push(...describeGaps(newBreaches(checkRequirements(measureProgram(program)), all), all));
  } else if (requirements.length > 0 || site) {
    const before = checkRequirements(measureProgram({ ...origin, requirements, site: build || !site ? site : (program.site ?? site) }));
    let broken = newBreaches(before, checkRequirements(measureProgram(next)));
    if (next.site && !build && sites.length === 0 && broken.some((c) => c.requirement === INSIDE || c.requirement === KEEP_OUT || PLACEMENT_RULES.has(c.requirement.subject))) {
      const buildings = settleBuildings(next, layoutBuilding(next));
      const moved = buildings && { ...next, site: { ...next.site, buildings } };
      const remaining = moved && newBreaches(before, checkRequirements(measureProgram(moved)));
      if (moved && remaining!.length < broken.length) {
        next = moved;
        broken = remaining!;
        notes.push("Les bâtiments changent de longueur : ils sont recalés sur le terrain pour garder les retraits.");
      }
    }
    // Une solution de l'étude part d'un autre bâtiment : seul compte ce qu'elle respecte elle-même.
    const refused = withoutEchoes(broken.filter((c) => c.requirement.level === "required"));
    if (refused.length > 0) {
      return refuse(
        "requirement",
        `${refused[0].requirement === INSIDE && refused.length === 1 ? "Cette modification n'est pas possible." : `Cette modification ne respecterait plus ${refused.length > 1 ? "vos consignes" : "votre consigne"}.`} ${refused.map((c) => `${describeBreach(c)}.`).join(" ")} Changez la demande, ou assouplissez la consigne dans « Consignes ».`,
      );
    }
    notes.push(...withoutEchoes(broken).map((c) => `Écart avec un souhait. ${describeBreach(c)}.`));
  }

  if (isSameProgram(origin, next)) {
    return refuse(
      "no_change",
      mustRedistribute
        ? `Les logements sont déjà répartis de façon équilibrée : ${metrics.byFloor.map((f) => f.unitCount).join(", ")} du rez-de-chaussée au dernier niveau.`
        : "Le programme correspond déjà à cette demande : rien à modifier.",
    );
  }
  const renumbered = describeNewNumbers(origin, next, request);
  return { ok: true, program: next, notes: renumbered ? [...notes, renumbered] : notes };
}

/** Le numéro d'un logement suit sa place dans l'étage : on dit le nouveau, pour ne pas le perdre de vue. */
function describeNewNumbers(before: Program, after: Program, request: ChangeRequest): string | null {
  const ids = new Set(find(request, "change_units").flatMap((o) => o.unitIds));
  if (ids.size === 0 || ids.size > 4) return null;
  const numbers = (program: Program) => new Map(layoutBuilding(program).units.map((u) => [u.unitId, u.label]));
  const [was, is] = [numbers(before), numbers(after)];
  const changed = [...ids].filter((id) => is.has(id) && is.get(id) !== was.get(id)).map((id) => `${was.get(id)} devient ${is.get(id)}`);
  return changed.length > 0 ? `Les numéros suivent la place dans l'étage : ${changed.join(", ")}.` : null;
}

/** Les consignes que l'on peut retrouver en déplaçant un bâtiment. */
const PLACEMENT_RULES = new Set<Subject>(["street_setback", "boundary_setback", "boundary_height", "building_gap"]);
/** Un bâtiment qui sort du terrain n'a plus aucun retrait : inutile de le répéter pour chaque règle. */
const withoutEchoes = (broken: RequirementCheck[], all: readonly RequirementCheck[] = broken) => {
  const isOut = all.some((c) => c.requirement === INSIDE && c.state === "broken");
  return broken.filter((c) => !(isOut && PLACEMENT_RULES.has(c.requirement.subject)));
};
/** Une nouvelle règle peut contredire le programme affiché : on l'accepte, et on le dit. */
function describeGaps(broken: RequirementCheck[], all: readonly RequirementCheck[]): string[] {
  const list = withoutEchoes(broken, all);
  if (list.length === 0) return [];
  const isOut = list.some((c) => c.requirement === INSIDE);
  return [
    ...list.slice(0, 5).map((c) => (c.requirement === INSIDE ? `Le programme affiché ne tient pas sur ce terrain : ${c.actual}.` : `Le programme affiché ne respecte pas cette consigne. ${describeBreach(c)}.`)),
    ...(isOut ? ["Lancez ensuite l'étude : « Propose-moi trois implantations sur le terrain »."] : []),
  ];
}
/** Vrai si seuls les bâtiments ont bougé. */
const sameGround = (a: Site, b: Site) => JSON.stringify({ ...a, kind: null, buildings: null }) === JSON.stringify({ ...b, kind: null, buildings: null });

/**
 * Les règles bloquantes du projet s'appliquent aussi ici, sur le serveur : un plan qui en enfreint
 * une nouvelle n'est pas enregistré, d'où qu'il vienne.
 */
function blockedBy(before: Program, after: Program, unitIds: ReadonlySet<string>): string | null {
  if (unitIds.size === 0) return null;
  const [was, is] = [layoutBuilding(before), layoutBuilding(after)];
  // Les logements identiques, au même plan, ne sont vérifiés qu'une fois.
  const seen = new Set<string>();
  const signature = ({ shell, plan }: UnitInterior) => JSON.stringify([shell.typology, shell.envelope, shell.area, shell.openings, shell.flipped, plan]);
  for (const id of unitIds) {
    const [old, now] = [interiorOf(before, id, was), interiorOf(after, id, is)];
    if (!old || !now) continue;
    const key = signature(old) + signature(now);
    if (seen.has(key)) continue;
    seen.add(key);
    const [finding] = newBlocking(old, now, after.design);
    if (finding) {
      return `${now.shell.label} : ${finding.message} La règle « ${ruleTitle(finding.rule)} » empêche d'enregistrer. Modifiez le plan, ou changez le niveau de cette règle dans « Règles du projet ».`;
    }
  }
  return null;
}

/** Compare le contenu (types, surfaces, étages, contrainte, montants, plans), sans tenir compte des identifiants. */
export function isSameProgram(a: Program, b: Program): boolean {
  const signature = (p: Program) =>
    JSON.stringify([
      p.floorCount,
      p.lockedTotalUnits,
      p.pricePerSqm,
      p.budget,
      p.commonArea,
      p.units.map((u) => `${u.floor}|${u.typology}|${u.area}|${u.envelope ?? ""}`).sort(),
      p.plans,
      p.design,
      p.requirements,
      p.site,
    ]);
  return signature(a) === signature(b);
}
