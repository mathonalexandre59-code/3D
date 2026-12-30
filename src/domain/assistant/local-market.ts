import type { Interpretation, MarketTopic } from "./interpretation";

/**
 * Reconnaît une question sur le marché local. La réponse vient des données publiques de la commune
 * (`src/domain/market`) : ni les règles ni l'IA n'écrivent un chiffre.
 */

/** Une modification à faire, ou une valeur à enregistrer : la phrase ne se résume pas à une question. */
const IS_CHANGE =
  /^(?:remplac|transform|ajout|rajout|retir|enlev|suppri|agrandi|redui|diminu|augment|baiss|pass|met(?:s|t|tre|tez)?\b|fix|double|cree|propos|gener|imagin|dupli)|\d ?(?:€|eur)/;
/** La question porte sur le programme lui-même, pas sur ce qui l'entoure. */
const ABOUT_PROGRAM = /\b(?:(?:mon|notre|ce|cette|le|la|du|l) (?:programme|projet|residence|batiment|immeuble|scenario)|loger|accueillir)\b/;
/** « Ici », « dans le quartier » : la question porte sur les environs. */
const AROUND = /\b(?:ici|alentours?|environs?|localement|quartier|secteur|ville|commune|coin)\b/;

const PROGRAM: RegExp[] = [
  /\bquel(?:le)?s? (?:programme|programmation|typologies?|repartition|logements)\b.*\b(?:pertinente?s?|adaptee?s?|ideale?s?|recherchee?s?|demandee?s?|construire)\b/,
  /\b(?:que|quoi)(?: faut[ -]il| (?:dois|devrais|doit|devrait)[ -](?:je|on))? construire\b/,
  /\b(?:adapte|correspond|coheren|compar|confront|situe|colle|repond)[a-z]* .*\b(?:au|du|le) marche\b/,
];

function topicOf(sentence: string, hasPlace: boolean): MarketTopic | null {
  const isLocal = hasPlace || AROUND.test(sentence);
  const isAboutProgram = ABOUT_PROGRAM.test(sentence);
  if (PROGRAM.some((pattern) => pattern.test(sentence))) return "program";
  // « Combien de m² à louer ? » parle de surfaces ; « à combien louer ? » parle de loyers.
  if (/\bloyers?\b|\ba combien\b.*\blou(?:er|e|ent)\b/.test(sentence)) return "rents";
  if (/\bprix du marche\b|\bprix (?:de l |d un |du )?immobilier\b|\bventes? immobilieres?\b|\bse vend(?:ent)?\b/.test(sentence)) return "sales";
  if (isLocal && !isAboutProgram && /\bprix\b|\bventes?\b/.test(sentence)) return "sales";
  if (/\bparc (?:locatif )?social\b|\bhlm\b|\bvacance locative\b/.test(sentence)) return "social";
  // « Combien de logements sociaux ? » peut viser le programme : on ne tranche que si un lieu est cité.
  if (isLocal && !isAboutProgram && /\blogements (?:sociaux|vacants|vides)\b/.test(sentence)) {
    return /\b(?:faut|faudrait|doit|devrait|obligat[a-z]*|sru)\b/.test(sentence) ? null : "social";
  }
  if (!isAboutProgram && /\bmenages?\b|\bdemograph[a-z]*|\bhabitants?\b|\bpopulation\b/.test(sentence)) return "households";
  if (/\b(?:le|du|de|au|ce) marche\b|^marche\b(?! a )|\bdonnees (?:locales|publiques)\b|\b(?:insee|dvf|rpls)\b/.test(sentence)) return "overview";
  return null;
}

/** « à Lyon », « au Havre », « à La Roche-sur-Yon » : le lieu cité, reconnu à sa majuscule. */
const WORD = "(?![TF]\\d|R\\+|RDC)\\p{Lu}[\\p{L}'’-]*";
const PLACE = new RegExp(
  `(?:^|\\s)(?:à|À|a|A|au|Au|aux|Aux|sur|Sur|dans|Dans)\\s+((?:(?:la|le|les)\\s+|l['’])?${WORD}(?:\\s(?:(?:de|du|des|la|le|les|sur|sous|en|et|aux?)\\s)*(?:[ld]['’])?${WORD})*(?:\\s\\d{1,2}(?:er|e|ème)?(?![\\p{L}\\d]))?)`,
  "u",
);
const NOT_A_PLACE = /^(?:DVF|INSEE|RPLS|HLM|(?:la\s+)?r[ée]sidence\b)/i;

export function interpretMarket(sentence: string, text: string): Interpretation | null {
  if (/\bloyers?\b.*\b(?:plafon|encadr|reglement)[a-z]*|\bplafonds? de loyers?\b/.test(sentence)) {
    return { kind: "unsupported", topic: "regulation" };
  }
  if (/\bconcurren[a-z]*|\bdemandeurs?\b|\bdemandes? de logements?(?: sociaux| social)?\b/.test(sentence)) {
    return { kind: "unsupported", topic: "market" };
  }
  if (IS_CHANGE.test(sentence)) return null;
  const cited = PLACE.exec(text)?.[1].trim();
  const place = cited && !NOT_A_PLACE.test(cited) ? cited.slice(0, 80) : null;
  const topic = topicOf(sentence, place !== null);
  return topic && { kind: "market", topics: [topic], place };
}
