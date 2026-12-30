import type { SpokenOperation } from "../changes";
import {
  byTypology,
  computeMetrics,
  formatArea,
  floorLabel,
  plural,
  TYPOLOGIES,
  type ByTypology,
  type Program,
  type ProgramMetrics,
  type Typology,
} from "../program";
import { neighbour } from "./examples";
import type { Interpretation } from "./interpretation";
import { interpretBrief, interpretSiteQuestion } from "./local-brief";
import { interpretHistory } from "./local-history";
import { interpretMarket } from "./local-market";
import { interpretQuestion } from "./local-questions";
import { interpretScenario, mentionsScenario, type KnownScenario } from "./local-scenarios";
import { interpretSmallTalk } from "./local-small-talk";
import { interpretTarget } from "./local-targets";
import { normalize } from "./normalize";

/**
 * Comprend les demandes courantes SANS IA : réponse immédiate et gratuite.
 *
 * Principe : une modification doit être comprise EN ENTIER, morceau par morceau.
 * S'il reste un seul mot inconnu, on renvoie `null` et l'IA prend le relais si elle
 * est connectée. On n'exécute jamais une demande à moitié comprise.
 */
export function interpretLocally(
  text: string,
  program: Program,
  scenarios: readonly KnownScenario[] = [],
): Interpretation | null {
  const metrics = computeMetrics(program);
  const understand = (sentence: string) => {
    const opening = OPENING.exec(sentence)!;
    const rest = sentence.slice(opening[0].length);
    return (
      interpretSmallTalk(sentence, metrics) ??
      interpretChange(sentence, metrics) ??
      interpretTarget(rest, metrics) ??
      interpretHistory(rest) ??
      interpretSiteQuestion(sentence) ??
      interpretMarket(rest, text) ??
      interpretQuestion(sentence, metrics)
    );
  };

  const sentence = normalize(text);
  const known = mentionsScenario(sentence)
    ? interpretScenario(sentence.replace(OPENING, ""), metrics, scenarios, understand)
    : understand(sentence);
  // Le terrain et les consignes en dernier : « Je veux 40 logements » reste une modification.
  return known && known.kind !== "unsupported" ? known : (interpretBrief(text) ?? known);
}

// ─────────────────── Vocabulaire (texte déjà normalisé) ───────────────────

/** Petits mots sans effet sur le sens, admis entre deux morceaux de phrase. */
const FILLER =
  /(?:[\s,;:.!?]+|(?:et|puis|ensuite|enfin|aussi|egalement|tout en|en|merci|svp|stp|s il te plait|s il vous plait)(?![a-z0-9]))+/y;

/** Politesse et rappel du contexte, au début : « Sur cette résidence de 40 logements, peux-tu… » */
const OPENING =
  /^(?:(?:bonjour|bonsoir|salut)[\s,!.]*)?(?:(?:sur|dans|pour) (?:cette|ce|cet|la|le) (?:residence|projet|programme|batiment|immeuble)(?: horizon)?(?: de (?<total>\d+) logements)?[\s,]*)?(?:(?:est ce que )?(?:tu peux|vous pouvez|(?:peux|pourrais)[ -]tu|(?:pouvez|pourriez)[ -]vous|(?<wish>je (?:veux|voudrais|souhaite)|j aimerais|il (?:faut|faudrait))|merci de) )?/;

const type = (name: string) => `t(?<${name}>[1-5])`;
/** « 5 », « les 5 », « un » → exact · « la moitié des » → half · « les », « tous les » → all · « des » → vague. */
const COUNT =
  "(?:(?:les |des )?(?<exact>\\d+|une?)|(?<half>la moitie (?:des|de))|(?<all>tous les|toutes les|les)|(?<vague>des|quelques|plus de|davantage de))";
