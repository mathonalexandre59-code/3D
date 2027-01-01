import { layoutBuilding, type PlacedUnit } from "../building";
import type { ChangeRequest, Operation, UnitChange } from "../changes";
import { floorLabel, formatArea, plural, roundTo2, type Program, type Typology } from "../program";
import type { Clarify, Understood } from "./interpretation";
import { normalize } from "./normalize";

/*
 * Des logements désignés un par un, SANS IA : « ce logement » (choisi sur la maquette), « A102 et
 * A103 », « les T2 du R+1 ». Comme ailleurs, une phrase est comprise en entier, ou pas du tout, et
 * l'assistant dit toujours quels logements il a retenus.
 */

/** Ce que l'utilisateur a sous les yeux : de quoi comprendre « ce logement » et « cet étage ». */
export interface Pointed {
  /** Le logement choisi sur la maquette, ou ouvert. */
  unitId: string | null;
  /** Le niveau montré seul. */
  floor: number | null;
  /** Les logements de la dernière demande : « agrandis-les ». */
  recent: readonly string[];
}
export const NOTHING_POINTED: Pointed = { unitId: null, floor: null, recent: [] };

/** Les phrases que l'IA peut écrire. Un test vérifie que les règles les comprennent toutes. */
export const UNIT_FORMS = [
  "Transforme {logement} en {type}",
  "Passe {logement} à {nombre} m²",
  "Agrandis {logement} de {nombre} m²",
  "Réduis {logement} de {nombre} m²",
  "Supprime {logement}",
  "Déplace {logement} au {niveau}",
  "Ajoute {nombre} {type} au {niveau}",
] as const;

/** Demandé quand « ce logement » ne désigne rien à l'écran. */
export const WHICH_UNIT = "De quel logement parlez-vous ? Cliquez dessus dans la maquette, ou donnez son numéro.";

const END = "(?:[\\s,]*(?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*";
const LABEL = "[a-z]{1,2}\\d{3,4}";
const LEVEL = "(?:r\\+\\d+|rdc|dernier niveaux)";
const TO_LEVEL = `(?:au|a l|a la|sur le|sur l|dans le|vers le) (?:niveaux )?(?<to>${LEVEL})|(?:a|dans|sur) (?<here>(?:cet|ce) niveaux)`;
const TYPE = "t[1-5]";
const COUNT = "\\d+|une?";

const CONVERT = "(?:transforme|converti|change|passe|met|remplace|fai)[a-z]*";
const RESIZE = "(?:passe|met|fixe|regle|porte|modifie|change|ramene|agrandi|redui|augmente|diminue|retreci)[a-z]*";
const REMOVE = "(?:retire|supprime|enleve|ote)[rz]?";
const MOVE = "(?:deplace|passe|met|monte|descend|place|installe|remonte|redescend)[a-z]*";
const ADD = "(?:r?ajoute|cree|met|prevoi|place|installe|fai)[a-z]*";
/** « Agrandis-le » : le pronom est collé au verbe. */
const WHICH = "(?<which>-(?:le|la|les)| .+?)";

const clarify = (question: string, suggestions: string[] = []): Clarify => ({ kind: "clarify", question, suggestions: suggestions.slice(0, 3) });
const toCount = (value: string) => (/^une?$/.test(value) ? 1 : Number(value));
const list = (names: readonly string[]) => names.join(", ").replace(/, ([^,]*)$/, " et $1");
/** « A104, A105 et A106 », « A001, A002… et 9 autres » */
const labelsOf = (units: readonly PlacedUnit[]) =>
  list(units.length > 8 ? [...units.slice(0, 6).map((u) => u.label), `${units.length - 6} autres`] : units.map((u) => u.label));

type UnitsUnderstood = Extract<Understood, { kind: "change" | "clarify" }>;
interface Target {
  units: PlacedUnit[];
  /** Ce que l'on a retenu, quand la phrase ne nommait pas les logements : « A104 et A105 ». */
  note: string | null;
}
const isTarget = (value: Target | Clarify | null): value is Target => value !== null && "units" in value;

interface Scene {
  program: Program;
  units: PlacedUnit[];
  pointed: Pointed;
}

const levelOf = (text: string, { program }: Scene) => (text === "rdc" ? 0 : text.startsWith("r+") ? Number(text.slice(2)) : program.floorCount - 1);
const noLevel = (floor: number, { program }: Scene) => clarify(`Le bâtiment n'a pas de niveau ${floorLabel(floor)} : il va du RDC au ${floorLabel(program.floorCount - 1)}.`);
const describe = (u: PlacedUnit) => `${u.label}, ${u.typology} de ${formatArea(u.area)} au ${floorLabel(u.floor)}`;

