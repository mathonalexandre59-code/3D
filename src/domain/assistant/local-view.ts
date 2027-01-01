import { floorLabel, type Program } from "../program";
import { normalize } from "./normalize";

/*
 * Ce que l'on regarde dans la maquette : un niveau, un point de vue, un zoom. Aucune de ces
 * demandes ne change le programme, et aucune n'appelle l'IA.
 */
export type ViewRequest =
  /** Isole un niveau. `null` : tout le bâtiment. */
  | { kind: "floor"; floor: number | null }
  | { kind: "hide"; floor: number }
  | { kind: "camera"; view: "perspective" | "facade" | "top" }
  | { kind: "zoom"; direction: "in" | "out" }
  /** Chaque logement à la couleur de son type, ou de vraies matières de façade. */
  | { kind: "colors"; byType: boolean }
  | { kind: "say"; text: string; suggestions: string[] };

const OPENING = "(?:(?:est ce que )?(?:tu peux|vous pouvez|(?:peux|pourrais)[ -]tu|(?:pouvez|pourriez)[ -]vous|je (?:veux|voudrais|souhaite)|j aimerais) )?(?:me )?";
const END = "(?:[\\s,]*(?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*$";
const phrase = (source: string) => new RegExp(`^${OPENING}(?:${source})${END}`);

const SHOW = "(?:(?:re)?(?:montre|affiche)|isole|regarde|visualise|presente)[rz]?(?:[ -]moi)?|voir|(?:va|aller?|passe[rz]?) (?=au|a l)";
const ONLY = "(?: (?:seulement|uniquement|juste))?";
const FLOOR = "(?:(?:le|l|au|a l) )?(?:niveaux )?(?<floor>r\\+\\d+|rdc|dernier niveaux)(?: (?:seul|seulement|uniquement))?";
const MODEL = "(?:la maquette|le batiment|l immeuble|la residence)";

const ONE_FLOOR = phrase(`(?:${SHOW})${ONLY} ?${FLOOR}`);
const HIDE_FLOOR = phrase(`(?:masque|cache|enleve de la vue)[rz]? ${FLOOR}`);
/** « Le niveau 2 » : le R+1 en comptant le rez-de-chaussée, ou le R+2 ? */
const UNCLEAR_FLOOR = phrase(`(?:${SHOW}|masque[rz]?|cache[rz]?) (?:le |l )?niveaux (?<number>\\d+)`);
const EVERYTHING = phrase(`(?:${SHOW}|remet(?:s|tre|tez)) (?:tous les niveaux|tout(?: ${MODEL})?|${MODEL}(?: (?:entiere?|complete?|en entier))?)`);
const CHANGE_VIEW = "(?:(?:met(?:s|tre|tez)(?:[ -]moi)?|passe[rz]?|montre[rz]?(?:[ -]moi)?|affiche[rz]?|regarde[rz]?|voir) )?(?:(?:en|la|une|le batiment|la maquette) )?";
const TOP = phrase(`${CHANGE_VIEW}(?:vue (?:de dessus|du dessus|d en haut|de haut|du ciel|aerienne)|(?:d en haut|du dessus|de dessus))`);
const FACADE = phrase(`${CHANGE_VIEW}(?:vue (?:de face|de la rue|de la facade|cote rue)|de face|depuis la rue)`);
const OVERVIEW = phrase(`${CHANGE_VIEW}vue (?:d ensemble|generale|en perspective)|recentre[rz]?(?: (?:la maquette|la vue|le batiment))?`);
const ZOOM_IN = phrase(`(?:zoome[rz]?|rapproche[rz]?(?:[ -](?:toi|vous|moi))?)(?: (?:un peu|encore|plus|sur ${MODEL}|dans ${MODEL}))*`);
const ZOOM_OUT = phrase(`(?:dezoome[rz]?|eloigne[rz]?(?:[ -](?:toi|vous|moi))?|recule[rz]?)(?: (?:un peu|encore|plus|${MODEL}|de ${MODEL}))*`);
const TYPES = "(?:types?|typologies?)(?: de logements)?";
const BY_TYPE = phrase(
  `(?:(?:${SHOW}|met(?:s|tre|tez)|active[rz]?) )?(?:les )?couleurs? (?:par|des|de chaque|selon (?:les|le)) ${TYPES}|colore[rz]? (?:(?:les|la|le) (?:logements|maquette|batiment|facades?) )?(?:par|selon (?:les|le)) ${TYPES}|(?:${SHOW}) (?:les )?${TYPES} en couleurs?`,
);
const NATURAL = phrase(
  `(?:(?:${SHOW}|remet(?:s|tre|tez)|passe[rz]?(?: en)?) )?(?:la |en )?(?:vue |vraie |vraies |rendu )?realiste|(?:${SHOW}|remet(?:s|tre|tez)) les (?:vraies )?(?:facades|matieres)|(?:masque|cache|enleve|retire|ote|desactive)[rz]? les couleurs(?: (?:par|des) ${TYPES})?`,
);
const TURN = phrase(`(?:fai(?:s|re|tes) )?(?:tourne[rz]?|pivote[rz]?)(?: (?:autour(?: (?:du batiment|de la maquette))?|${MODEL}))?`);
const ROOF = phrase("(?:masque|cache|enleve|retire|ote)[rz]? (?:le |la )(?:toit|toiture)");