const NUMBER = "(?<number>\\d+(?:\\.\\d+)?)";
const MORE = "(?: de plus| supplementaires?| en plus)?";
const DOWN = "(?<down>redui(?:s|re|sez)|(?:diminu|baiss)e[rz]?)";
const UP = "(?<up>agrandi(?:s|r|ssez)|augmente[rz]?)";
const SET = "(?:(?:pass|fix|regl|port|modifi|chang|ramen)e[rz]?|met(?:s|tre|tez))";
const AREA = "(?:surface|taille|superficie)(?: habitable)?(?: moyenne)?";
/** « la surface moyenne des », « la surface d'un », « tous les ». */
const AREA_OF = `(?:(?:la |les )?${AREA} (?:pour |de )?(?:tous )?(?:des|les|du|d une?|de chaque|de) |(?:tous )?les )`;
/** « le », « fixe le », « avec un », « je veux un » : le début est retiré avant. */
const FIGURE_START = "(?:(?:fixe|met|indique|note|renseigne|passe|prend|ajoute)[a-z]* )?(?:avec )?(?:(?:le|un|une|la|les|des|du|de) )?";
const FIGURE_VALUE = "(?:(?: est| sont| serait)?(?: fixee?s?)?(?: de| a| :| =)?|:|=) ?";
const EUROS = "(?: ?(?:d )?(?:€|euros?|eur))?";
const TOTAL = "(?:nombre(?: total)?|total)(?: actuel)?(?: de logements)?";
const KEEP = "(?:conserv|gard|maint|preserv)[a-z]*";

const rule = (source: string) => new RegExp(`${source}(?![a-z0-9])`, "y");

const RULES = {
  replace: rule(
    `(?:remplace|transforme|converti|echange|change|pass|met(?:s|tre|tez)(?![a-z]))[a-z]* ${COUNT} ${type("from")} (?:par|en|contre) (?:(?:(?<target>\\d+|une?)|des|les|autant de) )?${type("to")}`,
  ),
  add: rule(`(?:ajoute|rajoute|cree)[rz]? (?:encore )?${COUNT} ${type("type")}${MORE}`),
  /** « Mets 3 T4 de plus », « 2 T2 de moins » : la quantité est relative. */
  moreUnits: rule(
    `(?:(?:met(?:s|tre|tez)|prevoi[rst]?|prevoyez) )?(?<exact>\\d+|une?) ${type("type")} (?:(?<more>de plus|supplementaires?|en plus)|de moins|en moins)`,
  ),
  double: rule(`double[rz]? (?:le nombre (?:de |des |d )|les )${type("type")}`),
  remove: rule(`(?:retire|supprime|enleve|ote)[rz]? ${COUNT} ${type("type")}`),
  /** « Ajoute 2 T3 et 3 T4 » : le verbe vaut aussi pour la suite. */
  andUnits: rule(`(?<exact>\\d+|une?) ${type("type")}${MORE}`),
  setArea: rule(`(?:${DOWN}|${UP}|${SET}) ${AREA_OF}${type("type")} a ${NUMBER} ?m2`),
  andArea: rule(`(?:celles? )?(?:des|les) ${type("type")} a ${NUMBER} ?m2`),
  /** « Agrandis les T3 », « des T3 plus grands » : de combien ? */
  vagueArea: rule(`(?:${DOWN}|${UP}) ${AREA_OF}${type("type")}`),
  vagueSize: rule(`(?:des|les) ${type("type")} (?:(?<up>plus grands?)|(?<down>plus petits?))`),
  adjustArea: rule(`(?:${DOWN}|${UP}) ${AREA_OF}${type("type")} de ${NUMBER} ?(?<unit>m2|%|pour ?cent)`),
  keepTotal: rule(
    `(?:${KEEP} (?:toujours )?(?:le |un )?(?:meme )?${TOTAL}(?: inchange| constant| identique)?|sans (?:changer|modifier|toucher) (?:le |au )${TOTAL}|a ${TOTAL} constant)`,
  ),
  keepNumber: rule(
    `(?:${KEEP} (?:toujours )?(?:les |le total a )?(?<kept>\\d+) logements(?: au total| en tout)?|(?:fixe|bloque)[rz]? le ${TOTAL} a (?<fixed>\\d+)(?: logements)?)`,
  ),
  freeTotal: rule(`(?:libere|debloque)[rz]? le ${TOTAL}`),
  redistribute: rule(
    "(?:re)?(?:reparti(?:s|r|ssez)|(?:distribu|equilibr)e[rz]?)(?:-les)?(?: (?:tous )?(?:les )?logements| (?:de maniere|de facon) (?:plus |bien )?(?:coherente|equilibree|homogene|reguliere|egale|equitable|uniforme)| equitablement| uniformement| (?:sur|entre|dans) (?:tous )?les (?:(?<floors>\\d+) )?niveaux| les niveaux)*",
  ),
  /** « Le prix est de 3 200 € par m² », « Fixe le budget à 8 millions d'euros » */
  setPrice: rule(
    `${FIGURE_START}prix(?: de vente| de revient)?(?: (?:au|du|par) (?:m2|metre carre))?(?: habitable)?${FIGURE_VALUE}${NUMBER}${EUROS}(?: ?(?:/|par|le|du|au|d) ?m2(?: habitable)?)?`,
  ),
  setBudget: rule(`${FIGURE_START}budget(?: previsionnel| total| global)?${FIGURE_VALUE}${NUMBER} ?(?<unit>millions?|m)?${EUROS}`),
  setCommons: rule(`${FIGURE_START}(?:(?:surface|superficie) (?:des |de )?)?(?:parties communes|communs)${FIGURE_VALUE}${NUMBER} ?m2(?: de parties communes)?`),
  clearFigure: rule(
    "(?:retire|supprime|enleve|efface|ote)[rz]? (?:le |les |la surface des )(?<figure>prix(?: au m2)?|budget(?: previsionnel)?|parties communes)",
  ),
  addFloors: rule("(?:ajoute|rajoute)[rz]? (?<floors>\\d+|une?) niveaux(?: de plus| supplementaires?)?"),
  removeFloors: rule("(?:retire|enleve|supprime|ote)[rz]? (?:(?<floors>\\d+|une?) niveaux|le (?:dernier niveaux|niveaux du haut))"),
  setFloors: rule(
    `${SET} (?:(?:le |l )?(?:batiment|immeuble|projet) |la residence )?(?:a|sur) (?<floors>\\d+) niveaux(?: au total)?`,
  ),
  /** « Je veux un bâtiment de 4 étages » */
  wantFloors: rule("(?:(?:un|le) (?:batiment|immeuble) (?:de |sur |a )?)?(?<floors>\\d+) niveaux(?: au total| en tout)?"),
  /** Un étage précis pour des logements : le moteur choisit lui-même les niveaux. */
  placement: rule(
    "(?:(?:tous |toutes )?(?:au|a l|a la|sur l|sur le|dans le|du) (?:niveaux )?(?:r\\+\\d+|rdc|(?:dernier|premier) niveaux|niveaux \\d+|niveaux)|(?:tout )?(?:en )?(?:haut|bas))(?: du batiment| de l immeuble)?",
  ),
  place: rule(
    `(?:deplace|place|positionne|installe|regroupe|concentre|met(?:s|tre|tez)(?![a-z]))[rz]? (?:${COUNT} |plus de |davantage de )${type("type")}`,
  ),
  /** Souhait trop vague pour être chiffré sans inventer : on demande une précision. */
  wantMore: rule(
    `(?:davantage|plus) de (?:(?:(?:grands )?logements(?: familiaux| plus grands)?)|${type("type")})`,
  ),
};

