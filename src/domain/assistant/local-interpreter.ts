import type { Operation } from "../changes";
import {
  byTypology,
  computeMetrics,
  formatArea,
  plural,
  type Program,
  type ProgramMetrics,
  type Typology,
} from "../program";
import type { Interpretation } from "./interpretation";
import { interpretHistory } from "./local-history";
import { interpretQuestion } from "./local-questions";
import { interpretScenario, mentionsScenario, type KnownScenario } from "./local-scenarios";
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
  const understand = (sentence: string) =>
    interpretChange(sentence, metrics) ??
    interpretHistory(sentence.replace(OPENING, "")) ??
    interpretQuestion(sentence, metrics);

  const sentence = normalize(text);
  return mentionsScenario(sentence)
    ? interpretScenario(sentence.replace(OPENING, ""), metrics, scenarios, understand)
    : understand(sentence);
}

// ─────────────────── Vocabulaire (texte déjà normalisé) ───────────────────

/** Petits mots sans effet sur le sens, admis entre deux morceaux de phrase. */
const FILLER =
  /(?:[\s,;:.!?]+|(?:et|puis|ensuite|enfin|aussi|egalement|tout en|en|merci|svp|stp|s il te plait|s il vous plait)(?![a-z0-9]))+/y;

/** Politesse et rappel du contexte, au début : « Sur cette résidence de 40 logements, peux-tu… » */
const OPENING =
  /^(?:(?:bonjour|bonsoir|salut)[\s,!.]*)?(?:(?:sur|dans|pour) (?:cette|ce|cet|la|le) (?:residence|projet|programme|batiment|immeuble)(?: horizon)?(?: de (?<total>\d+) logements)?[\s,]*)?(?:(?:est ce que )?(?:tu peux|vous pouvez|(?:peux|pourrais)[ -]tu|(?:pouvez|pourriez)[ -]vous|je (?:veux|voudrais|souhaite)|j aimerais|il (?:faut|faudrait)|merci de) )?/;

const type = (name: string) => `t(?<${name}>[1-5])`;
/** « 5 », « les 5 », « un » → exact · « les », « tous les » → all · « des » → vague. */
const COUNT =
  "(?:(?:les |des )?(?<exact>\\d+|une?)|(?<all>tous les|toutes les|les)|(?<vague>des|quelques|plus de|davantage de))";
const NUMBER = "(?<number>\\d+(?:\\.\\d+)?)";
const MORE = "(?: de plus| supplementaires?| en plus)?";
const DOWN = "(?<down>redui(?:s|re|sez)|(?:diminu|baiss)e[rz]?)";
const UP = "(?<up>agrandi(?:s|r|ssez)|augmente[rz]?)";
const SET = "(?:(?:pass|fix|regl|port|modifi|chang|ramen)e[rz]?|met(?:s|tre|tez))";
const AREA = "(?:surface|taille|superficie)(?: habitable)?(?: moyenne)?";
/** « la surface moyenne des », « la surface d'un », « tous les ». */
const AREA_OF = `(?:(?:la |les )?${AREA} (?:pour |de )?(?:tous )?(?:des|les|du|d une?|de chaque|de) |(?:tous )?les )`;
const TOTAL = "(?:nombre(?: total)?|total)(?: actuel)?(?: de logements)?";
const KEEP = "(?:conserv|gard|maint|preserv)[a-z]*";

const rule = (source: string) => new RegExp(`${source}(?![a-z0-9])`, "y");

const RULES = {
  replace: rule(
    `(?:remplace|transforme|converti)[a-z]* ${COUNT} ${type("from")} (?:par|en|contre) (?:(?:(?<target>\\d+|une?)|des|les|autant de) )?${type("to")}`,
  ),
  add: rule(`(?:ajoute|rajoute|cree)[rz]? (?:encore )?${COUNT} ${type("type")}${MORE}`),
  remove: rule(`(?:retire|supprime|enleve|ote)[rz]? ${COUNT} ${type("type")}`),
  /** « Ajoute 2 T3 et 3 T4 » : le verbe vaut aussi pour la suite. */
  andUnits: rule(`(?<exact>\\d+|une?) ${type("type")}${MORE}`),
  setArea: rule(`(?:${DOWN}|${UP}|${SET}) ${AREA_OF}${type("type")} a ${NUMBER} ?m2`),
  andArea: rule(`(?:celles? )?(?:des|les) ${type("type")} a ${NUMBER} ?m2`),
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
  addFloors: rule("(?:ajoute|rajoute)[rz]? (?<floors>\\d+|une?) niveaux(?: de plus| supplementaires?)?"),
  removeFloors: rule("(?:retire|enleve)[rz]? (?<floors>\\d+|une?) niveaux"),
  setFloors: rule(
    `${SET} (?:(?:le |l )?(?:batiment|immeuble|projet) |la residence )?(?:a|sur) (?<floors>\\d+) niveaux(?: au total)?`,
  ),
  /** Souhait trop vague pour être chiffré sans inventer : on demande une précision. */
  wantMore: rule(
    `(?:davantage|plus) de (?:(?:(?:grands )?logements(?: familiaux| plus grands)?)|${type("type")})`,
  ),
};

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
  const operations: Operation[] = [];
  const assumptions: string[] = [];
  /** Verbe qui reste valable pour la suite d'une énumération. */
  let ongoing = null as "add" | "remove" | "area" | null;

  const count = (t: Typology) => metrics.byTypology[t].count;
  const averageArea = (t: Typology) => metrics.byTypology[t].averageArea;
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
      const removed = g.exact ? toCount(g.exact) : allOf(from);
      // « Remplace les 5 T2 par un T3 » est ambigu : un en tout, ou un pour chacun ?
      if (g.target && /^une?$/.test(g.target) && removed > 1) return null;
      changes[from] -= removed;
      changes[to] += g.target ? toCount(g.target) : removed;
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
      changes[t] -= g.exact ? toCount(g.exact) : allOf(t);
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
      floorCount = metrics.floorCount - toCount(g.floors!);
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
    if (floorCount < 1) return clarify(`Le bâtiment compte ${plural(metrics.floorCount, "niveau", "niveaux")} : il doit en garder au moins un.`);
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
