import { GEOMETRY, layoutBuilding, levelsUnder, type BuildingLayout } from "../building";
import { DEFAULT_AREAS, LIMITS, TYPOLOGIES, buildProgram, byTypology, computeMetrics, floorLabel, formatNumber, plural, type Program } from "../program";
import { checkRequirements, describeRequirement, findRequirement, measureProgram, mergeRequirements, type Requirement, type RequirementCheck, type Subject } from "../requirements";
import {
  BUILDING_DEPTH,
  LAYOUT_LABELS,
  add,
  direction,
  measureBuildings,
  measureSite,
  roundPoint,
  slotFinder,
  sunlightOf,
  type LayoutKind,
  type Placement,
  type SiteMeasure,
  type Slot,
  type Sunlight,
} from "../site";
import { applyChange } from "./apply";
import { clearancesFor, scaleMix, value } from "./placing";
import type { Operation } from "./schema";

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
  /** Chaque cage a son escalier et son ascenseur. */
  cages: number;
  /** Mesurés, face aux autres solutions de la même étude. */
  pros: string[];
  cons: string[];
}
export interface Study {
  options: StudyOption[];
  /** Ce qui a manqué ou limité l'étude, en clair. */
  notes: string[];
  /** Les hypothèses de travail mises de côté parce que rien ne tenait avec elles. */
  relaxed: Requirement[];
}

const KINDS = ["street", "corner", "parallel", "blocks", "perpendicular", "back"] as const;
/** Pour proposer des solutions vraiment différentes, on prend d'abord une solution par famille. */
const FAMILY: Record<(typeof KINDS)[number], number> = { street: 0, back: 0, perpendicular: 0, corner: 1, parallel: 1, blocks: 2 };
const TARGET = "L'objectif de";
/** Sans hauteur ni nombre de niveaux, l'étude ne monte pas plus haut. C'est annoncé. */
const DEFAULT_FLOORS = 4;

const NOTHING_FITS = "Aucune implantation ne respecte toutes vos consignes sur ce terrain.";
/** Les règles qui prennent de la place, dans l'ordre où l'on cherche celle qui empêche tout. */
const TAKES_ROOM: Subject[] = ["boundary_setback", "boundary_height", "street_setback", "parking_per_unit", "parking_spaces", "green_share", "footprint_share", "footprint_area", "height", "floors", "units"];

/**
 * Une hypothèse de travail n'est pas une règle : si rien ne tient avec elle, l'étude la met de côté
 * et le dit. Une règle donnée par l'utilisateur, elle, n'est jamais écartée : on nomme celle qui bloque.
 */
export function studySite(program: Program, count = 3): Study {
  const study = search(program, count);
  if (study.options.length > 0 || !program.site) return { ...study, relaxed: [] };
  const { requirements } = program;
  const without = (dropped: readonly Requirement[]): Program => ({ ...program, requirements: requirements.filter((r) => !dropped.includes(r)) });
  const roomy = TAKES_ROOM.flatMap((subject) => requirements.filter((r) => r.subject === subject));

  const assumed = roomy.filter((r) => r.source.kind === "assumption");
  for (const relaxed of [...assumed.map((r) => [r]), ...(assumed.length > 1 ? [assumed] : [])]) {
    // L'hypothèse écartée est annoncée ici : inutile de la redire parmi les règles non renseignées.
    const { options, notes } = search(without(relaxed), count, relaxed);
    if (options.length === 0) continue;
    const names = relaxed.map((r) => describeRequirement(r).toLocaleLowerCase("fr")).join(", ");
    return { options, relaxed, notes: [`Rien ne tient avec toutes les hypothèses de travail. L'étude est donc faite sans : ${names}. Vérifiez ce que dit le PLU.`, ...notes] };
  }

  const rules = roomy.filter((r) => r.source.kind !== "assumption");
  const blocking = rules.filter((r) => search(without([...assumed, r]), 1).options.length > 0);
  if (blocking.length > 0) {
    const names = blocking.map((r) => `« ${describeRequirement(r)} »`).join(" ou ");
    return { options: [], relaxed: [], notes: [`${NOTHING_FITS} Ce qui bloque : ${names}. Vérifiez cette règle, ou changez-la.`] };
  }
  const why = search(without(roomy), 1).options.length > 0 ? "Plusieurs règles se cumulent : vérifiez les retraits, la hauteur et le stationnement." : `Il est trop étroit ou trop petit pour les immeubles que l'application dessine, épais de ${formatNumber(BUILDING_DEPTH)} m, avec des logements de chaque côté du couloir. Ajoutez une parcelle voisine.`;
  return { options: [], relaxed: [], notes: [study.notes[0]?.startsWith(NOTHING_FITS) ? `${NOTHING_FITS} ${why}` : study.notes[0]] };
}

