import { goalsFrom, mixTotal, noteFrom, type BriefReading, type Found } from "@/domain/brief";
import { workingAssumptions } from "@/domain/changes";
import { DEFAULT_AREAS, TYPOLOGIES, byTypology, formatNumber, type ByTypology, type Program } from "@/domain/program";
import { briefErrors, programFromBrief, projectBriefSchema } from "@/domain/projects";
import { communeOfParcel, type LandFacts } from "@/domain/land";
import { mergeRequirements, requirementProblem, type Requirement, type RequirementLevel, type Source, type Subject } from "@/domain/requirements";
import { assumedOutline, latitudeOfCommune, newSite, northFromStreet, outlineProblem, rectangle, type Site } from "@/domain/site";

/** Les règles les plus demandées ont leur case. Les autres se lisent dans le brief, ou s'ajoutent ensuite. */
export const RULES = [
  { subject: "height", bound: "max", label: "Hauteur maximale (m)", level: "required" },
  { subject: "floors", bound: "max", label: "Niveaux au plus", level: "required" },
  { subject: "footprint_share", bound: "max", label: "Emprise au sol au plus (%)", level: "required" },
  { subject: "green_share", bound: "min", label: "Espaces verts au moins (%)", level: "required" },
  { subject: "street_setback", bound: "min", label: "Retrait sur la rue (m)", level: "required" },
  { subject: "boundary_setback", bound: "min", label: "Retrait sur les limites (m)", level: "required" },
  { subject: "parking_per_unit", bound: "min", label: "Places par logement", level: "required" },
  { subject: "units", bound: "min", label: "Logements souhaités", level: "wish" },
] as const satisfies { subject: Subject; bound: "min" | "max"; label: string; level: RequirementLevel }[];
export type RuleSubject = (typeof RULES)[number]["subject"];

/** Ce que l'utilisateur tape, tel quel : les nombres restent du texte pendant la saisie. */
export interface BriefFormState {
  name: string;
  city: string;
  /** Le code officiel, si la ville a été choisie dans la liste. */
  communeCode: string | null;
  brief: string;
  floorCount: string;
  mix: ByTypology<string>;
  /** La part de chaque typologie, en pourcentage, quand le programme est à déterminer. */
  shares: ByTypology<string>;
  areas: ByTypology<string>;
  commonArea: string;
  pricePerSqm: string;
  budget: string;
  land: {
    area: string;
    width: string;
    depth: string;
    /** De quel côté se trouve la rue principale : 0 au nord, 90 à l'est. Vide : inconnu. */
    street: string;
    parking: Site["parking"];
    reference: string;
    /** La parcelle choisie sur la carte. Elle remplace la surface, les dimensions et l'orientation. */
    facts: LandFacts | null;
  };
  rules: Record<RuleSubject, string>;
  /** Les consignes lues dans un texte, avec leur source. */
  requirements: Requirement[];
  /** Vrai si l'étude du terrain doit trouver le programme. */
  toStudy: boolean;
  /** Vrai si les règles manquantes sont remplacées par des valeurs de travail pendant l'étude. */
  completes: boolean;
  /** Vrai si les chiffres du formulaire deviennent des objectifs : tout écart sera signalé. */
  keepsGoals: boolean;
}

export const INITIAL_BRIEF: BriefFormState = {
  name: "",
  city: "",
  communeCode: null,
  brief: "",
  floorCount: "3",
  mix: byTypology(() => "0"),
  shares: { T1: "0", T2: "25", T3: "50", T4: "25", T5: "0" },
  areas: byTypology((t) => String(DEFAULT_AREAS[t])),
  commonArea: "",
  pricePerSqm: "",
  budget: "",
  land: { area: "", width: "", depth: "", street: "", parking: "surface", reference: "", facts: null },
  rules: Object.fromEntries(RULES.map((r) => [r.subject, ""])) as Record<RuleSubject, string>,
  requirements: [],
  toStudy: false,
  completes: true,
  keepsGoals: false,
};

/** Comprend les nombres à la française : « 62,5 » et « 1 250 000 ». */
export function parseFrenchNumber(text: string): number {
  const compact = text.replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(compact) ? Number(compact) : NaN;
}

const optional = (text: string) => (text.trim() === "" ? null : parseFrenchNumber(text));

const ruleOf = ({ subject, min, max }: Pick<Requirement, "subject" | "min" | "max">) => RULES.find((r) => r.subject === subject && { min, max }[r.bound] !== null);
/** Les consignes qui n'ont pas leur case dans le formulaire. */
export const otherRequirements = (state: BriefFormState) => state.requirements.filter((r) => !ruleOf(r));