/** « Je ne veux plus de T2 » : les retirer, ou les remplacer ? */
const NO_MORE = /^(?:je ne veux|je ne voudrais|on ne veut) plus (?:de |aucun |des )?t(?<type>[1-5])[\s.!]*$/;

const toCount = (value: string) => (/^une?$/.test(value) ? 1 : Number(value));

const clarify = (question: string, suggestions: string[] = []): Interpretation => ({
  kind: "clarify",
  question,
  suggestions,
});

function interpretChange(sentence: string, metrics: ProgramMetrics): Interpretation | null {
  const opening = OPENING.exec(sentence)!;
  const announced = opening.groups?.total;
  if (announced && Number(announced) !== metrics.totalUnits) {
    return clarify(
      `Ce programme compte ${plural(metrics.totalUnits, "logement")}, et non ${announced}. Vérifiez que vous êtes dans le bon projet.`,
    );
  }

  const unwanted = NO_MORE.exec(sentence)?.groups?.type;
  if (unwanted) {
    const t = `T${unwanted}` as Typology;
    const n = metrics.byTypology[t].count;
    if (n === 0) return clarify(`Le programme ne contient aucun ${t}.`);
    const other = neighbour(t);
    return clarify(`Le programme compte ${n} ${t}. Faut-il les remplacer ou les retirer ?`, [
      `Remplace ${n} ${t} par ${n} ${other}`,
      `Retire ${n} ${t}`,
    ]);
  }

  let position = opening[0].length;
  const match = (pattern: RegExp): Record<string, string | undefined> | null => {
    pattern.lastIndex = position;
    const found = pattern.exec(sentence);
    if (!found) return null;
    position = pattern.lastIndex;
    return found.groups ?? {};
  };

  const changes = byTypology(() => 0);
  let changesMix = false;
  let keepTotal = false;
  let keptNumber: number | null = null;
  let redistributedOver: number | null = null;
  let floorCount: number | null = null;
  const operations: SpokenOperation[] = [];
  const assumptions: string[] = [];
  /** Verbe qui reste valable pour la suite d'une énumération. */
  let ongoing = null as "add" | "remove" | "area" | null;

  const count = (t: Typology) => metrics.byTypology[t].count;
  const averageArea = (t: Typology) => metrics.byTypology[t].averageArea;
  /** La moitié d'un nombre impair n'existe pas : on demande au lieu d'arrondir. */
  const halfOf = (t: Typology) => (count(t) % 2 === 0 ? count(t) / 2 : null);
  const allOf = (t: Typology) => {
    assumptions.push(`J'ai compris que la demande porte sur les ${count(t)} ${t} du programme.`);
    return count(t);
  };

  for (;;) {
    match(FILLER);
    if (position >= sentence.length) break;
    const previous: "add" | "remove" | "area" | null = ongoing;
    ongoing = null;
    let g: Record<string, string | undefined> | null;

    if ((g = match(RULES.replace))) {
      const [from, to] = [`T${g.from}`, `T${g.to}`] as [Typology, Typology];
      if (count(from) === 0) return clarify(`Le programme ne contient aucun ${from} à remplacer.`);
      if (g.vague) {
        const n = Math.min(3, count(from));
        return clarify(`Combien de ${from} voulez-vous remplacer ?`, [`Remplace ${n} ${from} par ${n} ${to}`]);
      }
      if (g.half && halfOf(from) === null) return askHalf(from, count(from), (n) => `Remplace ${n} ${from} par ${n} ${to}`);
      const removed = g.exact ? toCount(g.exact) : g.half ? halfOf(from)! : allOf(from);
      // « Remplace les 5 T2 par un T3 » est ambigu : un en tout, ou un pour chacun ?
      if (g.target && /^une?$/.test(g.target) && removed > 1) return null;
      changes[from] -= removed;
      changes[to] += g.target ? toCount(g.target) : removed;
      changesMix = true;
    } else if ((g = match(RULES.moreUnits))) {
      ongoing = g.more ? "add" : "remove";
      changes[`T${g.type}` as Typology] += (g.more ? 1 : -1) * toCount(g.exact!);
      changesMix = true;
    } else if ((g = match(RULES.double))) {
      const t = `T${g.type}` as Typology;
      if (count(t) === 0) return clarify(`Le programme ne contient aucun ${t}. Combien voulez-vous en ajouter ?`, [`Ajoute 3 ${t}`]);
      changes[t] += count(t);
      changesMix = true;
    } else if ((g = match(RULES.add))) {
      const t = `T${g.type}` as Typology;
      if (!g.exact) return clarify(`Combien de ${t} voulez-vous ajouter ?`, [`Ajoute 3 ${t}`]);
      changes[t] += toCount(g.exact);
      changesMix = true;
      ongoing = "add";
    } else if ((g = match(RULES.remove))) {
      const t = `T${g.type}` as Typology;
      if (count(t) === 0) return clarify(`Le programme ne contient aucun ${t} à retirer.`);
      if (g.vague) return clarify(`Combien de ${t} voulez-vous retirer ?`, [`Retire ${Math.min(3, count(t))} ${t}`]);
      if (g.half && halfOf(t) === null) return askHalf(t, count(t), (n) => `Retire ${n} ${t}`);
      changes[t] -= g.exact ? toCount(g.exact) : g.half ? halfOf(t)! : allOf(t);
      changesMix = true;
      ongoing = "remove";
    } else if ((previous === "add" || previous === "remove") && (g = match(RULES.andUnits))) {
      changes[`T${g.type}` as Typology] += (previous === "add" ? 1 : -1) * toCount(g.exact!);
      ongoing = previous;
    } else if ((g = match(RULES.setArea)) || (previous === "area" && (g = match(RULES.andArea)))) {
      const [t, area] = [`T${g.type}` as Typology, Number(g.number)];
      const current = averageArea(t);
      // « Réduis les T2 à 50 m² » alors qu'ils font 47 m² : la demande se contredit.
      if (current !== null && ((g.down && area > current) || (g.up && area < current))) {
        return clarify(
          `Les ${t} font aujourd'hui ${formatArea(current)} en moyenne : ${formatArea(area)}, ce serait les ${g.down ? "agrandir" : "réduire"}. Que voulez-vous faire ?`,
          [`Passe la surface des ${t} à ${formatArea(area)}`],
        );
      }
      operations.push({ action: "set_typology_area", typology: t, area });
      ongoing = "area";
    } else if ((g = match(RULES.adjustArea))) {
      operations.push({
        action: "adjust_typology_area",
        typology: `T${g.type}` as Typology,
        delta: (g.down ? -1 : 1) * Number(g.number),
        unit: g.unit === "m2" ? "m2" : "percent",
      });
    } else if ((g = match(RULES.vagueArea) ?? match(RULES.vagueSize))) {
      const t = `T${g.type}` as Typology;
      const current = averageArea(t);
      match(FILLER);
      if (position < sentence.length || operations.length > 0 || changesMix) return null;
      if (current === null) return clarify(`Le programme ne contient aucun ${t}.`);
      const verb = g.up ? "Augmente" : "Réduis";
      return clarify(`Les ${t} font ${formatArea(current)} en moyenne. De combien les ${g.up ? "agrandir" : "réduire"} ?`, [
        `${verb} la surface des ${t} de 3 m²`,
        `${verb} la surface des ${t} de 5 m²`,
      ]);
    } else if (/m2/.test(sentence) && (g = match(RULES.setPrice))) {
      operations.push({ action: "set_project_figure", figure: "price_per_sqm", value: Number(g.number) });
    } else if ((g = match(RULES.setBudget))) {
      operations.push({ action: "set_project_figure", figure: "budget", value: Number(g.number) * (g.unit ? 1_000_000 : 1) });
    } else if ((g = match(RULES.setCommons))) {
      operations.push({ action: "set_project_figure", figure: "common_area", value: Number(g.number) });
    } else if ((g = match(RULES.clearFigure))) {
      const figure = g.figure!.startsWith("prix") ? "price_per_sqm" : g.figure!.startsWith("budget") ? "budget" : "common_area";
      operations.push({ action: "set_project_figure", figure, value: null });
    } else if (match(RULES.keepTotal)) {
      keepTotal = true;
    } else if ((g = match(RULES.keepNumber))) {
      keptNumber = Number(g.kept ?? g.fixed);
    } else if (match(RULES.freeTotal)) {
      operations.push({ action: "lock_total_units", totalUnits: null });
    } else if ((g = match(RULES.setFloors))) {
      floorCount = Number(g.floors);
    } else if ((g = match(RULES.addFloors))) {
      floorCount = metrics.floorCount + toCount(g.floors!);
    } else if ((g = match(RULES.removeFloors))) {
      return clarifyFewerFloors(metrics, toCount(g.floors ?? "un"));
    } else if (opening.groups?.wish && !changesMix && (g = match(RULES.wantFloors))) {
      floorCount = Number(g.floors);
    } else if (changesMix && operations.length === 0 && match(RULES.placement)) {
      return clarify(PLACEMENT, [requestText(changes)]);
    } else if (!changesMix && match(RULES.place) && (match(FILLER), match(RULES.placement))) {
      return clarify(PLACEMENT, ["Répartis les logements de manière équilibrée"]);
    } else if ((g = match(RULES.redistribute))) {
      redistributedOver = Number(g.floors ?? 0);
    } else if ((g = match(RULES.wantMore))) {
      return clarifyMore(metrics, g.type ? (`T${g.type}` as Typology) : null);
    } else {
      return null;
    }
  }

  if (changesMix) operations.unshift({ action: "update_typology_distribution", changes });
  if (floorCount !== null) {
    if (floorCount < 1) return clarify(tooFewFloors(metrics));
    operations.push({ action: "set_floor_count", floorCount });
  }
  if (redistributedOver !== null) {
    const floors = floorCount ?? metrics.floorCount;
    if (redistributedOver > 0 && redistributedOver !== floors) {
      return clarify(
        `Le bâtiment compte ${plural(floors, "niveau", "niveaux")}, rez-de-chaussée compris. Sur combien de niveaux répartir les logements ?`,
        [`Répartis les logements sur les ${floors} niveaux`, `Passe le bâtiment à ${redistributedOver} niveaux`],
      );
    }
    operations.push({ action: "redistribute_floors" });
  }
  // « Conserve 40 logements » seul pose une contrainte durable ; accompagné d'une
  // autre demande, c'est une condition qui ne vaut que pour elle.
  if (keptNumber === metrics.totalUnits && operations.length > 0) keepTotal = true;
  else if (keptNumber !== null) operations.push({ action: "lock_total_units", totalUnits: keptNumber });
  if (operations.length === 0 && keepTotal) {
    operations.push({ action: "lock_total_units", totalUnits: metrics.totalUnits });
  }

  if (operations.length === 0) return null;
  return {
    kind: "change",
    request: { operations, preserveTotalUnits: keepTotal },
    assumption: assumptions.join(" ") || null,
  };
}