function search(program: Program, count: number, announced: readonly Requirement[] = []): Omit<Study, "relaxed"> {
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

  const optionFrom = (kind: StudyOption["kind"], floorCount: number, t: Trial, measure: SiteMeasure): StudyOption => ({
    kind,
    title: LAYOUT_LABELS[kind].name,
    floorCount,
    totalUnits: t.program.units.length,
    buildings: t.buildings,
    habitableArea: computeMetrics(t.program).habitableArea,
    measure,
    sunlight: sunlightOf(t.program.site!, t.layout),
    cages: t.layout.cages.length,
    pros: [],
    cons: [],
  });
  /**
   * La recherche mesure vite, avec un programme type. La solution retenue passe ensuite par la vraie
   * modification, celle que l'utilisateur validera : ce qui est annoncé est ce qu'il obtiendra.
   */
  const settle = ({ kind, floorCount, totalUnits }: StudyOption): StudyOption | null => {
    const slots = slotsAt(kind, floorCount * GEOMETRY.floorHeight + GEOMETRY.parapet)!;
    for (let units = totalUnits; units >= Math.max(floorCount * slots.length, totalUnits - 12); units--) {
      for (const align of slots.length === 1 ? ([0, -1, 1] as const) : ([0] as const)) {
        const { fits, buildings } = setup(slots, floorCount, units, align);
        const result = fits && applyChange(program, { operations: [{ action: "build_on_site", kind, floorCount, totalUnits: units, buildings }], preserveTotalUnits: false });
        if (!result || !result.ok) continue;
        const { layout, site: measure } = measureProgram(result.program);
        const trial = { program: result.program, buildings: result.program.site!.buildings, layout, fits };
        if (breaches(trial, measure!).length === 0) return optionFrom(kind, floorCount, trial, measure!);
      }
    }
    return null;
  };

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
    return optionFrom(kind, floorCount, found.t, found.measure);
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
    return { options: [], notes: [NOTHING_FITS] };
  }

  // Une forme qui loge quatre fois moins de monde que la meilleure n'est pas une vraie piste.
  const most = Math.max(...found.map((o) => o.totalUnits));
  const ranked = found.filter((o) => o.totalUnits * 4 >= most).sort((a, b) => b.totalUnits - a.totalUnits || a.floorCount - b.floorCount || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const settled = new Map<StudyOption, StudyOption | null>();
  const settledOf = (option: StudyOption) => {
    if (!settled.has(option)) settled.set(option, settle(option));
    return settled.get(option)!;
  };
  const picked: StudyOption[] = [];
  for (const option of ranked) if (picked.length < count && !picked.some((o) => FAMILY[o.kind] === FAMILY[option.kind]) && settledOf(option)) picked.push(option);
  for (const option of ranked) if (picked.length < count && !picked.includes(option) && settledOf(option)) picked.push(option);
  const chosen = picked.map((o) => settledOf(o)!).sort((a, b) => b.totalUnits - a.totalUnits || a.floorCount - b.floorCount);
  if (chosen.length === 0) {
    const asked = Math.max(program.lockedTotalUnits ?? 0, value(requirements, "units", "min") ?? 0);
    return {
      options: [],
      notes: [asked > most ? `Votre projet demande ${plural(asked, "logement")} ; avec les autres consignes, ce terrain en accepte environ ${most}. Assouplissez une règle, ou le nombre de logements.` : NOTHING_FITS],
    };
  }
  if (chosen.length < count) {
    notes.push(`${plural(chosen.length, "implantation")} sur les ${count} demandées : les autres formes ne tiennent pas sur ce terrain avec vos consignes.`);
  }
  if (wanted !== null && chosen[0].totalUnits < wanted) {
    notes.push(`${TARGET} ${plural(wanted, "logement")} n'est pas atteint : ${chosen[0].totalUnits} au plus avec ces consignes.`);
  }
  if (site.assumedShape) notes.push("La forme du terrain est supposée : un rectangle de la surface indiquée. Dessinez le vrai contour pour une étude plus juste.");
  if (site.north === null) notes.push("L'orientation du terrain n'est pas indiquée : l'ensoleillement n'est pas comparé.");
  const missing = missingRules([...requirements, ...announced]);
  if (missing.length > 0) notes.push(`Non renseigné, donc non limité : ${missing.join(", ")}.`);

  weigh(chosen, wanted);
  return { options: chosen, notes };
}

