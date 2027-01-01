import { applyChange, combineRequests, type ChangeRequest, type Operation } from "../changes";
import { TYPOLOGIES, byTypology, formatArea, plural, type ByTypology, type Program, type Typology } from "../program";
import { neighbour } from "./examples";
import type { Clarify, Understood } from "./interpretation";
import { interpretLocally } from "./local-interpreter";
import type { KnownScenario } from "./local-scenarios";
import { levelNamed, NOTHING_POINTED, unitsNamed, type Pointed } from "./local-units";
import { normalize } from "./normalize";
import { sayRequest } from "./say-request";

/*
 * La suite d'une demande, SANS IA : « plutôt 2 », « et enlève 2 T4 aussi », « pareil pour les T3 »,
 * « encore ». Ces phrases n'ont de sens qu'avec la demande d'avant : celle qui attend une décision,
 * ou celle qui vient d'être acceptée. Le résultat est une demande complète, réécrite en une phrase.
 */
export interface Thread {
  /** Le programme affiché. */
  program: Program;
  /** La demande qui attend une décision. */
  pending: ChangeRequest | null;
  /** La dernière demande acceptée, si c'est elle qui a donné le programme affiché. */
  accepted: ChangeRequest | null;
}
export type FollowUp = { kind: "change"; request: ChangeRequest; assumption: string | null; prompt: string | null } | Clarify;

const clarify = (question: string, suggestions: string[] = []): Clarify => ({ kind: "clarify", question, suggestions: suggestions.slice(0, 3) });
const toCount = (value: string) => (/^une?$/.test(value) ? 1 : Number(value));
const END = "(?:[\\s,]*(?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*$";

const COUNT = "\\d+(?:\\.\\d+)?|une?";
const SAY_AGAIN = "(?:(?:non|oui|ok|mais|et|bon|ou|alors|hum|euh|en fait|finalement|plutot|disons|seulement|juste|que|pas plus de|a la place|on va dire)[ ,]+)*";
const PUT = "(?:(?:met(?:s|tre|tez)|fai(?:s|re|tes)|pren(?:ds|dre|ez)|passe[rz]?|gard(?:e|er|ez)|retiens|descends|monte)(?:[ -](?:en|les|la|le))?(?: (?:plutot|seulement|juste|finalement))? ?(?:a |en |pour |sur )?)?";
const AFTERWARDS = "(?:[ ,]+(?:plutot|seulement|suffi(?:t|sent|ra|rait|raient)|finalement|a la place|au lieu de .+|en tout))*";
/** « Plutôt 2 », « finalement 3 T4 », « mets-en 5 », « plutôt des T4 », « plutôt au R+2 ». */
const AMEND = new RegExp(
  `^(?<before>${SAY_AGAIN}${PUT})(?:(?:les |des |en |un |une )?(?:(?<count>${COUNT}) )?(?:en )?(?<type>t[1-5])|(?<number>${COUNT}) ?(?<unit>m2|%|pour ?cent|niveaux|logements)?|(?<level>(?:au|a l|dans le|sur le) .+?))(?<after>${AFTERWARDS})${END}`,
);
const AGAIN = "(?:encore|(?:re)?fai(?:s|re|tes)(?:[ -](?:le|la))?(?: la)? (?:encore|meme chose|pareil)|(?:la |le )?meme (?:chose|traitement)|pareil(?:lement)?|idem|recommence[rz]?|refai(?:s|re|tes)(?:[ -](?:le|la|ca))?)";
const REPEAT = new RegExp(`^(?:(?:et|ok|oui|parfait|super|tres bien)[ ,]+)*${AGAIN}(?: encore)?(?: une fois)?(?: (?<count>${COUNT})(?: (?<type>t[1-5])| ?(?<unit>m2|%))?(?: de plus)?)?(?:(?: (?:pour|avec|sur))? (?<for>(?:les |des |le |la |l |au |a l |ce |cet |celui|t[1-5]|[a-z]{1,2}\\d{3,4}).*?))?${END}`);
const MORE = new RegExp(`^(?:(?:et|ok|oui)[ ,]+)*(?<count>${COUNT}) (?<way>de plus|en plus|de moins|en moins)${END}`);
/** « Et enlève 2 T4 », « ajoute aussi 3 T5 » : la demande s'ajoute à celle qui attend. */
const ALSO = /^(?:(?:et|puis|ensuite|en plus|avec ca|en meme temps|aussi)[ ,]+)+|[ ,]+(?:aussi|egalement|en meme temps|en plus de (?:ca|cela)|avec)(?=[\s.!?]*$| )/g;