const PLACEMENT =
  "Je ne choisis pas encore l'étage de chaque logement : le moteur les répartit de manière équilibrée entre les niveaux. Je peux continuer sans préciser l'étage.";

const askHalf = (t: Typology, total: number, request: (n: number) => string): Interpretation =>
  clarify(`Le programme compte ${total} ${t}, un nombre impair. Combien voulez-vous en changer ?`, [
    request((total - 1) / 2),
    request((total + 1) / 2),
  ].filter((text) => !/ 0 /.test(text)));

/** Réécrit une modification sous la forme d'une demande : « Remplace 5 T2 par 5 T3 ». */
function requestText(changes: ByTypology<number>): string {
  const added = TYPOLOGIES.filter((t) => changes[t] > 0);
  const removed = TYPOLOGIES.filter((t) => changes[t] < 0);
  if (added.length === 1 && removed.length === 1 && changes[added[0]] === -changes[removed[0]]) {
    return `Remplace ${changes[added[0]]} ${removed[0]} par ${changes[added[0]]} ${added[0]}`;
  }
  const list = (types: Typology[]) => types.map((t) => `${Math.abs(changes[t])} ${t}`).join(", ");
  const text = [removed.length > 0 && `retire ${list(removed)}`, added.length > 0 && `ajoute ${list(added)}`].filter(Boolean).join(" et ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Retirer un étage : ses logements partent-ils avec lui, ou sont-ils répartis plus bas ? */
function clarifyFewerFloors(metrics: ProgramMetrics, removed: number): Interpretation {
  const floors = metrics.floorCount - removed;
  if (floors < 1) return clarify(tooFewFloors(metrics));
  const gone = metrics.byFloor.filter((f) => f.floor >= floors);
  const counts = byTypology((t) => -gone.reduce((sum, f) => sum + f.counts[t], 0));
  const units = gone.reduce((sum, f) => sum + f.unitCount, 0);
  const where = gone.length > 1 ? "des niveaux supérieurs" : `du ${floorLabel(floors)}`;
  const resize = `asse le bâtiment à ${plural(floors, "niveau", "niveaux")}`;
  if (units === 0 || units === metrics.totalUnits) return clarify(`Le bâtiment passerait à ${plural(floors, "niveau", "niveaux")}. Je le propose ?`, [`P${resize}`]);
  return clarify(`Que deviennent les ${units} logements ${where} ? Je peux les répartir sur les autres niveaux, ou les retirer aussi.`, [
    `P${resize}`,
    `${requestText(counts)} et p${resize}`,
  ]);
}

const tooFewFloors = (metrics: ProgramMetrics) =>
  `Le bâtiment compte ${plural(metrics.floorCount, "niveau", "niveaux")} : il doit en garder au moins un.`;

function clarifyMore(metrics: ProgramMetrics, wanted: Typology | null): Interpretation {
  const small = (["T1", "T2"] as const).filter((t) => t !== wanted && metrics.byTypology[t].count > 0).at(-1);
  const large = wanted ?? "T4";
  const n = small ? Math.min(5, metrics.byTypology[small].count) : 5;
  return clarify(
    wanted
      ? `Combien de ${wanted} voulez-vous, et faut-il les ajouter ou remplacer d'autres logements ?`
      : "Je peux agrandir une partie des logements ou en ajouter de nouveaux. Quelle piste préférez-vous ?",
    [
      ...(small ? [`Remplace ${n} ${small} par ${n} ${large}`] : []),
      ...(small && !wanted ? [`Remplace ${n} ${small} par ${n} T3`] : []),
      `Ajoute ${n} ${large}`,
    ],
  );
}