/** Les consignes données : les cases, puis celles qui ont été lues. Une case non modifiée garde la source de sa lecture. */
export function givenRequirements(state: BriefFormState): Requirement[] {
  const typed = RULES.flatMap(({ subject, bound, level }): Requirement[] => {
    const value = optional(state.rules[subject]);
    if (value === null || Number.isNaN(value)) return [];
    const read = state.requirements.find((r) => r.subject === subject && r[bound] === value);
    return [read ?? { id: `form-${subject}`, subject, typology: null, min: null, max: null, [bound]: value, text: "", level, source: { kind: "user", label: "", quote: "", page: null, date: null } }];
  });
  return [...typed, ...otherRequirements(state)];
}
/** Reporte une liste de consignes dans le formulaire : chacune dans sa case, si elle en a une. */
export const withRequirements = (state: BriefFormState, requirements: Requirement[]): BriefFormState => ({
  ...state,
  requirements,
  rules: Object.fromEntries(
    RULES.map(({ subject, bound }) => {
      const value = requirements.find((r) => r.subject === subject && r[bound] !== null)?.[bound];
      return [subject, value === undefined || value === null ? "" : formatNumber(value)];
    }),
  ) as BriefFormState["rules"],
});
/** Toutes les consignes, objectifs du programme compris. */
export function requirementsOf(state: BriefFormState): Requirement[] {
  const known = givenRequirements(state);
  if (!state.keepsGoals || state.toStudy) return known;
  let n = 0;
  const source: Source = { kind: "user", label: "Programme de départ", quote: "", page: null, date: null };
  const mix = byTypology((t) => parseFrenchNumber(state.mix[t]) || 0);
  const floors = parseFrenchNumber(state.floorCount);
  const goals = [
    ...(TYPOLOGIES.some((t) => mix[t] > 0) ? goalsFrom({ kind: "mix", mix }, source, () => `goal-${++n}`) : []),
    ...(floors > 0 ? goalsFrom({ kind: "floors", count: floors }, source, () => `goal-${++n}`) : []),
  ];
  // Une règle écrite passe avant un objectif tiré du formulaire.
  return mergeRequirements(goals, known);
}

const outlineOf = ({ land }: BriefFormState) => {
  if (land.facts) return { outline: land.facts.outline, assumedShape: false };
  const [area, width, depth] = [optional(land.area), optional(land.width), optional(land.depth)];
  if (width !== null && depth !== null) return { outline: rectangle(width, depth), assumedShape: false };
  return area === null ? null : { outline: assumedOutline(area), assumedShape: true };
};
/** Le terrain décrit, ou `null` s'il manque ou ne peut pas se dessiner. */
export function siteOf(state: BriefFormState): Site | null {
  const shape = outlineOf(state);
  if (!shape || landErrors(state).length > 0) return null;
  const { parking, reference, street, facts } = state.land;
  if (facts) return newSite({ ...facts, parking }, requirementsOf(state));
  const site = newSite({ ...shape, parking, reference: reference.trim(), latitude: latitudeOfCommune(state.communeCode) }, requirementsOf(state));
  return street === "" ? site : { ...site, north: northFromStreet(site, Number(street)) };
}
function landErrors(state: BriefFormState): [string, string][] {
  const { area, width, depth, facts } = state.land;
  if (facts) return [];
  const errors = Object.entries({ area, width, depth }).flatMap(([key, text]): [string, string][] => (Number.isNaN(optional(text)) ? [[`land.${key}`, "Indiquez un nombre."]] : []));
  if (errors.length > 0) return errors;
  if (width.trim() !== "" && depth.trim() === "") return [["land.depth", "Indiquez aussi la profondeur."]];
  if (depth.trim() !== "" && width.trim() === "") return [["land.width", "Indiquez aussi la largeur."]];
  const shape = outlineOf(state);
  const problem = shape && outlineProblem(shape.outline);
  return problem ? [[shape.assumedShape ? "land.area" : "land.width", problem]] : [];
}
function ruleErrors(state: BriefFormState): [string, string][] {
  return RULES.flatMap(({ subject, bound }): [string, string][] => {
    const value = optional(state.rules[subject]);
    if (value === null) return [];
    const problem = Number.isNaN(value) ? "Indiquez un nombre." : requirementProblem({ subject, typology: null, min: null, max: null, [bound]: value, text: "" });
    return problem ? [[`rules.${subject}`, problem]] : [];
  });
}

/** La parcelle choisie sur la carte. C'est elle qui dit dans quelle commune se trouve le projet. */
export const withParcel = (state: BriefFormState, facts: LandFacts): BriefFormState => {
  const code = communeOfParcel(facts.land.commune.code);
  return { ...state, ...(code === state.communeCode ? {} : { city: facts.land.commune.name || state.city, communeCode: code }), land: { ...state.land, facts } };
};

/** Vrai si l'utilisateur a donné quelque chose sur son terrain ou ses règles. */
export const hasLand = ({ land, rules }: BriefFormState) => Object.entries(land).some(([key, value]) => key !== "parking" && value !== "" && value !== null) || Object.entries(rules).some(([key, value]) => key !== "units" && value !== "");

/** Les hypothèses de travail que l'étude ajoutera aux règles données. */
export const assumptionsFor = (state: BriefFormState) => workingAssumptions(requirementsOf(state));