const relative = (o: Operation) => o.action === "update_typology_distribution" || o.action === "adjust_typology_area" || o.action === "add_units";
const mixOf = (changes: ByTypology<number>) => ({
  added: TYPOLOGIES.filter((t) => changes[t] > 0),
  removed: TYPOLOGIES.filter((t) => changes[t] < 0),
});
const change = (request: ChangeRequest, program: Program, assumption: string | null = null): FollowUp => ({ kind: "change", request, assumption, prompt: sayRequest(request, program) });

/** Ce que la suite corrige : une quantité, un type, un niveau. */
interface Amendment {
  count: number | null;
  unit: "m2" | "percent" | "floors" | "units" | null;
  type: Typology | null;
  floor: number | null;
}

/** La même instruction, avec la quantité, le type ou le niveau demandé. `null` : elle n'a pas cette donnée. */
function amend(o: Operation, { count, unit, type, floor }: Amendment): Operation | null {
  const whole = count !== null && Number.isInteger(count) && count > 0 && (unit === null || unit === "units") ? count : null;
  const wrongUnit = count !== null && whole === null;
  switch (o.action) {
    case "update_typology_distribution": {
      const { added, removed } = mixOf(o.changes);
      if (wrongUnit || added.length > 1 || removed.length > 1) return null;
      const [to, from] = [added[0], removed[0]];
      // « Plutôt au R+2 » : des logements ajoutés sans niveau en reçoivent un.
      if (floor !== null) return to && !from && type === null && count === null ? { action: "add_units", typology: to, count: o.changes[to], floor } : null;
      const size = whole ?? Math.abs(o.changes[to ?? from]);
      if (to && from && o.changes[to] !== -o.changes[from]) return null;
      // « Remplace 5 T2 par 5 T3 », puis « plutôt 3 T2 » : on parle de la quantité, pas d'un autre type.
      const nextTo = to && type !== null && type !== from ? type : to;
      const nextFrom = !to && type !== null ? type : from;
      if (type !== null && type === from && whole === null) return null;
      return { action: o.action, changes: byTypology((t) => (t === nextTo ? size : 0) - (t === nextFrom ? size : 0)) };
    }
    case "set_typology_area":
      if (floor !== null || (count !== null && unit !== null && unit !== "m2")) return null;
      return { ...o, typology: type ?? o.typology, area: count ?? o.area };
    case "adjust_typology_area":
      if (floor !== null || unit === "floors" || unit === "units") return null;
      return { ...o, typology: type ?? o.typology, delta: count === null ? o.delta : Math.sign(o.delta) * count, unit: unit === "m2" || unit === "percent" ? unit : o.unit };
    case "set_floor_count":
      return type === null && floor === null && count !== null && Number.isInteger(count) && count > 0 && (unit === null || unit === "floors") ? { ...o, floorCount: count } : null;
    case "set_project_figure":
      return type === null && floor === null && count !== null && (unit === null || (unit === "m2" && o.figure === "common_area")) ? { ...o, value: count } : null;
    case "add_units":
      return wrongUnit ? null : { ...o, count: whole ?? o.count, typology: type ?? o.typology, floor: floor ?? o.floor };
    case "change_units": {
      const { change: what } = o;
      if (what.type === "area" && type === null && floor === null && count !== null && (unit === null || unit === "m2")) return { ...o, change: { type: "area", area: count } };
      if (what.type === "typology" && type !== null && floor === null && (whole === null ? count === null : whole === o.unitIds.length)) return { ...o, change: { type: "typology", typology: type } };
      if (what.type === "floor" && floor !== null && type === null && count === null) return { ...o, change: { type: "floor", floor } };
      return null;
    }
    default:
      return null;
  }
}

