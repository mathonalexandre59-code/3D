import { proposeVariantsToward, type SpokenOperation, type SpokenRequest } from "../changes";
import { byTypology, type ProgramMetrics, type Typology } from "../program";
import { nextScenarioNames, sameName } from "../projects";
import type { Interpretation, ScenarioCommand } from "./interpretation";
import { normalize } from "./normalize";

/** Les scénarios du projet, tels que l'assistant a besoin de les connaître. */
export interface KnownScenario {
  name: string;
  isMain: boolean;
  isActive: boolean;
}

const NOUN = "(?:scenarios?|variantes?)";
const THE = "(?:(?:le|la|les|l|ce|cette|du|au) )?";
const NEW = "(?:(?:nouve(?:au|lle|aux|lles)|autres?|differente?s?) )?";
const END = "(?:[\\s,]*(?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*$";
/** « Peux-tu me proposer… » : le début « peux-tu » est déjà retiré, reste « me ». */
const phrase = (source: string) => new RegExp(`^(?:me |nous )?(?:${source})${END}`);

/** « Duplique le programme » crée un scénario, même sans employer le mot. */
export const mentionsScenario = (sentence: string) => new RegExp(`\\b${NOUN}\\b|^(?:dupli|copi|clon)`).test(sentence);

const simple = (name: string) => normalize(name).replace(new RegExp(`^${NOUN} `), "");

/** Retrouve un scénario par son nom, « B » ou « scénario B », ou par « principal », « actuel ». */
export function findScenario<S extends KnownScenario>(scenarios: readonly S[], name: string): S | undefined {
  const wanted = simple(name.replace(/[.!?]+$/, "").trim()).replace(/^(?:le |la |l |ce |cette )/, "");
  return (
    scenarios.find((s) => simple(s.name) === wanted) ??
    (/^principale?$/.test(wanted) ? scenarios.find((s) => s.isMain) : undefined) ??
    (/^(?:actuel(?:le)?|affichee?|en cours|ouvert)$/.test(wanted) ? scenarios.find((s) => s.isActive) : undefined)
  );
}

const PROPOSE = phrase(
  `(?:(?<verb>propos|gener|imagin|sugg?er|donn|trouv|elabor|etabli|cree|prepar|ajout|fai)[a-z]*(?:[ -](?:moi|nous))? )?(?:(?<count>\\d+|une?|des|d|plusieurs|quelques) )?(?:de )?${NEW}(?<noun>${NOUN})(?: differente?s?| alternatives?| possibles?)?(?: de (?:programmation|programmes?|repartition|typologies?|mix))?(?: (?:pour|sur) (?:ce|cette|le|la) (?:projet|programme|residence))?`,
);
/** « Propose trois variantes avec plus de T4 », « … avec davantage de logements familiaux » */
const PROPOSE_TOWARD = phrase(
  `(?<verb>propos|gener|imagin|sugg?er|donn|trouv|cree|prepar|fai)[a-z]*(?:[ -](?:moi|nous))? (?:(?<count>\\d+|une?|des|plusieurs|quelques) )?${NEW}(?<noun>${NOUN}) (?:avec|ayant|comportant|qui (?:ont|a)) (?:plus|davantage) de (?:t(?<type>[1-5])|(?<large>familles|grands logements|logements (?:familiaux|plus grands)|grands logements familiaux)|(?<small>petits logements|logements plus petits))`,
);
const DUPLICATE = phrase(`(?:dupli|copi|clon)[a-z]* ${THE}(?:${NOUN}|programme)(?: actuel(?:le)?| affichee?| en cours)?`);
/** « Crée un scénario avec 8 T2 et 22 T3 », « … où l'on remplace 5 T2 par 5 T3 ». */
const CREATE_WITH = new RegExp(
  `^(?:cree|ajout|prepar|fai|propos|gener)[a-z]*(?:[ -](?:moi|nous))? une? ${NEW}${NOUN}(?: (?<letter>[a-z]))?[ :,]+(?:avec |ou |dans lequel |dans laquelle |qui |pour )?(?:l on |on |tu |vous |je )?(?<rest>.+)$`,
);
/** « Remplace 5 T2 par 5 T3 dans un nouveau scénario » */
const IN_NEW = new RegExp(`^(?<rest>.+?)[ ,]+(?:dans|en creant|sous forme d) ?une? ${NEW}${NOUN}${END}`);