export function toBriefInput(state: BriefFormState) {
  const requirements = requirementsOf(state);
  return {
    name: state.name,
    city: state.city,
    communeCode: state.communeCode,
    brief: state.brief,
    floorCount: state.toStudy ? 1 : parseFrenchNumber(state.floorCount),
    // Une case vide compte pour zéro logement.
    mix: byTypology((t) => optional((state.toStudy ? state.shares : state.mix)[t]) ?? 0),
    areas: byTypology((t) => parseFrenchNumber(state.areas[t])),
    commonArea: optional(state.commonArea),
    pricePerSqm: optional(state.pricePerSqm),
    budget: optional(state.budget),
    site: siteOf(state),
    requirements: state.toStudy && state.completes ? [...requirements, ...workingAssumptions(requirements)] : requirements,
    toStudy: state.toStudy,
  };
}

export function validateBrief(state: BriefFormState): Record<string, string> {
  const result = projectBriefSchema.safeParse(toBriefInput(state));
  const errors = { ...(result.success ? {} : briefErrors(result.error)), ...Object.fromEntries([...landErrors(state), ...ruleErrors(state)]) };
  // Le terrain manque parce qu'il est mal saisi : la case concernée le dit déjà.
  if (errors["land.width"] || errors["land.depth"]) delete errors.site;
  if (errors.site) {
    errors["land.area"] ??= errors.site;
    delete errors.site;
  }
  return errors;
}

/** Programme affiché dans l'aperçu dès que les données chiffrées sont complètes. */
export function previewProgram(state: BriefFormState): Program | null {
  if (state.toStudy) return null;
  const result = projectBriefSchema.safeParse({
    ...toBriefInput(state),
    name: "Aperçu",
    city: "Aperçu",
    brief: "",
  });
  if (!result.success) return null;
  let n = 0;
  return programFromBrief(result.data, () => `preview-${++n}`);
}

export const totalUnits = (state: BriefFormState) =>
  TYPOLOGIES.reduce((sum, t) => sum + (parseFrenchNumber(state.mix[t]) || 0), 0);

/**
 * Reporte dans le formulaire ce qui a été lu et coché. Les chiffres du programme remplissent leurs
 * cases ET deviennent des objectifs : on saura ensuite, à chaque modification, si l'on s'en éloigne.
 */
export function withReading(state: BriefFormState, reading: BriefReading, kept: { readings: ReadonlySet<number>; notes: ReadonlySet<number> }, base: Pick<Source, "kind" | "label">): BriefFormState {
  const next: BriefFormState = { ...state, mix: { ...state.mix }, areas: { ...state.areas }, land: { ...state.land }, rules: { ...state.rules } };
  const added: Requirement[] = [];
  reading.readings.forEach(({ found, quote, page }, i) => {
    if (!kept.readings.has(i)) return;
    const source: Source = { ...base, quote, page, date: null };
    if (found.kind === "requirement") added.push({ ...found.requirement, source });
    else added.push(...goalsFrom(found, source));
    fill(next, found);
  });
  added.push(...reading.unread.filter((_, i) => kept.notes.has(i)).map((u) => noteFrom(u, { ...base, date: null })));
  next.requirements = mergeRequirements(state.requirements, added);
  for (const requirement of added) {
    const rule = ruleOf(requirement);
    if (rule) next.rules[rule.subject] = formatNumber(requirement[rule.bound]!);
  }
  const shares = added.filter((r) => r.subject === "typology_share" && r.typology && r.min !== null);
  if (shares.length > 0) next.shares = byTypology((t) => formatNumber(shares.find((r) => r.typology === t)?.min ?? 0));
  // Un terrain sans nombre de logements par type : c'est à l'étude de trouver le programme.
  if (outlineOf(next) && TYPOLOGIES.every((t) => !(parseFrenchNumber(next.mix[t]) > 0))) next.toStudy = true;
  return next;
}
function fill(state: BriefFormState, found: Found) {
  switch (found.kind) {
    case "mix":
      state.mix = byTypology((t) => String(found.mix[t] ?? 0));
      state.shares = byTypology((t) => String(Math.round(((found.mix[t] ?? 0) / mixTotal(found.mix)) * 100)));
      return;
    case "floors":
      state.floorCount = String(found.count);
      return;
    case "unit_area":
      state.areas[found.typology] = formatNumber(found.area);
      return;
    case "price":
      state.pricePerSqm = formatNumber(found.value);
      return;
    case "budget":
      state.budget = formatNumber(found.value);
      return;
    case "site_area":
      state.land.area = formatNumber(found.area);
      return;
    case "site_size":
      state.land = { ...state.land, width: formatNumber(found.width), depth: formatNumber(found.depth) };
      return;
    case "street_side":
      state.land.street = String(found.azimuth);
      return;
    case "parking_mode":
      state.land.parking = found.mode;
      return;
    case "study":
      state.toStudy = true;
      return;
    case "place":
      state.city = found.name;
      state.communeCode = null;
      return;
  }
}