const percent = (value: number) => `${Math.round(value)}\u00a0%`;
const greenShare = ({ measure }: StudyOption) => (measure.green / measure.area) * 100;
/** Ce qui distingue des solutions. `better` : le sens favorable ; `gap` : l'écart qui compte. */
const CRITERIA: { better: 1 | -1; gap: number; of: (o: StudyOption) => number | null; pro: (o: StudyOption) => string; con: (o: StudyOption) => string }[] = [
  { better: 1, gap: 2, of: (o) => o.totalUnits, pro: (o) => `Le plus de logements : ${o.totalUnits}`, con: (o) => `Le moins de logements : ${o.totalUnits}` },
  { better: 1, gap: 3, of: greenShare, pro: (o) => `Le plus d'espaces verts : ${percent(greenShare(o))} du terrain`, con: (o) => `Le moins d'espaces verts : ${percent(greenShare(o))} du terrain` },
  {
    better: 1, gap: 0.3, of: (o) => o.sunlight?.average ?? null,
    pro: (o) => `Le plus de soleil en hiver : ${formatNumber(o.sunlight!.average)} h par logement le 21 décembre`,
    con: (o) => `Le moins de soleil en hiver : ${formatNumber(o.sunlight!.average)} h par logement le 21 décembre`,
  },
  { better: -1, gap: 0.5, of: (o) => o.floorCount, pro: (o) => `Le moins haut : ${floorLabel(o.floorCount - 1)}`, con: (o) => `Le plus haut : ${floorLabel(o.floorCount - 1)}` },
  { better: 1, gap: 1.5, of: (o) => o.measure.toBoundary, pro: (o) => `Le plus loin des voisins : ${formatNumber(Math.round(o.measure.toBoundary! * 10) / 10)} m`, con: (o) => `Le plus près des voisins : ${formatNumber(Math.round(o.measure.toBoundary! * 10) / 10)} m` },
  { better: -1, gap: 0.5, of: (o) => o.cages, pro: (o) => `Le moins de cages d'escalier : ${o.cages}`, con: (o) => `Le plus de cages d'escalier, donc d'ascenseurs : ${o.cages}` },
];

/** Compare les solutions entre elles. Chaque phrase s'appuie sur une mesure ; à égalité, rien n'est dit. */
function weigh(options: StudyOption[], wanted: number | null) {
  for (const option of options) {
    if (wanted !== null && option.totalUnits < wanted) option.cons.push(`Sous l'objectif : ${option.totalUnits} logements sur ${wanted}`);
    if (option.sunlight && option.sunlight.none > 0) option.cons.push(`${plural(option.sunlight.none, "logement")} sans soleil direct le 21 décembre`);
  }
  if (options.length < 2) return;
  for (const { better, gap, of, pro, con } of CRITERIA) {
    const values = options.map(of);
    if (values.some((v) => v === null)) continue;
    const scores = values.map((v) => v! * better);
    const sorted = [...scores].sort((a, b) => b - a);
    if (sorted[0] - sorted[1] >= gap) options[scores.indexOf(sorted[0])].pros.push(pro(options[scores.indexOf(sorted[0])]));
    if (sorted.at(-2)! - sorted.at(-1)! >= gap) options[scores.indexOf(sorted.at(-1)!)].cons.push(con(options[scores.indexOf(sorted.at(-1)!)]));
  }
}

/** La demande qui pose une solution de l'étude sur le terrain. */
export const buildOption = ({ kind, floorCount, totalUnits, buildings }: Pick<StudyOption, "kind" | "floorCount" | "totalUnits" | "buildings">): Operation => ({
  action: "build_on_site",
  kind,
  floorCount,
  totalUnits,
  buildings,
});

/** « R+3, 40 logements, 40 places, 42 % d'espaces verts » */
export const describeOption = (o: StudyOption) =>
  [floorLabel(o.floorCount - 1), plural(o.totalUnits, "logement"), o.measure.spaces > 0 ? plural(o.measure.spaces, "place") : "", `${percent(greenShare(o))} d'espaces verts`].filter(Boolean).join(", ");

export type FirstStudy =
  | { ok: true; program: Program; /** Les solutions comparées ; la première est celle du programme. */ options: StudyOption[]; notes: string[] }
  | { ok: false; message: string };
/**
 * Le programme d'un projet qui n'a encore que son terrain : `base` ne donne que la répartition entre
 * typologies. La solution qui loge le plus de monde devient le programme ; les autres s'y comparent.
 */