/** Ce que l'utilisateur a choisi, pour l'IA : « A102, T2 de 47 m² au R+1 ». `null` : rien. */
export function describePointed(program: Program, { unitId, floor }: Pick<Pointed, "unitId" | "floor">): string | null {
  const unit = unitId === null ? undefined : layoutBuilding(program).units.find((u) => u.unitId === unitId);
  const parts = [unit && `logement ${describe(unit)}`, floor !== null && floor < program.floorCount && `niveau ${floorLabel(floor)}`].filter(Boolean);
  return parts.length > 0 ? parts.join(" ; ") : null;
}

const THIS = /^(?:(?:ce|cet|cette) (?<kind>logements|t[1-5])(?:[ -]?(?:la|ci)| selectionnee?| choisie?)?|(?:celui|celle)[ -](?:la|ci)|(?:le )?logements (?:selectionnee?|choisie?))$/;
const PRONOUN = /^-(?<word>le|la|les)$|^(?:ces logements|ceux[ -](?:la|ci))$/;
const NAMED = new RegExp(`^(?:les |le |l )?(?:logements |t[1-5] )?${LABEL}(?:(?:, ?| et |, et )(?:le |l )?(?:logements )?${LABEL})*$`);
const GROUP = new RegExp(
  `^(?:(?<all>(?:tous |toutes )?les|chaque)|(?:les )?(?<count>${COUNT})) (?<type>${TYPE}|logements)(?: (?:situee?s? |places? )?(?:(?:du|au|de l|a l|sur le|dans le) (?:niveaux )?(?<floor>${LEVEL})|(?:de|a) (?<here>(?:cet|ce) niveaux)))?$`,
);

/**
 * Les logements que ce morceau de phrase désigne. `null` : ce n'est pas une désignation comprise.
 * `retry` réécrit la demande pour d'autres logements, quand il n'y en a pas assez.
 */
function targetOf(text: string, scene: Scene, { anywhere = false, retry }: { anywhere?: boolean; retry?: (which: string) => string } = {}): Target | Clarify | null {
  const { units, pointed } = scene;
  const find = (id: string) => units.find((u) => u.unitId === id);
  const chosen = pointed.unitId === null ? undefined : find(pointed.unitId);
  const recent = pointed.recent.flatMap((id) => find(id) ?? []);

  const one = THIS.exec(text);
  if (one) {
    const unit = chosen ?? (recent.length === 1 ? recent[0] : undefined);
    const kind = one.groups?.kind?.toUpperCase();
    if (!unit) return clarify(WHICH_UNIT, []);
    if (kind?.startsWith("T") && kind !== unit.typology) return clarify(`Le logement choisi est un ${unit.typology}, pas un ${kind} : ${describe(unit)}. Cliquez sur le bon logement, ou donnez son numéro.`);
    return { units: [unit], note: `J'ai compris : ${describe(unit)}.` };
  }
  const pronoun = PRONOUN.exec(text);
  if (pronoun) {
    const several = pronoun.groups?.word === undefined || pronoun.groups.word === "les";
    const meant = several ? recent : chosen ? [chosen] : recent.length === 1 ? recent : [];
    if (meant.length === 0) return null;
    return { units: meant, note: meant.length === 1 ? `J'ai compris : ${describe(meant[0])}.` : `J'ai compris : ${labelsOf(meant)}.` };
  }
  if (NAMED.test(text)) {
    const wanted = [...new Set([...text.matchAll(new RegExp(`\\b${LABEL}\\b`, "g"))].map(([label]) => label.toUpperCase()))];
    const found = wanted.flatMap((label) => units.find((u) => u.label === label) ?? []);
    const unknown = wanted.filter((label) => !found.some((u) => u.label === label));
    if (unknown.length > 0) return clarify(`Je ne trouve pas de logement ${list(unknown)} dans ce scénario. Les numéros se lisent sur la maquette, en choisissant un niveau.`);
    return { units: found, note: null };
  }
  const group = GROUP.exec(text)?.groups;
  if (!group) return null;
  if (!group.floor && !group.here && !anywhere) return null;
  if (group.here && pointed.floor === null) return clarify("De quel niveau parlez-vous ? Choisissez-le à droite de la maquette, ou nommez-le.", [`Montre le ${floorLabel(scene.program.floorCount - 1)}`]);
  const floor = group.floor ? levelOf(group.floor, scene) : group.here ? pointed.floor! : null;
  if (floor !== null && floor >= scene.program.floorCount) return noLevel(floor, scene);
  const type = group.type === "logements" ? null : (group.type.toUpperCase() as Typology);
  const inside = units.filter((u) => (floor === null || u.floor === floor) && (type === null || u.typology === type));
  const what = `${type ?? "logement"}${floor === null ? "" : ` au ${floorLabel(floor)}`}`;
  if (inside.length === 0) return clarify(`Il n'y a aucun ${what}.`);
  if (group.all) return { units: inside, note: `J'ai compris : ${inside.length === 1 ? describe(inside[0]) : `les ${inside.length} ${type ?? "logements"}${floor === null ? "" : ` du ${floorLabel(floor)}`}, ${labelsOf(inside)}`}.` };
  const count = toCount(group.count);
  if (count < 1) return null;
  if (count > inside.length) return clarify(`Il n'y a que ${inside.length} ${type ?? plural(inside.length, "logement").replace(/^\d+ /, "")}${floor === null ? "" : ` au ${floorLabel(floor)}`}.`, retry && type && floor !== null ? [retry(`les ${type} du ${floorLabel(floor)}`)] : []);
  const kept = inside.slice(0, count);
  return { units: kept, note: count === inside.length ? null : `J'ai retenu ${labelsOf(kept)}. Pour en viser d'autres, donnez leur numéro.` };
}