/** Corrige la demande entière : une seule de ses instructions doit pouvoir porter ce changement. */
function amendRequest(request: ChangeRequest, by: Amendment): { request: ChangeRequest; was: Operation; now: Operation } | null {
  const candidates = request.operations.flatMap((was, i) => {
    const now = amend(was, by);
    return now ? [{ i, was, now }] : [];
  });
  if (candidates.length !== 1) return null;
  const [{ i, was, now }] = candidates;
  return { request: { ...request, operations: request.operations.map((o, j) => (j === i ? now : o)) }, was, now };
}

/** Ce qu'il reste à faire quand la première version de la demande est déjà appliquée. */
function difference(was: Operation, now: Operation): Operation | null {
  if (was.action === "update_typology_distribution" && now.action === was.action) return { action: was.action, changes: byTypology((t) => now.changes[t] - was.changes[t]) };
  if (was.action === "adjust_typology_area" && now.action === was.action) {
    return was.unit === "m2" && now.unit === "m2" && was.typology === now.typology ? { ...now, delta: now.delta - was.delta } : null;
  }
  if (was.action === "add_units" && now.action === was.action) {
    return was.typology === now.typology && was.floor === now.floor && now.count > was.count ? { ...now, count: now.count - was.count } : null;
  }
  return relative(was) || was.action !== now.action ? null : now;
}

/** La même demande pour un autre type : « pareil pour les T3 ». */
function forType(request: ChangeRequest, type: Typology): ChangeRequest | Clarify | null {
  const [only] = request.operations;
  if (request.operations.length !== 1) return null;
  if (only.action === "update_typology_distribution") {
    const { added, removed } = mixOf(only.changes);
    if (added.length === 1 && removed.length === 1) {
      const n = only.changes[added[0]];
      const others = [neighbour(type), added[0]].filter((t, i, all) => t !== type && all.indexOf(t) === i);
      return clarify(`Par quoi remplacer les ${type} ?`, others.map((t) => `Remplace ${n} ${type} par ${n} ${t}`));
    }
  }
  const same = amend(only, { count: null, unit: null, type, floor: null });
  return same && { ...request, operations: [same] };
}

/** La même demande ailleurs : « pareil pour A103 », « la même chose au R+2 ». */
function elsewhere(request: ChangeRequest, text: string, program: Program, pointed: Pointed): ChangeRequest | Clarify | null {
  const types = [...text.matchAll(/\bt([1-5])\b/g)].map(([, n]) => `T${n}` as Typology);
  if (types.length > 0 && /^(?:(?:les|des|le|un) )?t[1-5](?:(?:, ?| et )(?:(?:les|des) )?t[1-5])*$/.test(text)) {
    let whole: ChangeRequest | null = null;
    for (const type of types) {
      const one = forType(request, type);
      if (one === null || "kind" in one) return one;
      whole = whole ? combineRequests(whole, one) : one;
    }
    return whole;
  }
  const [only] = request.operations;
  if (request.operations.length !== 1) return null;
  const floor = levelNamed(text, program);
  if (floor !== null) return only.action === "add_units" ? { ...request, operations: [{ ...only, floor }] } : null;
  if (only.action !== "change_units") return null;
  const ids = unitsNamed(text, program, pointed);
  return ids === null || "kind" in ids ? ids : { ...request, operations: [{ ...only, unitIds: ids }] };
}