/** « Montre le R+1 », « Vue de dessus », « Zoome ». `null` si la phrase dit autre chose, ou plus que cela. */
export function viewRequested(text: string, { floorCount }: Pick<Program, "floorCount">): ViewRequest | null {
  // « L'étage 2 » est le R+2, comme « le 2e étage ».
  const sentence = normalize(text.replace(/(?<![a-zà-ÿ])[ée]tages? (?:n° ?)?(\d+)\b/gi, "R+$1"));
  const say = (message: string, suggestions: string[] = []): ViewRequest => ({ kind: "say", text: message, suggestions });

  const shown = ONE_FLOOR.exec(sentence)?.groups?.floor;
  const hidden = HIDE_FLOOR.exec(sentence)?.groups?.floor;
  const named = shown ?? hidden;
  if (named) {
    const floor = named === "rdc" ? 0 : named.startsWith("r+") ? Number(named.slice(2)) : floorCount - 1;
    if (floor >= floorCount) return say(`Le bâtiment n'a pas de niveau ${floorLabel(floor)} : il va du RDC au ${floorLabel(floorCount - 1)}.`);
    return { kind: shown ? "floor" : "hide", floor };
  }
  const unclear = UNCLEAR_FLOOR.exec(sentence)?.groups?.number;
  if (unclear) {
    const options = [Number(unclear) - 1, Number(unclear)].filter((f) => f >= 0 && f < floorCount);
    return say("De quel niveau parlez-vous ?", options.map((f) => `Montre le ${floorLabel(f)}`));
  }
  if (EVERYTHING.test(sentence)) return { kind: "floor", floor: null };
  if (TOP.test(sentence)) return { kind: "camera", view: "top" };
  if (FACADE.test(sentence)) return { kind: "camera", view: "facade" };
  if (OVERVIEW.test(sentence)) return { kind: "camera", view: "perspective" };
  if (ZOOM_OUT.test(sentence)) return { kind: "zoom", direction: "out" };
  if (ZOOM_IN.test(sentence)) return { kind: "zoom", direction: "in" };
  if (BY_TYPE.test(sentence)) return { kind: "colors", byType: true };
  if (NATURAL.test(sentence)) return { kind: "colors", byType: false };
  if (TURN.test(sentence)) return say("Faites glisser la maquette avec la souris, ou avec un doigt, pour tourner autour du bâtiment.");
  if (ROOF.test(sentence)) return say("Choisissez un niveau, à droite de la maquette : tout ce qui est au-dessus disparaît, et l'on voit l'intérieur des logements.", [`Montre le ${floorLabel(floorCount - 1)}`]);
  return null;
}