interface Step {
  operations: Operation[];
  notes: (string | null)[];
}
const isStep = (value: Step | Clarify | null): value is Step => value !== null && "operations" in value;
const change = (units: readonly PlacedUnit[], what: UnitChange): Operation => ({ action: "change_units", unitIds: units.map((u) => u.unitId), change: what });

/** Des surfaces différentes donnent une instruction par surface. */
function resize(units: readonly PlacedUnit[], to: (area: number) => number): Operation[] {
  const groups = Map.groupBy(units, (u) => roundTo2(to(u.area)));
  return [...groups].map(([area, same]) => change(same, { type: "area", area }));
}

function interpretStep(sentence: string, scene: Scene): Step | Clarify | null {
  const match = (source: string) => new RegExp(`^${source}${END}$`).exec(sentence)?.groups ?? null;

  // ─── Ajouter à un niveau ───
  const each = match(`${ADD} (?<count>${COUNT}) (?<type>${TYPE})(?: de plus| supplementaires?| en plus)? (?:(?:a|sur|dans) chaque niveaux|par niveaux|(?:a|sur|dans) tous les niveaux)`);
  if (each) {
    const typology = each.type.toUpperCase() as Typology;
    return { operations: Array.from({ length: scene.program.floorCount }, (_, floor) => ({ action: "add_units", typology, count: toCount(each.count), floor })), notes: [] };
  }
  const add = match(`${ADD} (?<list>(?:${COUNT}) ${TYPE}(?:(?:, ?| et )(?:${COUNT}) ${TYPE})*)(?: de plus| supplementaires?| en plus)? (?:${TO_LEVEL})`);
  if (add) {
    if (add.here && scene.pointed.floor === null) return clarify("À quel niveau ? Choisissez-le à droite de la maquette, ou nommez-le.");
    const floor = add.here ? scene.pointed.floor! : levelOf(add.to, scene);
    if (floor >= scene.program.floorCount) return noLevel(floor, scene);
    const wanted = [...add.list.matchAll(new RegExp(`(${COUNT}) (${TYPE})`, "g"))];
    if (wanted.some(([, count]) => toCount(count) < 1)) return null;
    return { operations: wanted.map(([, count, type]) => ({ action: "add_units", typology: type.toUpperCase() as Typology, count: toCount(count), floor })), notes: [] };
  }

  const untyped = match(`${ADD} (?<count>${COUNT}) logements(?: de plus| supplementaires?| en plus)? (?:${TO_LEVEL})`);
  if (untyped && !(untyped.here && scene.pointed.floor === null)) {
    const floor = untyped.here ? scene.pointed.floor! : levelOf(untyped.to, scene);
    if (floor >= scene.program.floorCount) return noLevel(floor, scene);
    return clarify("De quel type ?", ["T2", "T3", "T4"].map((type) => `Ajoute ${toCount(untyped.count)} ${type} au ${floorLabel(floor)}`));
  }

  // ─── Changer de type ───
  const convert =
    match(`${CONVERT}${WHICH} (?:en|par|contre) (?:(?<same>${COUNT}|des|les) )?(?<type>${TYPE})`) ??
    // « Remplace 2 T2 par 2 T3 au R+1 » : le niveau vient à la fin.
    lastLevel(match(`${CONVERT} (?<group>(?:(?:tous |toutes )?les|(?:les )?(?:${COUNT})) ${TYPE}) (?:en|par|contre) (?:(?<same>${COUNT}|des|les) )?(?<type>${TYPE}) (?<level>(?:au|du|a l|de l|de|a|sur le) (?:niveaux )?(?:${LEVEL}|(?:cet|ce) niveaux))`));
  if (convert) {
    const type = convert.type.toUpperCase() as Typology;
    const target = targetOf(convert.which.trim(), scene, { retry: (which) => `Transforme ${which} en ${type}` });
    if (!isTarget(target)) return target;
    // « Remplace les 3 T2 du R+1 par 2 T3 » : ce n'est plus un pour un.
    if (convert.same && !/^(?:des|les)$/.test(convert.same) && toCount(convert.same) !== target.units.length) return null;
    return { operations: [change(target.units, { type: "typology", typology: type })], notes: [target.note] };
  }

  // ─── Changer de surface ───
  const area = match(`(?<verb>${RESIZE})(?: la (?:surface|taille|superficie)(?: habitable)? (?:de|du|des|d))?${WHICH} (?<how>a|de) (?<number>\\d+(?:\\.\\d+)?) ?(?<unit>m2|%|pour ?cent)`);
  if (area) {
    const target = targetOf(area.which.trim(), scene);
    if (!isTarget(target)) return target;
    const value = Number(area.number);
    const down = /^(?:redui|diminu|retreci)/.test(area.verb);
    const up = /^(?:agrandi|augment)/.test(area.verb);
    if (area.how === "a") {
      if (area.unit !== "m2") return null;
      const wrong = target.units.find((u) => (down && value > u.area) || (up && value < u.area));
      if (wrong) return clarify(`Le ${wrong.label} fait ${formatArea(wrong.area)} : ${formatArea(value)}, ce serait ${down ? "l'agrandir" : "le réduire"}. Que voulez-vous faire ?`, [`Passe le ${wrong.label} à ${formatArea(value)}`]);
      return { operations: [change(target.units, { type: "area", area: value })], notes: [target.note] };
    }
    if (!down && !up) return null;
    const sign = down ? -1 : 1;
    const to = (from: number) => (area.unit === "m2" ? from + sign * value : from * (1 + (sign * value) / 100));
    if (target.units.some((u) => to(u.area) <= 0)) return clarify(`Le ${target.units[0].label} ne fait que ${formatArea(target.units[0].area)}.`);
    return { operations: resize(target.units, to), notes: [target.note] };
  }
  const vague = match(`(?<verb>agrandi|redui|retreci|augmente|diminue)[a-z]*(?: la (?:surface|taille|superficie) (?:de|du|des|d))?${WHICH}`);
  if (vague) {
    const target = targetOf(vague.which.trim(), scene);
    if (!isTarget(target)) return target;
    const verb = /^(?:agrandi|augment)/.test(vague.verb) ? "Agrandis" : "Réduis";
    const names = list(target.units.slice(0, 6).map((u) => u.label));
    const first = target.units[0];
    return clarify(
      target.units.length === 1 ? `Le ${first.label} est un ${first.typology} de ${formatArea(first.area)}. De combien ${verb === "Agrandis" ? "l'agrandir" : "le réduire"} ?` : `De combien ${verb === "Agrandis" ? "agrandir" : "réduire"} ${names} ?`,
      target.units.length > 6 ? [] : [3, 5].map((n) => `${verb} ${names} de ${n} m²`),
    );
  }

  // ─── Retirer ───
  const remove = match(`${REMOVE}${WHICH}`);
  if (remove) {
    const target = targetOf(remove.which.trim(), scene, { retry: (which) => `Retire ${which}` });
    if (!isTarget(target)) return target;
    return { operations: [change(target.units, { type: "remove" })], notes: [target.note] };
  }

  // ─── Changer de niveau ───
  const move = match(`${MOVE}${WHICH} (?:${TO_LEVEL})`);
  if (move) {
    if (move.here && scene.pointed.floor === null) return clarify("À quel niveau ? Choisissez-le à droite de la maquette, ou nommez-le.");
    const floor = move.here ? scene.pointed.floor! : levelOf(move.to, scene);
    if (floor >= scene.program.floorCount) return noLevel(floor, scene);
    const which = move.which.trim();
    // Sans niveau de départ, on prend les logements des autres niveaux, là où il y en a le plus.
    const target = targetOf(which, scene) ?? targetOf(which, { ...scene, units: crowdedFirst(scene.units.filter((u) => u.floor !== floor)) }, { anywhere: true });
    if (!isTarget(target)) return target;
    return { operations: [change(target.units, { type: "floor", floor })], notes: [target.note] };
  }
  return null;
}