/** « Et un T4 aussi » après « ajoute 2 T3 » : la même demande, avec une autre quantité et un autre type. */
function implied(request: ChangeRequest, text: string, program: Program, pointed: Pointed): ChangeRequest | Clarify | null {
  const units = new RegExp(`^(${COUNT}) (t[1-5])$`).exec(text.replace(/[\s.!?]+$/, ""));
  if (!units) return elsewhere(request, text.replace(/[\s.!?]+$/, ""), program, pointed);
  const [only] = request.operations;
  if (request.operations.length !== 1 || !(only.action === "add_units" || (only.action === "update_typology_distribution" && onlyOneWay(only.changes)))) return null;
  const same = amend(only, { count: toCount(units[1]), unit: null, type: units[2].toUpperCase() as Typology, floor: null });
  return same && { ...request, operations: [same] };
}
const onlyOneWay = (changes: ByTypology<number>) => mixOf(changes).added.length === 0 || mixOf(changes).removed.length === 0;

/** Une suite à la demande précédente, ou `null` : la phrase se suffit à elle-même, ou n'est pas comprise. */
export function interpretFollowUp(
  text: string,
  { program, pending, accepted }: Thread,
  scenarios: readonly KnownScenario[] = [],
  pointed: Pointed = NOTHING_POINTED,
): FollowUp | null {
  const previous = pending ?? accepted;
  if (!previous) return null;
  const sentence = normalize(text);
  const stand = (request: Operation[]): ChangeRequest => ({ operations: request, preserveTotalUnits: false });

  // ─── Ajouter à la demande qui attend ───
  const rest = sentence.replace(ALSO, (found, offset: number) => (offset === 0 ? "" : " ".repeat(found.endsWith(" ") ? 1 : 0))).trim();
  if (pending && rest !== sentence && !AMEND.test(sentence) && !REPEAT.test(sentence)) {
    const alone = (on: Program) => interpretLocally(rest, on, scenarios, pointed);
    const after = applyChange(program, pending);
    let more: Understood | null = alone(after.ok ? after.program : program);
    // Un logement se désigne sur la maquette affichée, pas sur celle que la demande donnerait.
    if (more?.kind === "change" && more.request.operations.some((o) => o.action === "change_units")) more = alone(program);
    // « Et un T4 aussi », « et A105 aussi » : le verbe est celui de la demande d'avant.
    const same = more?.kind === "change" ? null : implied(pending, rest, program, pointed);
    if (same && "kind" in same) return same;
    const added = more?.kind === "change" ? more : same && { request: same, assumption: null };
    if (added) {
      const both = combineRequests(pending, added.request);
      return both ? change(both, program, ["J'ajoute cette demande à la précédente.", added.assumption].filter(Boolean).join(" ")) : clarify("Ces deux demandes s'annulent : il n'y aurait plus rien à changer.");
    }
  }

  // ─── Encore, pareil ───
  const again = REPEAT.exec(sentence)?.groups ?? MORE.exec(sentence)?.groups;
  if (again) {
    const count = again.count ? toCount(again.count) : null;
    if (again.for) {
      const same = elsewhere(previous, again.for, program, pointed);
      if (same === null || "kind" in same) return same;
      if (!pending) return change(same, program);
      const both = combineRequests(pending, same);
      return both && change(both, program, "J'ajoute cette demande à la précédente.");
    }
    const less = /moins/.test(again.way ?? "");
    const only = previous.operations.length === 1 ? previous.operations[0] : null;
    if (pending) {
      if (count === null || again.type || again.unit || !only || !relative(only)) {
        return again.way ? null : clarify("Cette proposition attend votre décision. Acceptez-la d'abord, ou corrigez-la : « plutôt 3 », « plutôt des T4 ».");
      }
      const size = sizeOf(only);
      const next = size === null ? null : amendRequest(pending, { count: size + (less ? -count : count), unit: null, type: null, floor: null });
      return next && change(next.request, program);
    }
    if (!only || !relative(only)) return again.way ? null : clarify("C'est déjà appliqué. Que voulez-vous changer maintenant ?");
    const by: Amendment = { count, unit: again.unit === "m2" ? "m2" : again.unit ? "percent" : null, type: again.type ? (again.type.toUpperCase() as Typology) : null, floor: null };
    const next = count === null ? previous : (amendRequest(previous, by)?.request ?? null);
    if (!next) return null;
    return change(less ? stand(next.operations.map(opposite)) : next, program);
  }

  // ─── Plutôt ───
  const found = AMEND.exec(sentence)?.groups;
  if (!found) return null;
  const marked = Boolean(found.before.trim() || found.after.trim());
  // « 3 » répond à une proposition ; « 3 T4 » seul peut vouloir dire autre chose.
  if (!marked && (!pending || found.type || found.level)) return null;
  const floor = found.level ? levelNamed(found.level, program) : null;
  if (found.level && floor === null) return null;
  const said = found.count ?? found.number;
  const by: Amendment = {
    count: said ? toCount(said) : null,
    unit: found.unit === undefined ? null : found.unit === "m2" ? "m2" : found.unit === "niveaux" ? "floors" : found.unit === "logements" ? "units" : "percent",
    type: found.type ? (found.type.toUpperCase() as Typology) : null,
    floor,
  };
  const amended = amendRequest(previous, by);
  if (!amended) return null;
  if (pending) return change(amended.request, program);
  const left = difference(amended.was, amended.now);
  if (!left) return null;
  if (left.action === "update_typology_distribution" && TYPOLOGIES.every((t) => left.changes[t] === 0)) return clarify("C'est déjà ce que vous avez accepté : rien à changer.");
  return change(stand([left]), program, relative(amended.was) ? "La demande précédente est déjà appliquée : voici ce qu'il faut changer pour arriver à ce résultat." : null);
}