const CHOOSE = "(?:defini|fai|met|choisi|prend|prenez|retien|retenir|retenez|gard|fix|selectionn|utilis|pass|valid|adopt)[a-z]*";
const SET_MAIN = [
  phrase(`${CHOOSE} ${THE}${NOUN}(?: (?<name>.+?))? (?:comme|en|pour) (?:etant )?${THE}(?:${NOUN} )?principale?`),
  phrase(`${THE}${NOUN}(?: (?<name>.+?))? (?:devient|doit etre|doit devenir) ${THE}(?:${NOUN} )?principale?`),
  phrase(`(?:choisi|retien|retenir|retenez|valid|adopt)[a-z]* ${THE}${NOUN}(?: (?<name>.+?))?`),
];
const COMPARE_ALL = phrase(
  `(?:(?:compar|montr|affich|list|presente|voi)[a-z]*(?:[ -](?:moi|nous))? |quels? sont |quelles sont )?(?:la )?(?:comparaison )?(?:(?:entre |de )?(?:tous |toutes )?(?:des|les|mes|ces|nos) )(?:\\d+ )?(?:differente?s? )?(?:scenarios|variantes)(?: (?:du|de ce|de cette) (?:projet|programme|residence)| entre (?:eux|elles)| disponibles?| enregistree?s?)?`,
);
const COMPARE_SOME = new RegExp(`^compar[a-z]*(?:[ -](?:moi|nous))? (?:avec |a )?${THE}${NOUN} (?<names>.+?)${END}`);
const OPEN = phrase(
  `(?:ouvr|affich|montr|pass|va|all|bascul|revien|reven|retourn|consult|voi|selectionn|activ)[a-z]*(?:[ -](?:moi|nous))? (?:(?:au|a|sur|vers|dans|le|la|l) )*${NOUN} (?<name>.+?)`,
);
const MANAGE = new RegExp(`^(?:renomm|supprim|effac|retir|enlev)[a-z]* ${THE}${NOUN}\\b`);

const command = (action: ScenarioCommand["action"], names: string[] = []): Interpretation => ({
  kind: "scenario",
  action,
  names,
});
const variants = (count: number, items: { title: string | null; request: SpokenRequest | null }[]): Interpretation => ({
  kind: "variants",
  count,
  items,
});
const clarify = (question: string, suggestions: string[]): Interpretation => ({ kind: "clarify", question, suggestions });
const nameInSentence = (name: string) => `le scénario ${name.replace(/^sc[ée]nario /i, "")}`;

/**
 * Comprend, sans IA, une phrase qui parle de scénarios ou de variantes. `understand` interprète
 * une phrase ordinaire : « Crée un scénario où … » contient une modification comme les autres.
 */
export function interpretScenario(
  sentence: string,
  metrics: ProgramMetrics,
  scenarios: readonly KnownScenario[],
  understand: (sentence: string) => Interpretation | null,
): Interpretation | null {
  if (DUPLICATE.test(sentence)) return variants(1, [{ title: null, request: null }]);
  const proposed = PROPOSE.exec(sentence)?.groups;
  if (proposed) {
    const { verb, count, noun } = proposed;
    const isPlural = noun.endsWith("s");
    const number = count && /^\d+$/.test(count) ? Number(count) : isPlural ? 3 : 1;
    if (number > 4) return clarify("Je propose jusqu'à 4 variantes à la fois.", ["Propose-moi 4 variantes"]);
    if (number < 1) return null;
    // « Crée un scénario » : une copie à modifier. « Propose une variante » : au moteur de chercher.
    const isCopy = !isPlural && (!verb || /^(?:cree|prepar|ajout|fai)/.test(verb));
    return isCopy ? variants(1, [{ title: null, request: null }]) : variants(number, []);
  }
  const toward = PROPOSE_TOWARD.exec(sentence)?.groups;
  // « Crée un scénario avec plus de T4 » attend un nombre précis : la suite le demande.
  if (toward && (toward.noun.endsWith("s") || !/^(?:cree|prepar|fai)/.test(toward.verb))) {
    const number = /^\d+$/.test(toward.count ?? "") ? Number(toward.count) : toward.noun.endsWith("s") ? 3 : 1;
    if (number > 4) return clarify("Je propose jusqu'à 4 variantes à la fois.", ["Propose-moi 4 variantes"]);
    const target = toward.type ? (`T${toward.type}` as Typology) : toward.large ? "T4" : "T2";
    const ideas = proposeVariantsToward(metrics, target, Math.max(1, number));
    return ideas.length > 0 ? variants(ideas.length, ideas) : null;
  }
  const described = CREATE_WITH.exec(sentence)?.groups ?? IN_NEW.exec(sentence)?.groups;
  if (described) {
    const [next] = nextScenarioNames(scenarios.map((s) => s.name), 1);
    if (described.letter && !sameName(next, `Scénario ${described.letter}`)) {
      return clarify(`Le prochain scénario s'appellera « ${next} ». Vous pourrez le renommer ensuite.`, [
        `Crée un scénario : ${described.rest.replace(/\bt([1-5])\b/g, "T$1")}`,
      ]);
    }
    return interpretContent(described.rest, metrics, understand);
  }

  if (MANAGE.test(sentence)) return command("manage");
  // Un nom inconnu n'est retenu que s'il ressemble à un nom : « B ». Sinon la phrase dit
  // autre chose (« passe le scénario B à 4 niveaux ») et l'IA prend le relais.
  const isName = (name: string) => findScenario(scenarios, name) !== undefined || /^[a-z]$/.test(name);
  for (const pattern of SET_MAIN) {
    const found = pattern.exec(sentence);
    if (!found) continue;
    const name = found.groups?.name;
    if (!name) return command("set_main");
    if (isName(name)) return command("set_main", [name]);
  }
  if (COMPARE_ALL.test(sentence)) return command("compare");
  const compared = COMPARE_SOME.exec(sentence)?.groups?.names
    .split(/\s*,\s*|\s+(?:et|avec|a|au)\s+/)
    .map((name) => name.replace(new RegExp(`^${THE}(?:${NOUN} )?`), "").trim());
  if (compared && compared.length <= 8 && compared.every(isName)) return command("compare", compared);
  const opened = OPEN.exec(sentence)?.groups?.name;
  if (opened && isName(opened)) return command("open", [opened]);

  return interpretMention(sentence, scenarios, understand);
}