export function firstStudy(asked: Program, count = 3): FirstStudy {
  const { options: [best], notes, relaxed } = studySite(asked, 1);
  // Une hypothèse qui empêchait tout n'est pas enregistrée dans le projet.
  const base: Program = { ...asked, requirements: asked.requirements.filter((r) => !relaxed.includes(r)) };
  if (!best) return { ok: false, message: notes.join(" ") };
  const result = applyChange(base, { operations: [buildOption(best)], preserveTotalUnits: false });
  if (!result.ok) return { ok: false, message: result.message };
  // Les autres solutions partent du programme créé, et la première est décrite telle qu'elle a été
  // créée : ce qui est annoncé est ce que l'utilisateur retrouvera.
  const others = studySite(result.program, count);
  const options = [best, ...others.options.filter((o) => o.kind !== best.kind).slice(0, count - 1)].map((o) => ({ ...o, pros: [], cons: [] }));
  weigh(options, value(base.requirements, "units", "min"));
  return { ok: true, program: result.program, options, notes: [...notes, ...others.notes.filter((n) => !notes.includes(n) && !n.startsWith(TARGET))] };
}

/**
 * Cherche où poser un programme connu, sans y toucher : mêmes logements, même nombre de niveaux.
 * `null` si aucune implantation ne respecte toutes les consignes.
 */
export function placeProgram(program: Program): { program: Program; option: StudyOption } | null {
  const [units, floors] = [program.units.length, program.floorCount];
  const most = value(program.requirements, "floors", "max");
  if (!program.site || (most !== null && most < floors)) return null;
  const same = (subject: Subject, n: number): Requirement => ({
    id: `same-${subject}`, subject, typology: null, min: n, max: n, text: "", level: "wish",
    source: { kind: "assumption", label: "", quote: "", page: null, date: null },
  });
  const { options: [option] } = studySite({ ...program, requirements: mergeRequirements(program.requirements, [same("units", units), same("floors", floors)]) }, 1);
  if (!option || option.totalUnits !== units || option.floorCount !== floors) return null;
  const result = applyChange(program, { operations: [buildOption(option)], preserveTotalUnits: false });
  if (!result.ok) return null;
  const [before, after] = [computeMetrics(program).byTypology, computeMetrics(result.program).byTypology];
  return TYPOLOGIES.every((t) => before[t].count === after[t].count) ? { program: result.program, option } : null;
}

const counter = () => {
  let n = 0;
  return () => `u${++n}`;
};

/**
 * Les règles d'urbanisme courantes, et la valeur de travail que l'application propose quand elles
 * manquent. Ces valeurs ne viennent d'aucun règlement : elles rendent l'étude réaliste, sont
 * enregistrées comme « hypothèses de travail », et l'utilisateur les remplace par les vraies.
 */
const USUAL_RULES: { subjects: Subject[]; label: string; subject: Subject; min: number | null; max: number | null }[] = [
  { subjects: ["height", "floors"], label: "hauteur maximale", subject: "floors", min: null, max: DEFAULT_FLOORS },
  { subjects: ["street_setback"], label: "retrait par rapport à la rue", subject: "street_setback", min: 3, max: null },
  { subjects: ["boundary_setback", "boundary_height"], label: "retrait par rapport aux limites", subject: "boundary_setback", min: 4, max: null },
  { subjects: ["building_gap"], label: "distance entre bâtiments", subject: "building_gap", min: 8, max: null },
  { subjects: ["green_share"], label: "espaces verts", subject: "green_share", min: 30, max: null },
  { subjects: ["parking_per_unit", "parking_spaces"], label: "stationnement", subject: "parking_per_unit", min: 1, max: null },
];
const isMissing = (requirements: readonly Requirement[]) => (rule: (typeof USUAL_RULES)[number]) => !rule.subjects.some((s) => findRequirement(requirements, s));

export const missingRules = (requirements: readonly Requirement[]): string[] => USUAL_RULES.filter(isMissing(requirements)).map((r) => r.label);

/** Les hypothèses qui manquent pour une étude réaliste. */
export const workingAssumptions = (requirements: readonly Requirement[], createId: () => string = () => crypto.randomUUID()): Requirement[] =>
  USUAL_RULES.filter(isMissing(requirements)).map(({ subject, min, max }) => ({
    id: createId(), subject, typology: null, min, max, text: "", level: "wish",
    source: { kind: "assumption", label: "", quote: "", page: null, date: null },
  }));