/** La quantité que l'on peut augmenter ou diminuer, ou `null`. */
export function sizeOf(o: Operation): number | null {
  if (o.action === "add_units") return o.count;
  if (o.action === "adjust_typology_area") return Math.abs(o.delta);
  if (o.action !== "update_typology_distribution") return null;
  const { added, removed } = mixOf(o.changes);
  if (added.length > 1 || removed.length > 1 || (added[0] && removed[0] && o.changes[added[0]] !== -o.changes[removed[0]])) return null;
  return Math.abs(o.changes[added[0] ?? removed[0]]);
}

const opposite = (o: Operation): Operation => {
  if (o.action === "update_typology_distribution") return { ...o, changes: byTypology((t) => 0 - o.changes[t]) };
  return o.action === "adjust_typology_area" ? { ...o, delta: -o.delta } : o;
};

/** Ce qu'un curseur − / + peut régler sur une demande simple : la quantité, ses bornes et son unité. */
export interface Quantity {
  value: number;
  min: number;
  max: number;
  /** « 5 logements », « 50 m² » */
  label: string;
}

export function quantityOf({ operations }: ChangeRequest, program: Program): Quantity | null {
  // « … et répartis-les sur les étages » accompagne la quantité, sans en être une autre.
  const [o, ...others] = operations.filter(({ action }) => action !== "redistribute_floors" && action !== "lock_total_units");
  if (!o || others.length > 0) return null;
  const count = (t: Typology) => program.units.filter((u) => u.typology === t).length;
  switch (o.action) {
    case "update_typology_distribution": {
      const value = sizeOf(o);
      const from = TYPOLOGIES.find((t) => o.changes[t] < 0);
      return value === null ? null : { value, min: 1, max: from ? count(from) : 50, label: plural(value, "logement") };
    }
    case "add_units":
      return { value: o.count, min: 1, max: 50, label: plural(o.count, "logement") };
    case "set_typology_area":
      return { value: o.area, min: 10, max: 200, label: formatArea(o.area) };
    case "adjust_typology_area":
      return { value: Math.abs(o.delta), min: 1, max: 50, label: o.unit === "m2" ? formatArea(Math.abs(o.delta)) : `${Math.abs(o.delta)} %` };
    case "set_floor_count":
      return { value: o.floorCount, min: 1, max: 20, label: plural(o.floorCount, "niveau", "niveaux") };
    case "change_units":
      return o.change.type === "area" ? { value: o.change.area, min: 10, max: 200, label: formatArea(o.change.area) } : null;
    default:
      return null;
  }
}