/** « 2 T2 … au R+1 » devient « 2 T2 du R+1 ». */
function lastLevel(found: Record<string, string> | null): Record<string, string> | null {
  if (!found) return null;
  const level = found.level.replace(/^(?:au|du|a l|de l|sur le) /, "du ").replace(/^a /, "de ");
  return { ...found, which: `${found.group} ${level}` };
}

/** Les logements des niveaux les plus remplis d'abord, un niveau après l'autre. */
function crowdedFirst(units: readonly PlacedUnit[]): PlacedUnit[] {
  const count = (floor: number) => units.filter((u) => u.floor === floor).length;
  const sizes = new Map([...new Set(units.map((u) => u.floor))].map((floor) => [floor, count(floor)]));
  return [...units].sort((a, b) => sizes.get(b.floor)! - sizes.get(a.floor)! || b.floor - a.floor);
}

const VERBS = "(?:transforme|converti|change|passe|met|remplace|agrandi|redui|augmente|diminue|retire|supprime|enleve|ote|deplace|monte|descend|ajoute|rajoute)";
/** « Passe A102 en T3 et supprime A105 » : deux demandes. */
export const BETWEEN_DEMANDS = new RegExp(`(?:, ?| et |, et | puis |, puis )(?=${VERBS}[a-z]*[ -])`);

