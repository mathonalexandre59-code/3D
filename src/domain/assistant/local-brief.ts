import { readBrief, sentencesOf, type Found } from "../brief";
import type { Interpretation } from "./interpretation";
import { normalize } from "./normalize";

/** Sans l'un de ces mots, « propose trois scénarios » parle des typologies, pas du terrain. */
const ABOUT_SITE = /\b(?:terrain|parcelle|foncier|implant[a-z]*|constru[a-z]*|batir|faisabilite)\b/;
/** « Ajoute au moins 3 T4 » modifie le programme : ce n'est pas une consigne. */
const IS_CHANGE = /^(?:r?ajoute|retire|enleve|supprime|remplace|cree|passe|augmente|reduis)[rz]?\b(?!.*\bconsignes?\b)/;

/** Vrai si l'information n'a de sens que pour le terrain ou les consignes. */
const isSpecific = (found: Found) =>
  found.kind === "requirement" ? found.requirement.min !== found.requirement.max : ["site_area", "site_size", "street_side", "parking_mode", "drop"].includes(found.kind);

/**
 * Reconnaît, sans IA, une phrase qui décrit le terrain, pose une consigne ou demande une étude.
 * Elle doit être comprise en entier : une condition ignorée fausserait toute l'étude.
 */
export function interpretBrief(text: string): Interpretation | null {
  const sentence = normalize(text);
  if (IS_CHANGE.test(sentence)) return null;
  const { readings, complete } = readBrief(text);
  if (!complete) return null;
  const isStudy = readings.some((r) => r.found.kind === "study") && ABOUT_SITE.test(sentence);
  if (!isStudy && !readings.some((r) => isSpecific(r.found))) return null;
  return { kind: "brief", lines: sentencesOf(text).map((line) => line.slice(0, 300)).slice(0, 12), note: null };
}

const LOOKUP = /^(?:combien|quel|quels|quelles?|est ce|y a t il|donne|affiche|montre|rappelle|resume|decris|(?:le |la |les |mes )?(?:consignes|emprise|surface|hauteur|nombre))\b|\?$/;
const NOT_LOOKUP = /\b(?:ajout|retir|suppri|enlev|remplac|augment|redui|agrandi|pass|met|faut|devrai|conseil|pourquoi|comment|si|loyers?|prix|construire|maximum|minimum|au moins|au plus|propos)[a-z]*\b/;
const REQUIREMENTS = /\b(?:consignes?|exigences?|contraintes? (?:de depart|du projet))\b/;
const SITE = /\b(?:terrain|parcelle|emprise|espaces? verts?|pleine terre|stationnements?|parkings?|places? de (?:stationnement|parking)|retraits?|implantation|ensoleillement|soleil|hauteur (?:du|des|de l) (?:batiments?|immeuble))\b/;

/** « Les consignes sont-elles respectées ? », « Combien de places de stationnement ? » */
export function interpretSiteQuestion(sentence: string): Interpretation | null {
  if (!LOOKUP.test(sentence)) return null;
  const topic = REQUIREMENTS.test(sentence) && !/\b(?:ajout|retir|suppri|enlev|efface|modifi)[a-z]*\b/.test(sentence) ? "requirements" : SITE.test(sentence) && !NOT_LOOKUP.test(sentence) ? "site" : null;
  return topic && { kind: "question", queries: [{ topic, typology: null, floor: null }] };
}

/**
 * Les phrases que l'IA peut écrire : exactement ce que comprend la lecture gratuite.
 * Un test vérifie que chaque forme est lue en entier.
 */
export const BRIEF_FORMS = [
  "Terrain de {n} m²",
  "Terrain de {n} m x {n} m",
  "Rue au {nord, sud, est, ouest, nord-est, sud-ouest…}",
  "R+{n} maximum",
  "Hauteur maximale {n} m",
  "Emprise au sol {n} % maximum",
  "Espaces verts {n} % minimum",
  "Retrait de {n} m par rapport à la rue",
  "Retrait de {n} m par rapport aux limites",
  "Retrait de la moitié de la hauteur par rapport aux limites",
  "{n} m entre les bâtiments",
  "{n} place de stationnement par logement",
  "{n} places de stationnement minimum",
  "Stationnement en sous-sol",
  "Stationnement en surface",
  "{n} logements maximum",
  "{n} logements minimum",
  "Au moins {n} T4",
  "{n} % de T4 minimum",
  "T3 de {n} m² minimum",
  "Surface habitable {n} m² maximum",
  "Retire la consigne de {hauteur, emprise, espaces verts, retrait, stationnement, niveaux}",
  "Propose {n} implantations sur le terrain",
];
