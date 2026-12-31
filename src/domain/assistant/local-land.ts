import { readReference } from "../land/reference";

/** Une voie, un code postal ou un numéro : sans cela, « mon terrain est à Lille » ne désigne aucune parcelle. */
const STREET = /\b(?:rue|avenue|av|boulevard|bd|place|chemin|impasse|allee|route|quai|cours|square|sentier|passage|faubourg|residence|lieu dit|hameau|voie|esplanade|promenade|ruelle|villa|cite)\b/;
const SITUATED = /^(?:(?:le|mon|notre|ce) (?:terrain|projet)|(?:la|ma|notre|cette) parcelle|l adresse(?: (?:du|de (?:mon|notre)) (?:terrain|projet))?)(?: (?:est|se (?:trouve|situe)))?(?: situee?)?\s*:?\s*(?:au|a l adresse|a|aux|sur|dans|:)?\s+(?=\S)/;
const SEARCH = /^(?:cherche|recherche|trouve|retrouve|localise|ouvre|affiche|montre)[rz]?(?: moi)?\s+(?:(?:le|mon|notre) terrain|(?:la|ma|notre) parcelle|l adresse)\s*:?\s*(?:au|a l adresse|a|aux|sur|dans|de la|de l|du|de)?\s+(?=\S)/;

/** Le texte sans majuscule ni accent, LETTRE POUR LETTRE : on y repère un passage, puis on le reprend dans l'original. */
const fold = (text: string) => Array.from(text, (c) => (/['’\s]/.test(c) ? " " : c.toLowerCase().normalize("NFD")[0])).join("");

/**
 * « Mon terrain est au 12 rue de la Paix à Lille », « parcelle AB 123 à Roubaix » : le texte à chercher
 * sur la carte du cadastre. `null` si la phrase dit autre chose, ou plus que cela.
 */
export function landToFind(text: string): string | null {
  const line = text.normalize("NFC").replace(/\s+/g, " ").trim().replace(/[.!\s]+$/, "");
  if (line.length > 200 || /[?\n;]/.test(line)) return null;
  const sentence = fold(line);
  const reference = readReference(line);
  // Sans le mot « parcelle », seules deux lettres majuscules comptent : « T4 » est un logement.
  if (reference && !reference.id && !/parcelle|section|cadastr/.test(sentence) && !/^[A-Z]{2}\s?\d+\s+\D/.test(line)) return null;
  if (reference) {
    // « Parcelle AB 123, 1 200 m², R+3 » décrit aussi des règles : c'est la lecture du brief qui s'en charge.
    if (/\d(?!\d{0,4}\b)|m2|m²|%|\br\+|\blogements?\b|\bniveaux?\b/i.test(reference.place)) return null;
    if (/\b(?:retire|supprime|enleve|remplace|ajoute)[rz]?\b/.test(sentence)) return null;
    return reference.id ?? `${reference.prefix === "000" ? "" : `${reference.prefix} `}${reference.section.replace(/^0/, "")} ${Number(reference.number)}${reference.place ? ` ${reference.place}` : ""}`;
  }
  const opening = SITUATED.exec(sentence) ?? SEARCH.exec(sentence);
  if (!opening) return null;
  const place = sentence.slice(opening[0].length);
  // Une adresse a une voie. Le reste (surface, niveaux…) décrit le programme ou ses règles.
  if (!STREET.test(place) || /^(?:nord|sud|est|ouest)\b/.test(place) || /\b(?:m2|metres?|logements?|niveaux?|maximum|minimum)\b|%|\br\+/.test(place)) return null;
  return line.slice(opening[0].length);
}