/** Une demande sur des logements précis, ou `null`. Le texte est normalisé, l'ouverture retirée. */
export function interpretUnits(sentence: string, program: Program, pointed: Pointed): UnitsUnderstood | null {
  const scene: Scene = { program, units: layoutBuilding(program).units, pointed };
  const whole = interpretStep(sentence, scene);
  const parts = whole === null ? sentence.split(BETWEEN_DEMANDS) : [];
  const steps = whole !== null ? [whole] : parts.length > 1 ? parts.map((part) => interpretStep(part.trim(), scene)) : [];
  if (steps.length === 0 || steps.some((s) => s === null)) return null;
  const question = steps.find((s): s is Clarify => !isStep(s));
  return question ?? understood(steps.filter(isStep));
}

function understood(steps: Step[]): UnitsUnderstood | null {
  const operations = steps.flatMap((s) => s.operations);
  if (operations.length === 0) return null;
  if (operations.length > 8) return clarify("Cela fait beaucoup de changements différents à la fois. Demandez-les-moi en deux ou trois fois.");
  const request: ChangeRequest = { operations, preserveTotalUnits: false };
  return { kind: "change", request, assumption: [...new Set(steps.flatMap((s) => s.notes))].filter(Boolean).join(" ") || null };
}

/** Les phrases de l'IA (`UNIT_FORMS`), lues par les mêmes règles que si on les avait tapées. */
export function interpretUnitSteps(steps: readonly string[], program: Program, pointed: Pointed): UnitsUnderstood {
  const scene: Scene = { program, units: layoutBuilding(program).units, pointed };
  const read = steps.map((step) => interpretStep(normalize(step), scene));
  const question = read.find((s): s is Clarify => s !== null && !isStep(s));
  if (question) return question;
  const unknown = steps.filter((_, i) => read[i] === null);
  const done = unknown.length === 0 ? understood(read.filter(isStep)) : null;
  return done ?? clarify(`Je n'ai pas su faire ceci : « ${unknown[0] ?? steps[0]} ». Donnez le numéro du logement et ce qu'il doit devenir, par exemple « Passe ${scene.units[0].label} en T3 ».`.slice(0, 300));
}

/** Les logements que nomme un morceau de phrase : « pareil pour A103 », « la même chose au R+2 ». */
export function unitsNamed(text: string, program: Program, pointed: Pointed): string[] | Clarify | null {
  const target = targetOf(text, { program, units: layoutBuilding(program).units, pointed });
  return isTarget(target) ? target.units.map((u) => u.unitId) : target;
}
/** Le niveau que nomme « au R+2 » ou « au dernier étage ». */
export function levelNamed(text: string, program: Program): number | null {
  const level = new RegExp(`^(?:au|a l|a la|du|de l|sur le|dans le|le|l) (?:niveaux )?(${LEVEL})$`).exec(text)?.[1];
  const floor = level === undefined ? null : level === "rdc" ? 0 : level.startsWith("r+") ? Number(level.slice(2)) : program.floorCount - 1;
  return floor !== null && floor < program.floorCount ? floor : null;
}