/** « 8 T2, 22 T3 et 10 T4 » décrit tout le programme ; sinon, c'est une modification ordinaire. */
function interpretContent(
  text: string,
  metrics: ProgramMetrics,
  understand: (sentence: string) => Interpretation | null,
): Interpretation | null {
  const mix = /^(?:(?:un |une )?(?:programme|repartition) (?:de |avec )?)?(?<list>\d+ t[1-5](?:(?: ?, ?| et | ?, et )\d+ t[1-5])*)(?: sur (?<floors>\d+) niveaux)?(?: au total)?[\s.!]*$/.exec(text)?.groups;
  if (mix) {
    const parts = [...mix.list.matchAll(/(\d+) t([1-5])/g)].map(([, n, t]) => [`T${t}` as Typology, Number(n)] as const);
    if (parts.length === 1) {
      const [t, n] = parts[0];
      return clarify(`Voulez-vous ajouter ${n} ${t} au programme affiché, ou en donner toute la composition ?`, [
        `Crée un scénario : ajoute ${n} ${t}`,
      ]);
    }
    const wanted = byTypology((t) => parts.reduce((sum, [type, n]) => sum + (type === t ? n : 0), 0));
    const changes = byTypology((t) => wanted[t] - metrics.byTypology[t].count);
    const operations: SpokenOperation[] = [{ action: "update_typology_distribution", changes }];
    if (mix.floors) operations.push({ action: "set_floor_count", floorCount: Number(mix.floors) });
    return variants(1, [{ title: null, request: { operations, preserveTotalUnits: false } }]);
  }
  const result = understand(/^(?:\d+|une?) t[1-5] (?:de plus|en plus|supplementaires?)/.test(text) ? `ajoute ${text}` : text);
  if (result?.kind === "clarify") {
    return { ...result, suggestions: result.suggestions.map((s) => `Crée un scénario : ${s.charAt(0).toLowerCase()}${s.slice(1)}`) };
  }
  if (result?.kind !== "change") return null;
  return variants(1, [{ title: null, request: result.request }]);
}

/** « Dans ce scénario, … », « la surface du scénario B » : une demande sur un scénario précis. */
function interpretMention(
  sentence: string,
  scenarios: readonly KnownScenario[],
  understand: (sentence: string) => Interpretation | null,
): Interpretation | null {
  const mention = (name: string) => new RegExp(`(?:^|[ ,]+)(?:(?:dans|de|sur|pour|avec) )?${THE}${NOUN}${name}(?=[ ,.!?]|$)[ ,]*`);
  // Les noms les plus longs d'abord : « B familial » avant « B ».
  const named = [...scenarios]
    .sort((a, b) => b.name.length - a.name.length)
    .find((s) => mention(` ${escape(simple(s.name))}`).test(sentence));
  if (named && !named.isActive) {
    const other = nameInSentence(named.name);
    return clarify(`Je travaille sur le scénario affiché à l'écran. Ouvrez d'abord « ${named.name} », puis renvoyez votre demande.`, [
      `Ouvre ${other}`,
      "Compare les scénarios",
    ]);
  }
  const target = named ? mention(` ${escape(simple(named.name))}`) : /\b(?:ce scenario|cette variante|(?:scenario|variante) (?:actuel(?:le)?|affichee?))\b/.test(sentence) ? mention("(?: actuel(?:le)?| affichee?)?") : null;
  const rest = target && sentence.replace(target, " ").trim();
  return rest && !mentionsScenario(rest) ? understand(rest) : null;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
