import { mergeRequirements, requirementProblem, type Requirement, type Source, type Subject } from "../requirements/schema";
import type { Constraint, Land } from "../site/land";
import { rulesInLabel } from "./facts";
import { candidateRequirement, type Candidate, type RegulationReading, type Topic } from "./regulation";

/*
 * Les règles d'urbanisme d'un terrain, une par une : ce qui est retenu, ce que le règlement propose,
 * et ce qui reste à saisir. Rien n'est retenu sans l'utilisateur.
 */
export interface RuleField {
  subject: Subject;
  side: "min" | "max";
  label: string;
}
/** `fields` : ce qui se saisit à la main. */
export const TOPIC_RULES: Record<Topic, { label: string; subjects: Subject[]; fields: RuleField[] }> = {
  height: {
    label: "Hauteur",
    subjects: ["height", "floors"],
    fields: [{ subject: "height", side: "max", label: "Hauteur maximale (m)" }, { subject: "floors", side: "max", label: "Niveaux au plus" }],
  },
  footprint: { label: "Emprise au sol", subjects: ["footprint_share", "footprint_area"], fields: [{ subject: "footprint_share", side: "max", label: "Au plus (% du terrain)" }] },
  street: { label: "Retrait sur la rue", subjects: ["street_setback"], fields: [{ subject: "street_setback", side: "min", label: "Au moins (m)" }] },
  boundary: {
    label: "Retrait sur les limites",
    subjects: ["boundary_setback", "boundary_height"],
    fields: [{ subject: "boundary_setback", side: "min", label: "Au moins (m)" }, { subject: "boundary_height", side: "min", label: "Part de la hauteur (0,5 pour H/2)" }],
  },
  gap: { label: "Entre bâtiments", subjects: ["building_gap"], fields: [{ subject: "building_gap", side: "min", label: "Au moins (m)" }] },
  green: { label: "Espaces verts", subjects: ["green_share"], fields: [{ subject: "green_share", side: "min", label: "Au moins (% du terrain)" }] },
  parking: { label: "Stationnement", subjects: ["parking_per_unit", "parking_spaces"], fields: [{ subject: "parking_per_unit", side: "min", label: "Places par logement" }] },
};

export const requirementsOn = (topic: Topic, requirements: readonly Requirement[]) => requirements.filter((r) => TOPIC_RULES[topic].subjects.includes(r.subject));

/** Les zones du plan qui touchent le terrain, la plus grande d'abord. */
export const zonesOf = (land: Land | null): Constraint[] => (land?.constraints ?? []).filter((c) => c.kind === "zoning" && c.code !== "" && c.code !== "RNU");

/** Une valeur proposée, avec le texte dont elle vient. */
export interface Offer extends Pick<Candidate, "subject" | "min" | "max" | "quote"> {
  page: number | null;
  /** Le document ou la carte. */
  from: Pick<Source, "label" | "date">;
}
export interface TopicOffers {
  main: Offer[];
  /** Annexes, extensions, autres secteurs : à part, pour ne pas les confondre. */
  special: Offer[];
}
export function offersOn(topic: Topic, reading: RegulationReading | null, document: Pick<Source, "label" | "date">, land: Land | null): TopicOffers {
  const onMap = (land?.constraints ?? []).flatMap((c) =>
    rulesInLabel(c)
      .filter((rule) => TOPIC_RULES[topic].subjects.includes(rule.subject))
      .map((rule): Offer => ({ ...rule, quote: c.label, page: null, from: { label: `Plan de zonage, ${c.source}`, date: c.date } })),
  );
  const candidates = reading?.topics.find((t) => t.topic === topic)?.candidates ?? [];
  const toOffer = ({ subject, min, max, quote, page }: Candidate): Offer => ({ subject, min, max, quote, page, from: document });
  return {
    main: [...onMap, ...candidates.filter((c) => !c.isSpecial && !c.isElsewhere).map(toOffer)],
    special: candidates.filter((c) => c.isSpecial || c.isElsewhere).map(toOffer),
  };
}

export const isChosen = ({ subject, min, max, quote }: Offer, requirements: readonly Requirement[]) =>
  requirements.some((r) => r.subject === subject && r.min === min && r.max === max && r.source.quote === quote.slice(0, 400));

/** Retient une valeur lue : elle remplace celle du même sujet. */
export const choose = (requirements: readonly Requirement[], { from, page, ...offer }: Offer, id: string): Requirement[] => {
  const requirement = candidateRequirement({ ...offer, page: page ?? 1 }, from, id);
  return mergeRequirements(requirements, [{ ...requirement, source: { ...requirement.source, page } }]);
};

/** Une valeur tapée à la main. `null` la retire. Rend un message si elle n'est pas possible. */
export function typeRule(requirements: readonly Requirement[], { subject, side }: RuleField, value: number | null, id: string): Requirement[] | string {
  const known = requirements.find((r) => r.subject === subject);
  const other = side === "min" ? "max" : "min";
  const next: Requirement = {
    id: known?.id ?? id, subject, typology: null, min: null, max: null, text: "", level: "required",
    [other]: known?.[other] ?? null,
    [side]: value,
    source: { kind: "user", label: "", quote: "", page: null, date: null },
  };
  if (next.min === null && next.max === null) return requirements.filter((r) => r !== known);
  return requirementProblem(next) ?? mergeRequirements(requirements, [next]);
}

export type RuleState = "chosen" | "typed" | "assumed" | "offered" | "free" | "missing";
/** Où en est une règle, en un mot : la liste se lit d'un coup d'œil. */
export function ruleState(topic: Topic, requirements: readonly Requirement[], reading: RegulationReading | null, offers: TopicOffers): { state: RuleState; text: string } {
  const own = requirementsOn(topic, requirements);
  if (own.some((r) => r.source.kind === "assumption")) return { state: "assumed", text: "Hypothèse de travail" };
  if (own.some((r) => r.source.quote !== "")) return { state: "chosen", text: "Choisie dans un texte" };
  if (own.length > 0) return { state: "typed", text: "Saisie" };
  if (offers.main.length > 0) return { state: "offered", text: offers.main.length === 1 ? "1 valeur à confirmer" : `${offers.main.length} valeurs possibles` };
  if (reading?.topics.find((t) => t.topic === topic)?.isFree) return { state: "free", text: "Non réglementé, d'après le texte" };
  return { state: "missing", text: reading ? "Pas trouvée : à saisir" : "À renseigner" };
}
