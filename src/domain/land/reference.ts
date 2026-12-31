import { PARCEL_ID } from "../site/land";

/** Une référence cadastrale lue dans un texte : « AB 123 », « section AB n° 0123 », « 59512000AB0123 ». */
export interface ParcelReference {
  /** L'identifiant complet, s'il a été donné. */
  id: string | null;
  section: string;
  number: string;
  /** « 012 » : ancienne commune absorbée. « 000 » sinon. */
  prefix: string;
  /** Le reste du texte : une commune, un code postal. */
  place: string;
}

export function readReference(text: string): ParcelReference | null {
  const plain = text.toUpperCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, " ").trim();
  const full = plain.replace(/[\s-]/g, "");
  if (PARCEL_ID.test(full)) return { id: full, prefix: full.slice(5, 8), section: full.slice(8, 10), number: full.slice(10), place: "" };
  const match = /(?:^|\s)(?:(?:LA |MA |UNE )?PARCELLE(?:S)?(?: CADASTREE)?\s+)?(?:SECTION\s+)?(?:(\d{3})\s+)?(?!(?:N|AU|DE|DU|LA|LE|ET|EN|RUE)\b)(\d?[A-Z]{1,2})\s*(?:N[°ºO]\s*|NUMERO\s+|-\s*)?0*(\d{1,4})(?=$|[\s,;.])/.exec(plain);
  if (!match) return null;
  const [whole, prefix, section, number] = match;
  const said = /PARCELLE|SECTION|CADASTR/.test(plain);
  const before = plain.slice(0, match.index);
  const after = plain.slice(match.index + whole.length);
  // « 12 B 4 rue de Lille » est une adresse : sans le mot « parcelle », la référence doit ouvrir le texte.
  if (!said && (before.trim() !== "" || /\b(?:RUE|AVENUE|AV|BOULEVARD|BD|PLACE|CHEMIN|IMPASSE|ALLEE|ROUTE|QUAI|COURS|SQUARE)\b/.test(after))) return null;
  const place = `${before} ${after}`
    .replace(/^[\s,;.:-]*(?:(?:RE)?CHERCHE|(?:RE)?TROUVE|LOCALISE|OUVRE|AFFICHE|MONTRE)[RZ]?\b/, " ")
    .replace(/\b(?:LA|MA|UNE|LE|MON|NOTRE|CETTE)? ?(?:PARCELLES?|SECTION|CADASTREES?|CADASTRE|REFERENCE|TERRAIN|EST(?: LA)?)\b/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;.:-]*(?:(?:A|AU|AUX|SUR|COMMUNE DE|VILLE DE)\s+)?|[\s,;.:-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return { id: null, prefix: prefix ?? "000", section: section.padStart(2, "0"), number: number.padStart(4, "0"), place };
}
