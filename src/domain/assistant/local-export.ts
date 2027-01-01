import { normalize } from "./normalize";

const VERB = "(?:exporte|telecharge|imprime|envoie|envoye|genere|prepare|sor|cree|edite|recupere|partage|transmet)(?:[rz]|ts?|s|tre|tez)?|fai(?:s|re|tes)";
const OPENING = `^(?:(?:bonjour|bonsoir|salut)[\\s,!.]*)?(?:(?:est ce que )?(?:tu peux|vous pouvez|peux[ -]tu|pouvez[ -]vous|je (?:veux|voudrais|souhaite)|j aimerais|il (?:faut|faudrait)|comment) )?`;
const THING = "(?:(?:un |le |les |mon |mes |ce |cet |la |une |tout le |l )?(?:export|pdf|plans?|projet|dossier|document|fiche|planches?|logements)(?: (?:du|de la|de ce|de l|des|de|d un) (?:projet|logements|batiment|immeuble|terrain|niveaux|plans?|residence)){0,2}(?<unit> [a-z]{1,2}\\d{3,4})?)";
const AS = "(?: (?:en|au format|sous forme de|dans un) (?:pdf|fichier pdf|document))?";
const WHOM = "(?: (?:a|au|pour|chez|vers) (?:un |mon |le |notre |mes |les |nos |des )?(?:clients?|maitre d ouvrage|bailleur|promoteur|architecte|collegues?|equipe))?";
const HOW = "(?: (?:par|dans un) (?:mail|e-mail|email|courriel|message))?";
const END = "(?:[\\s,]*(?:svp|stp|merci|s il (?:te|vous) plait))?[\\s.!?]*$";
const REQUEST = new RegExp(`${OPENING}(?:${VERB}) (?:moi )?(?:en pdf )?${THING}${AS}${WHOM}${HOW}${AS}${END}`);

/** « Exporte en PDF », « Télécharge » : sans dire quoi, c'est ce que l'on regarde. */
const BARE = new RegExp(`${OPENING}(?:exporte|telecharge|imprime)(?:[rz]|s)?(?:[ -]moi)?(?: (?:ca|cela|tout))?${AS}${WHOM}${HOW}${END}`);

/** Ce que l'utilisateur veut remettre à un client. */
export interface ExportRequest {
  scope: "project" | "unit" | null;
  /** Le numéro du logement, s'il est donné : « A102 ». */
  label: string | null;
}

/**
 * « Exporte le plan en PDF », « Envoie le plan du logement A102 à mon client ». `null` si la phrase dit
 * autre chose, ou plus que cela.
 */
export function exportRequested(text: string): ExportRequest | null {
  const sentence = normalize(text);
  if (BARE.test(sentence)) return { scope: null, label: null };
  const found = REQUEST.exec(sentence);
  if (!found) return null;
  // « Fais un plan », « crée un projet » : une création, pas un export.
  const isExport = /pdf|client|mail|courriel|message|export|telecharge|imprime|partage|transmet|maitre d ouvrage/.test(sentence);
  if (!isExport) return null;
  const label = found.groups?.unit?.trim().toUpperCase() ?? null;
  const scope = label || /\blogements\b/.test(sentence) ? "unit" : /\b(?:projet|dossier|batiment|immeuble|residence|niveaux)\b/.test(sentence) ? "project" : null;
  return { scope, label };
}