/** La même demande avec une autre quantité : le bouton − / + d'une proposition. */
export function withQuantity(request: ChangeRequest, value: number): ChangeRequest | null {
  return amendRequest(request, { count: value, unit: null, type: null, floor: null })?.request ?? null;
}

const RANKS: [RegExp, number][] = [
  [/^(?:premiere?|1(?:re|ere|er)?)$/, 0],
  [/^(?:deuxieme|seconde?|2(?:e|eme|nde?)?)$/, 1],
  [/^(?:troisieme|3(?:e|eme)?)$/, 2],
  [/^(?:quatrieme|4(?:e|eme)?)$/, 3],
];
const CHOICE = new RegExp(
  `^(?:(?:ok|oui|non|alors|bon|plutot|finalement)[ ,]+)*(?:(?<keep>je (?:prefere|choisis|prends|garde|retiens|veux)|gard[a-z]*|choisi[a-z]*|pren[a-z]*|appliqu[a-z]*|retien[a-z]*|valid[a-z]*|adopt[a-z]*)|(?<look>(?:re)?montr[a-z]*|voir|vois|essa[iy][a-z]*|affich[a-z]*))?(?:[ -]moi)? ?(?:(?:la|le|celle|celui) )?(?:(?:variante|solution|proposition|idee|option|numero|n) )*(?<rank>premiere?|deuxieme|seconde?|troisieme|quatrieme|derniere?|[1-4](?:re|ere|er|e|eme|nde?)?|(?:celle|celui)[ -](?:la|ci)|ca|cela)${END}`,
);

/**
 * « La première », « garde la 2 », « plutôt la dernière » : le rang choisi dans une liste, à partir
 * de zéro. `current` est celui que l'on regarde : « garde celle-là ». `null` si la phrase dit autre chose.
 */
export function interpretChoice(text: string, count: number, current: number | null = null): { rank: number; keep: boolean } | null {
  const found = CHOICE.exec(normalize(text))?.groups;
  if (!found) return null;
  const rank = /^(?:ce|ca)/.test(found.rank) ? current : found.rank.startsWith("dernier") ? count - 1 : (RANKS.find(([pattern]) => pattern.test(found.rank))?.[1] ?? null);
  return rank !== null && rank < count ? { rank, keep: Boolean(found.keep) } : null;
}

/**
 * La réponse à une question de l'assistant : « de 5 m² » après « De combien l'agrandir ? ».
 * Rend les phrases entières à essayer, dans l'ordre ; aucune n'est devinée au-delà des mots dits.
 */
export function completeAnswer(text: string, asked: { said: string; suggestions: readonly string[] }): string[] {
  const words = (t: string) => ` ${normalize(t).replace(/[.!?,]+/g, " ").replace(/\s+/g, " ").trim()} `;
  const given = words(text);
  if (given.trim().split(" ").length > 6) return [];
  // « A102 », quand on demandait de quel logement il s'agit.
  const label = /^ (?:(?:c est |de |du |au )?(?:le |l )?(?:logements )?)([a-z]{1,2}\d{3,4}) $/.exec(given)?.[1].toUpperCase();
  if (label) return [asked.said.replace(/\b(?:ce|cet) (?:logement|appartement|appart|t[1-5])\b|\bcelui[- ](?:ci|l[àa])/i, label).replace(/-l[ea]\b/i, ` ${label}`)];
  // « La chambre 1 », « la 2 », « la première » : une seule des réponses proposées convient.
  const core = given.replace(/^ (?:(?:dans|vers|avec|de|pour|plutot|oui|celui|celle) )*(?:(?:la|le|les|l|une?) )?/, " ");
  const named = [given, core].map((g) => asked.suggestions.filter((s) => words(s).includes(g))).find((found) => found.length === 1) ?? [];
  const rank = named.length === 0 ? interpretChoice(text, asked.suggestions.length, null)?.rank : undefined;
  return [...named, ...(rank === undefined ? [] : [asked.suggestions[rank]]), `${asked.said.replace(/[\s.!?]+$/, "")} ${text}`];
}
