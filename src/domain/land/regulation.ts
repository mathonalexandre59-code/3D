import { tableAt, type ZoneTable } from "./tables";
import { normalize } from "../assistant/normalize";
import type { Requirement, Source, Subject } from "../requirements/schema";

/*
 * Cherche dans le règlement d'un PLU ce qu'il dit d'une zone, règle par règle.
 *
 * Un règlement donne presque toujours PLUSIEURS valeurs : selon la bande constructible, le secteur,
 * les annexes, les bâtiments existants. Le programme ne choisit donc jamais : il montre les valeurs
 * trouvées, chacune avec sa phrase et sa page, et l'utilisateur retient celle de son projet.
 *
 * Lecture gratuite, par règles, sans IA. Ce qui n'est pas trouvé est annoncé comme tel.
 */

/** Les règles nécessaires au gabarit et à l'implantation, dans l'ordre où l'on en a besoin. */
export const TOPICS = ["height", "footprint", "street", "boundary", "gap", "green", "parking"] as const;
export type Topic = (typeof TOPICS)[number];

export interface Candidate {
  subject: Subject;
  min: number | null;
  max: number | null;
  /** La phrase, avec ce qui l'introduit. */
  quote: string;
  page: number;
  /** Les secteurs cités par la phrase, tels qu'écrits : « UCb ». */
  sectors: string[];
  /** Vrai si la phrase parle d'autre chose que d'un bâtiment neuf : annexe, clôture, extension… */
  isSpecial: boolean;
  /** Vrai si la phrase ne concerne que d'autres secteurs que celui du terrain. */
  isElsewhere: boolean;
}
export interface TopicReading {
  topic: Topic;
  candidates: Candidate[];
  /** Première page où le règlement traite ce sujet pour cette zone. */
  page: number | null;
  /** Vrai si le texte dit que rien n'est réglementé. */
  isFree: boolean;
  /** Des phrases chiffrées que l'application ne sait pas transformer en règle : à lire. */
  notes: { quote: string; page: number }[];
}
export interface RegulationReading {
  /** Le nom du chapitre retenu : « UC » pour un terrain en « UCb ». `null` : zone introuvable. */
  chapter: string | null;
  pages: { first: number; last: number } | null;
  topics: TopicReading[];
}
export interface TextPage {
  page: number;
  text: string;
  /** Les tableaux de la page dont les colonnes sont des zones. Le texte dit où ils se trouvent. */
  tables?: ZoneTable[];
}

// ─────────────────────────── La zone ───────────────────────────

/** « UCA1.1 » se lit aussi dans les chapitres « UCA1 », « UCA », « UC » et « U ». Du plus précis au plus large. */
export function zoneFamily(zone: string): string[] {
  const code = zone.trim().replace(/^zone\s+/i, "").split(/[\s,;/]/)[0].replace(/[+*]+$/, "");
  const family = [code];
  const add = (next: string) => {
    if (next !== "" && !family.includes(next)) family.push(next);
  };
  let current = code;
  while (current.length > 1) {
    const shorter = current.replace(/(?:[.\-_]?\d+|[.\-_]|[a-z]|[A-Z])$/, "");
    if (shorter === current || /^\d*$/.test(shorter)) break;
    // « 1AU » ne se réduit pas à « 1A » : AU est une zone à urbaniser, A une zone agricole.
    if (/^\d*AU$/.test(current)) {
      add("AU");
      break;
    }
    current = shorter;
    add(current);
  }
  return family;
}

/** Un nom de zone tel qu'écrit dans un règlement : UA, UCb1, 1AUh, N, Uy1Z… */
const CODE = "\\d?(?:U|AU|N|A)(?:[A-Z]{0,3}\\d{0,2}(?:\\.\\d)?[a-z]{0,3}\\d{0,2}Z?)";
const ARTICLE = new RegExp(`^\\W*ARTICLE\\s+(${CODE})\\s*[-.–:]?\\s*\\d{1,2}\\b`, "i");
const CHAPTER = new RegExp(
  `^[\\W\\dIVX.]*(?:(?:TITRE|CHAPITRE|SECTION|PARTIE|FICHE)\\b[^A-Za-z]*[\\dIVX]*\\W*)?(?:PLU\\b.{0,40}?)?(?:(?:DISPOSITIONS|R[ÈE]GLES?|R[ÈE]GLEMENT|CARACT[ÈE]RE)\\b.{0,60}?)?\\b(?:ZONES?|R[ÈE]GLEMENT)\\s+(${CODE})(?![\\wÀ-ÿ])`,
  "i",
);
const WORDS = /^[\W\dIVX.]*(?:(?:TITRE|CHAPITRE|SECTION|PARTIE)\b.{0,12}?)?(?:DISPOSITIONS|R[ÈE]GLES?|R[ÈE]GLEMENT)(?:\s+(?:G[ÉE]N[ÉE]RALES?|PARTICULI[ÈE]RES?|SP[ÉE]CIFIQUES?|APPLICABLES?|RELATIVES?|COMMUNES?))*\s+(?:[ÀA]|AUX|DANS|DES?|EN|POUR)\s+(?:LA\s+|LES\s+|TOUTES\s+LES\s+)?ZONES?\s+(URBAINES?|[ÀA]\s+URBANISER|AGRICOLES?|NATURELLES?)/i;
const isUpper = (text: string) => /^\d*[A-Z]/.test(text);

/** Le nom de zone annoncé par une ligne qui ressemble à un titre, ou `null`. */
function headingZone(line: string): { code: string; weight: number } | null {
  if (line.length > 130) return null;
  // Une ligne du sommaire : « … 12 » après des points, ou une phrase.
  if (/\.{4,}|\s\.\s\.\s/.test(line)) return null;
  const article = ARTICLE.exec(line);
  if (article && isUpper(article[1])) return { code: article[1], weight: 3 };
  const words = WORDS.exec(line)?.[1].toUpperCase();
  // « Dispositions applicables aux zones urbaines | UA : » : le chapitre est nommé à la fin.
  const named = words && new RegExp(`[|:–-]\\s*(${CODE})\\s*:?\\s*$`).exec(line)?.[1];
  if (named) return { code: named, weight: 2 };
  if (words) return { code: words.startsWith("URB") ? "U" : words.startsWith("AGR") ? "A" : words.startsWith("NAT") ? "N" : "AU", weight: 1 };
  const chapter = CHAPTER.exec(line);
  return chapter && isUpper(chapter[1]) && !/[.;]$/.test(line.trim()) ? { code: chapter[1], weight: 2 } : null;
}

const sameZone = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Les pages du chapitre d'une zone : la plus longue suite de pages dont les titres la nomment. */
export function zonePages(pages: readonly TextPage[], zone: string): { chapter: string; pages: TextPage[] } | null {
  /** Pour chaque page, le chapitre où elle se trouve : celui de ses titres, sinon celui de la page précédente. */
  let current: string | null = null;
  const owners = pages.map(({ text }) => {
    const votes = new Map<string, number>();
    for (const line of text.split("\n")) {
      const heading = headingZone(line);
      if (heading) votes.set(heading.code, (votes.get(heading.code) ?? 0) + heading.weight);
    }
    // Un sommaire cite toutes les zones : il n'appartient à aucune.
    const roots = new Set([...votes.keys()].map((code) => zoneFamily(code).at(-2) ?? code));
    if (roots.size > 4) return (current = null);
    const best = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    // « Zones urbaines » rappelé dans le chapitre UA : on y est encore.
    if (best && !(current && zoneFamily(current).some((name) => sameZone(name, best)))) current = best;
    return current;
  });
  const names = new RegExp(`(?<![\\w-])${zoneFamily(zone)[0].replace(/\./g, "\\.")}(?![\\wÀ-ÿ])`);
  for (const code of zoneFamily(zone)) {
    // Le chapitre « UA » contient les pages titrées « UA », mais aussi « UAa ».
    const belongs = (owner: string | null) => owner !== null && zoneFamily(owner).some((name) => sameZone(name, code));
    let best: [number, number] | null = null;
    let bestScore = 0;
    for (let i = 0; i < owners.length; i++) {
      if (!belongs(owners[i])) continue;
      let end = i;
      while (end + 1 < owners.length && belongs(owners[end + 1])) end += 1;
      // Entre deux passages, celui qui cite le plus souvent la zone exacte est le bon.
      const score = end - i + 1 + 3 * pages.slice(i, end + 1).filter(({ text, tables = [] }) => names.test(text) || tables.some(({ rows }) => rows.some(({ cells }) => cells.some(({ zones }) => zones.some((name) => names.test(name)))))).length;
      if (score > bestScore) [best, bestScore] = [[i, end], score];
      i = end;
    }
    // Une seule page : une simple mention, sauf dans un très court règlement.
    if (best && (best[1] - best[0] >= 2 || pages.length < 12)) return { chapter: owners[best[0]] && sameZone(owners[best[0]]!, code) ? owners[best[0]]! : code, pages: pages.slice(best[0], best[1] + 1) };
  }
  return null;
}

// ─────────────────────────── Les sujets ───────────────────────────

const TOPIC_TITLES: [Topic, RegExp][] = [
  ["gap", /implantation.{0,80}(?:les unes par rapport|unes aux autres|meme (?:propriete|terrain|unite fonciere|parcelle))|distances? entre.{0,20}(?:constructions|batiments)/],
  ["boundary", /(?:implantation|retrait|recul|distance).{0,90}limites?(?: separatives?| laterales?| de fond| de propriete|$)|limites? separatives?(?: laterales?)?$/],
  ["street", /(?:implantation|retrait|recul|distance).{0,90}(?:voies?|voirie|emprises? publiques?|alignement|domaine public|rues?)/],
  ["footprint", /emprise(?:s)? au sol|coefficient d emprise/],
  ["height", /\bhauteurs?\b|\bgabarits?\b|volumetrie/],
  ["green", /espaces? (?:libres?|verts?|boises?|non batis)|plantations?|vegetalis|pleine terre|surfaces? non imperm|coefficient de biotope|traitement environnemental|abords des constructions/],
  ["parking", /\bstationnements?\b/],
];
/** Un titre qui ne parle d'aucun de ces sujets ferme le précédent. */
const OTHER_TITLE = /\b(?:aspects?|clotures?|desserte|acces|voiries?|reseaux?|occupations?|destinations?|caracteristiques?|superficie|qualite|insertion|facades?|toitures?|energ\w+|numerique|communications?|patrimoine|mixite|equipements?|definitions?|lexique|usages?|affectations?)\b/;
/** Un numéro d'article ancien suffit : le contenu des articles 6 à 13 est le même dans tous les PLU d'avant 2016. */
const NUMBERED: Record<string, Topic> = { 6: "street", 7: "boundary", 8: "gap", 9: "footprint", 10: "height", 12: "parking", 13: "green" };

/** Un titre en capitales continue souvent à la ligne suivante : « … AUX LIMITES / SEPARATIVES ». */
function joinTitles(lines: readonly string[]): string[] {
  const isCapital = (line: string) => {
    const letters = line.replace(/[^\p{L}]/gu, "");
    return letters.length > 4 && letters === letters.toUpperCase();
  };
  const result: string[] = [];
  for (const line of lines) {
    const last = result.at(-1);
    if (last !== undefined && isCapital(line) && isCapital(last) && !/^\W*(?:ARTICLE|SECTION|CHAPITRE|TITRE|\d)/.test(line) && last.length + line.length < 165) result[result.length - 1] = `${last.trim()} ${line.trim()}`;
    else result.push(line);
  }
  return result;
}

function titleTopic(line: string): Topic | "other" | null {
  const text = normalize(line).replace(/[^a-z0-9+ ]+/g, " ").replace(/\s+/g, " ").trim();
  if (text.length > 170 || text.length < 6) return null;
  const isArticle = /^(?:sous )?(?:article|section|chapitre|paragraphe)\b/.test(text);
  const isNumbered = isArticle || /^\W*(?:[ivx]+|[a-z]?\d{1,2}|[a-h])(?:[ .)-]+\d{1,2})*[ .)°-]+\p{L}/iu.test(line);
  const letters = line.replace(/[^\p{L}]/gu, "");
  const isCapital = letters.length > 8 && letters === letters.toUpperCase();
  const isShort = text.length <= 95 && !/[.,;]$/.test(line.trim()) && /^[\W\d]*\p{Lu}/u.test(line);
  if (!isNumbered && !isCapital && !isShort) return null;
  // « La hauteur maximale est fixée à 12 m » est une règle, pas un titre.
  if (/\b(?:est|sont|doit|doivent|peut|peuvent|devra|devront|pourra|pourront|sera|seront|ne|fixee?s?|egale?)\b/.test(text) || (/\d ?(?:m|metres?|%)(?![a-z])/.test(text) && !isArticle)) return null;
  const topic = TOPIC_TITLES.find(([, pattern]) => pattern.test(text))?.[0];
  if (topic) return topic;
  if (!isNumbered && !isCapital) return null;
  const number = /^article (?:\d?[a-z]{1,6}\d{0,2}[a-z]{0,3} ?)?(\d{1,2})(?: |$)/.exec(text)?.[1];
  if (number && text.length < 24) return NUMBERED[number] ?? "other";
  return isArticle || OTHER_TITLE.test(text) ? "other" : null;
}

// ─────────────────────────── Les valeurs ───────────────────────────

const N = "(\\d+(?:\\.\\d+)?)";
const SPECIAL =
  /\b(?:annexes?|abris?|piscines?|bassins?|clotures?|portails?|murets?|garages?|carports?|velos?|cycles?|agrandissements?|extensions?|surelevations?|reconstructions?|rehabilitations?|existante?s?|existant|changements? de destination|services? publics?|equipements? (?:collectifs?|publics?|d interet)|interet collectif|ouvrages? techniques?|cheminees?|antennes?|commerces?|commercia\w*|bureaux|hotel\w*|industri\w*|artisan\w*|entrepots?|activites?|agricoles?|serres?|transformateurs?|electricite|eoliennes?|isolation|saillies?|balcons?|debords?|terrasses?|marquises?|auvents?|pergolas?|visiteurs?|ferree?s?|autoroutes?|cours d eau|fosses?|canal|berges?|residences? (?:etudiantes?|seniors?|services?)|foyers?|hebergements?|derogations?|ravalements?|carrieres?|camping\w*|totems?|enseignes?)\b/;
const NOT_RULED = /(?:non|pas) reglemente|sans objet|n est pas (?:reglemente|limite)|il n est pas fixe|n est pas fixee?|aucune (?:regle|prescription|disposition|obligation)|pas de (?:prescription|regle|limitation)/;

/** « hors balcons », « débords de toits exclus » : une précision, pas le sujet de la phrase. */
const withoutAsides = (text: string) => text.replace(/\b(?:hors|hormis|a l exception|a l exclusion|sauf|excepte\w*)\b[^,.;:]*/g, " ").replace(/debords? (?:de )?toits? exclus?|\bexistante?s? (?:et|ou) (?:a|futures?|projetee?s?)\b/g, " ");
/** « à l'exception du secteur UCb » : le secteur cité est justement celui où la règle ne s'applique pas. */
const EXCEPT = /(?:exception|exclusion|\bhors|\bsauf|\bexcept\w*)[^.;]{0,60}$/i;

type Role = "retreat" | "height" | "size" | "area" | null;
const ROLES: [Role, RegExp][] = [
  ["retreat", /\b(?:retraits?|reculs?|reculee?s?|distances?|marges?|ecart\w*|eloigne\w*|prospects?|implantee?s?|implanter|s implanter)\b/g],
  ["height", /\b(?:hauteurs?|haut|altitude|egout|faitage|acrotere|sabliere|gabarits?|attique)\b/g],
  ["size", /\b(?:bandes?|profondeurs?|largeurs?|large|longueurs?|lineaires?|facades?|rayon|perimetre|tranches?|tous les|pentes?|epaisseur|saillies?|debords?|voies? de|diametre|circonference|perimetre|premiers?|plateforme|chaussee|troncon)\b/g],
  ["area", /\b(?:surfaces?|superficies?|terrains? de|unites? foncieres? de|parcelles? de)\b/g],
];
/** Ce que mesure un nombre : le mot le plus proche avant lui, ou juste après. */
function roleOf(before: string, after: string): Role {
  if (/^ ?(?:de |d )?(?:profondeur|largeur|large|longueur|long|facade|lineaire|epaisseur|part et d autre|diametre|circonference|rayon)/.test(after)) return "size";
  if (/^ ?(?:de |d )?(?:hauteur|haut\b)|^ ?(?:au |a l |a la )?(?:egout|faitage|acrotere|sabliere)/.test(after)) return "height";
  if (/^ ?(?:de |d )?(?:retrait|recul|distance)/.test(after)) return "retreat";
  let best: { role: Role; at: number } = { role: null, at: -1 };
  const near = before.slice(-150);
  for (const [role, pattern] of ROLES) for (const match of near.matchAll(pattern)) if (match.index > best.at) best = { role, at: match.index };
  // « au moins égal à la moitié de la hauteur, avec un minimum de 4 m » : un recul, pas une hauteur.
  const isFloor = /(?:(?:un |au )?minimum(?: de)?|inferieure?s? a|au moins(?: egale?s?)?(?: a| de)?) ?$/.test(before) && !/hauteurs?(?: [a-z]+){0,2} (?:minimum|minimale)[^.;]{0,12}$/.test(before);
  const isExplicit = /(?:avec|sans) [^.;]{0,24}(?:minimum de|inferieure?s? a) ?$/.test(before);
  return ((best.role === "height" && isFloor) || (best.role === "size" && isExplicit)) && /\b(?:retraits?|reculs?|distances?|marges?|ecart\w*|implant\w+|limites? separatives?)\b/.test(before) ? "retreat" : best.role;
}

interface Value {
  subject: Subject;
  min: number | null;
  max: number | null;
  at: number;
}
const SMALLER = /\b(?:maxim\w+|au plus|exced\w+|depass\w+|superieure?s?|limitee?s? a|jusqu a|plafon\w+)\b/;

function valuesIn(topic: Topic, text: string): Value[] {
  const values: Value[] = [];
  const push = (subject: Subject, side: "min" | "max", value: number, at: number) => values.push({ subject, min: side === "min" ? value : null, max: side === "max" ? value : null, at });
  const meters = (accept: (role: Role, value: number, before: string, after: string) => boolean, keep: (value: number, at: number) => void) => {
    for (const match of text.matchAll(new RegExp(`(?<![\\d.+/])${N} ?(?:metres?|m|ml)(?![a-z0-9])`, "g"))) {
      const [before, after] = [text.slice(0, match.index), text.slice(match.index + match[0].length)];
      if (accept(roleOf(before, after), Number(match[1]), before, after)) keep(Number(match[1]), match.index);
    }
  };
  switch (topic) {
    case "height":
      // « une hauteur de 3,50 m minimum » impose une hauteur sous plafond, pas un maximum.
      meters((role, value, before, after) => role === "height" && value >= 3 && value <= 150 && !/^ ?(?:au )?min/.test(after) && !/(?:au moins|minimum|minimale)[^0-9]{0,14}$|[>≥] ?$/.test(before), (value, at) => push("height", "max", value, at));
      for (const match of text.matchAll(/\br\+(\d{1,2})(?!\d)(?! ?=)/g)) push("floors", "max", Number(match[1]) + 1, match.index);
      for (const match of text.matchAll(/(?<![\d.])(\d{1,2}) niveaux(?! (?:de sous|en sous|supplement))/g)) if (Number(match[1]) >= 1 && Number(match[1]) <= 30) push("floors", "max", Number(match[1]), match.index);
      break;
    case "footprint":
      for (const match of text.matchAll(new RegExp(`(?<![\\d.])${N} ?(?:%|pour ?cents?)`, "g"))) {
        const near = text.slice(0, match.index);
        // « 30 % d'espaces verts » dans l'article sur l'emprise.
        if (/(?:espaces? verts?|pleine terre|pente)[^0-9]{0,40}$/.test(near)) continue;
        if (Number(match[1]) >= 5 && Number(match[1]) <= 100) push("footprint_share", "max", Number(match[1]), match.index);
      }
      for (const match of text.matchAll(/(?<![\d.])(0\.\d{1,2})(?!\d)/g)) push("footprint_share", "max", Math.round(Number(match[1]) * 1000) / 10, match.index);
      break;
    case "street":
      meters((role, value, before) => role === "retreat" && value <= 50 && !SMALLER.test(before.slice(-28)), (value, at) => push("street_setback", "min", value, at));
      for (const match of text.matchAll(/(?<!\b(?:rapport|parallele(?:ment)?|egale?|distance|recul|retrait) )\b(?:a|sur|en limite de) l alignement\b/g)) if (/implant|edifi|constru/.test(text)) push("street_setback", "min", 0, match.index);
      break;
    case "boundary": {
      meters((role, value, before) => role === "retreat" && value <= 50 && !SMALLER.test(before.slice(-28)), (value, at) => push("boundary_setback", "min", value, at));
      for (const match of text.matchAll(/\b[hl] ?(?:[=≥>]+ ?)?h? ?\/ ?2\b|moitie de (?:la |sa |leur )?(?:hauteur|difference)|demi[ -]hauteur/g)) push("boundary_height", "min", 0.5, match.index);
      for (const match of text.matchAll(/(?:egale?|inferieure?) a (?:la |sa )(?:hauteur|difference d altitude)|\bl ?[=≥] ?h\b(?! ?\/)/g)) push("boundary_height", "min", 1, match.index);
      for (const match of text.matchAll(/\b(?:en|sur|jouxter|contigues? a|jusqu a?ux?) (?:la |les |l une des |une ou plusieurs |une des |une |l une ou l autre des |au moins une des )?(?:ou les )?limites?(?: separatives?| laterales?)/g))
        if (/implant|edifi|constru/.test(text) && !/\b(?:interdi\w+|pas)\b/.test(text.slice(Math.max(0, match.index - 60), match.index))) push("boundary_setback", "min", 0, match.index);
      break;
    }
    case "gap":
      meters((role, value, before) => role === "retreat" && value <= 60 && !SMALLER.test(before.slice(-28)), (value, at) => push("building_gap", "min", value, at));
      break;
    case "green":
      for (const match of text.matchAll(new RegExp(`(?<![\\d.])${N} ?(?:%|pour ?cents?)`, "g")))
        if (Number(match[1]) >= 5 && Number(match[1]) <= 100 && /espaces?|pleine terre|vegetal|plant|jardin|permeable/.test(text)) push("green_share", "min", Number(match[1]), match.index);
      break;
    case "parking":
      for (const match of text.matchAll(new RegExp(`(?<![\\d.])(\\d+(?:\\.\\d+)?|une?) (?:places?|emplacements?|aires?)(?: [a-z*]+){0,4}? ?(?:par|pour(?: chaque| un| 1)?|/) ?logements?`, "g"))) {
        const value = /^une?$/.test(match[1]) ? 1 : Number(match[1]);
        if (value <= 5) push("parking_per_unit", "min", value, match.index);
      }
      break;
  }
  return values;
}

/** Ce que mesure une case, quand son titre est resté au-dessus du tableau. */
const TABLE_WORDS: Record<Topic, string> = { height: "hauteur", footprint: "emprise", street: "implantation, retrait", boundary: "implantation, retrait", gap: "distance", green: "espaces verts", parking: "" };

// ─────────────────────────── La lecture ───────────────────────────

type Scope = { code: string; isExcluded: boolean }[] | null;
interface Sentence {
  /** Ce qui introduit la phrase : le début d'une liste. */
  lead: string;
  text: string;
  /** Ce qui la précise ensuite : les points de la liste. */
  tail: string;
  page: number;
}
const BULLET = /^\s*(?:[-‐•–—*▪◦●■➢✓·]|[xo]\s(?=\p{L})|[a-z]\)|\d{1,2}°)\s*/iu;
/** Assemble les lignes d'un sujet en phrases. Une liste garde la phrase qui l'introduit. */
function sentences(lines: readonly { text: string; page: number }[]): Sentence[] {
  const parts: { text: string; page: number; isItem: boolean }[] = [];
  for (const { text, page } of lines) {
    const last = parts.at(-1);
    const isItem = BULLET.test(text);
    const clean = text.replace(BULLET, "").trim();
    if (clean === "") continue;
    const starts = /^(?:\d+(?:\.\d+)*[.)]?\s)?(?:La|Le|Les|L['’]|En|Dans|Pour|Toute?|Tous|Au|À|A|Si|Sur|Il|Cette|Ces|Un|Une|Lorsque|Dispositions|Article|Constructions|Toutefois|Hors)\b/.test(clean);
    if (isItem || !last || /[.:;!?]$/.test(last.text) || (starts && last.text.length > 60)) parts.push({ text: clean, page, isItem });
    else last.text += ` ${clean}`;
  }
  const result: Sentence[] = [];
  let intro: string | null = null;
  for (const [i, part] of parts.entries()) {
    const pieces = part.text.split(/(?<=[a-zà-ÿ\d%)]{2}[.;])\s+(?=\p{Lu})/u);
    for (const [j, piece] of pieces.entries()) {
      const opensList = j === pieces.length - 1 && /:$/.test(piece) && parts[i + 1]?.isItem;
      let tail = "";
      if (opensList && !part.isItem) {
        // « … est fixée à 12 m : - dans le secteur UCb » : la liste précise où la règle s'applique.
        for (let k = i + 1; k < parts.length && parts[k].isItem && tail.length < 260; k++) tail += `${tail && " ; "}${parts[k].text}`;
      }
      result.push({ lead: part.isItem && j === 0 && intro ? `${intro} ` : "", text: piece, tail, page: part.page });
      if (opensList && !part.isItem) intro = piece;
      else if (!part.isItem) intro = null;
    }
  }
  return result;
}

const MAX_PER_TOPIC = 14;
const MAX_NOTES = 5;
const clip = (text: string, at: number) => {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 380) return clean;
  const start = Math.max(0, Math.min(at - 190, clean.length - 380));
  return `${start > 0 ? "… " : ""}${clean.slice(start, start + 372).trim()}${start + 372 < clean.length ? " …" : ""}`;
};

/** La partie de la phrase qui entoure un nombre : « 9 m en UA1, 8,40 m en UA2 » en compte deux. */
function clauseAround(text: string, at: number): string {
  let start = 0;
  for (const match of text.matchAll(/[;:]\s|\.\s|,\s(?=\d)|\bet\s(?=\d)/g)) {
    if (match.index + match[0].length > at + 2) return text.slice(start, match.index);
    start = match.index + match[0].length;
  }
  return text.slice(start);
}

/** Ce que dit le règlement pour cette zone. `pages` : le texte de chaque page du document. */
export function readRegulation(pages: readonly TextPage[], zone: string): RegulationReading {
  const found = zonePages(pages, zone);
  const topics = new Map<Topic, TopicReading>(TOPICS.map((topic) => [topic, { topic, candidates: [], page: null, isFree: false, notes: [] }]));
  if (!found) return { chapter: null, pages: null, topics: [...topics.values()] };

  // En-têtes et pieds de page : la même ligne, au numéro près, sur plusieurs pages.
  const bare = (line: string) => line.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  const seen = new Map<string, number>();
  for (const { text } of found.pages) for (const line of new Set(text.split("\n").map(bare))) seen.set(line, (seen.get(line) ?? 0) + 1);
  const isRepeated = (line: string) => line.length > 0 && (seen.get(bare(line)) ?? 0) >= Math.max(3, found.pages.length * 0.4);

  const family = zoneFamily(zone);
  const root = found.chapter;
  const kind = /^\d?(?:U|AU|N|A)/.exec(family[0])?.[0].replace(/^\d/, "") ?? "U";
  /** Les secteurs cités dans un texte, et ceux qu'il écarte : « à l'exception du secteur UCb ». */
  const sectorsIn = (text: string): { code: string; isExcluded: boolean; at: number }[] =>
    [...text.matchAll(new RegExp(`(?<![\\w-])(${CODE})\\+?(?![\\wÀ-ÿ*'’])`, "g"))]
      .map((m) => ({ code: m[1], at: m.index, isExcluded: EXCEPT.test(text.slice(Math.max(0, m.index - 70), m.index)) }))
      .filter(({ code }) => code.replace(/^\d/, "").startsWith(kind) && code.length > 1 && code.length <= 7 && !/^(?:Un|Une|Au|Aux|Ne|Ni|An|Ans|As)$/.test(code) && (kind.startsWith("U") || kind === "AU" || /^[AN][a-z\d]{1,2}$/.test(code)));

  const isMine = (code: string) => family.some((name) => sameZone(name, code));
  const blocks: { topic: Topic; scope: Scope; lines: { text: string; page: number }[] }[] = [];
  /** Une case de tableau : on sait de quelle zone elle parle, sans interpréter la phrase. */
  const readTable = ({ rows }: ZoneTable, page: number, above: Topic | null) => {
    for (const { label, cells } of rows) {
      const about = normalize(label);
      const topic = TOPIC_TITLES.find(([, pattern]) => pattern.test(about))?.[0] ?? above;
      if (!topic) continue;
      const reading = topics.get(topic)!;
      reading.page ??= page;
      for (const { zones, text } of cells) {
        const isElsewhere = !zones.some(isMine);
        const plain = normalize(`${label} : ${text}`);
        const quote = clip(`Tableau, zone ${zones.join(", ")} : ${label ? `${label} : ` : ""}${text}`, 0);
        // Le titre du tableau dit déjà de quoi l'on parle : « Toiture terrasse : 8,5 m » est une hauteur.
        const values = valuesIn(topic, `${TABLE_WORDS[topic]} : ${plain}`);
        if (values.length === 0 && !isElsewhere && NOT_RULED.test(plain)) reading.isFree = true;
        for (const { subject, min, max } of values) {
          if (reading.candidates.some((c) => c.subject === subject && c.min === min && c.max === max && c.quote === quote)) continue;
          reading.candidates.push({ subject, min, max, quote, page, sectors: zones.filter((code) => !sameZone(code, root)), isSpecial: SPECIAL.test(plain.replace(/\b(?:hors|sauf|excepte\w*|a l exception)\b.*/, "")), isElsewhere });
        }
      }
    }
  };
  let topic: Topic | null = null;
  let scope: Scope = null;
  for (const { page, text, tables } of found.pages) {
    for (const line of joinTitles(text.split("\n"))) {
      const table = tableAt(line);
      if (table !== null) {
        if (tables?.[table]) readTable(tables[table], page, topic);
        continue;
      }
      if (line.trim() === "" || isRepeated(line)) continue;
      const title = titleTopic(line);
      if (title) {
        topic = title === "other" ? null : title;
        scope = null;
        if (topic) {
          const reading = topics.get(topic)!;
          reading.page ??= page;
          blocks.push({ topic, scope, lines: [] });
        }
        continue;
      }
      if (!topic) continue;
      // « - En zone Ua : », « Dans le secteur UAa » : ce qui suit ne concerne que ce secteur.
      const isScope = line.length < 120 && !/[,;.]\s*$/.test(line) && /^\W*(?:(?:En|Dans|Pour|Sur)\b.{0,40}\b)?(?:zones?|(?:sous-)?secteurs?)\b/i.test(line) && !/\d ?(?:m|%|mètres?)(?![\wÀ-ÿ])/.test(line);
      if (isScope) {
        const sectors = sectorsIn(line);
        if (sectors.length > 0) {
          scope = sectors;
          blocks.push({ topic, scope, lines: [] });
          continue;
        }
      }
      blocks.at(-1)!.lines.push({ text: line, page });
    }
  }

  /** Ce que des secteurs cités disent de notre terrain : `true` il est visé, `false` il ne l'est pas, `null` rien. */
  const applies = (cited: Scope): boolean | null => {
    if (!cited || cited.length === 0) return null;
    if (cited.some((s) => s.isExcluded && isMine(s.code) && !sameZone(s.code, root))) return false;
    const included = cited.filter((s) => !s.isExcluded);
    return included.length === 0 ? null : included.some((s) => isMine(s.code));
  };
  for (const { topic, scope, lines } of blocks) {
    const reading = topics.get(topic)!;
    for (const { lead, text, tail, page } of sentences(lines)) {
      const whole = `${lead}${text}`;
      const plain = normalize(whole);
      const core = withoutAsides(plain);
      const isSpecial = SPECIAL.test(core);
      const values = valuesIn(topic, plain).filter(({ at }) => lead === "" || at >= normalize(lead).length);
      // Un tableau perd ses colonnes à la lecture : on ne sait plus à quelle zone va chaque nombre.
      const isTable = values.length > 3 && new Set(values.map((v) => v.subject)).size === 1 && !/\b(?:est|sont|doit|doivent|peut|peuvent|ne|sera|seront)\b/.test(plain);
      const inTail = sectorsIn(tail).map((s) => ({ ...s, isExcluded: s.isExcluded || EXCEPT.test(whole.replace(/[\s:]+$/, "")) }));
      const quoteAt = (at: number) => clip(tail ? `${whole} ${tail}` : whole, Math.round((at / Math.max(1, plain.length)) * whole.length));
      if (values.length === 0 || isTable) {
        const isElsewhere = applies(sectorsIn(whole)) === false || applies(scope) === false;
        if (!isTable && (isElsewhere || isSpecial)) continue;
        if (!isTable && NOT_RULED.test(plain) && plain.length < 220) reading.isFree = true;
        else if (/\d ?(?:%|m2?(?![a-z])|metres?|places?)/.test(plain.slice(normalize(lead).length)) && reading.notes.length < MAX_NOTES && plain.length > 30) reading.notes.push({ quote: quoteAt(0), page });
        continue;
      }
      for (const { subject, min, max, at } of values) {
        // Le secteur le plus précis l'emporte : à côté du nombre, puis dans la phrase, puis au-dessus.
        const position = (at / plain.length) * whole.length;
        const clause = clauseAround(whole, position);
        const near = sectorsIn(clause);
        const cited = near.length > 0 ? near : [...sectorsIn(whole), ...inTail];
        const verdict = applies(cited) ?? applies(scope);
        const quote = quoteAt(at);
        if (reading.candidates.some((c) => c.subject === subject && c.min === min && c.max === max && (c.quote === quote || c.page === page))) continue;
        const sectors = [...new Set((cited.length > 0 ? cited : (scope ?? [])).filter((s) => !s.isExcluded && !sameZone(s.code, root)).map((s) => s.code))];
        reading.candidates.push({ subject, min, max, quote, page, sectors, isSpecial, isElsewhere: verdict === false });
      }
    }
  }
  for (const reading of topics.values()) {
    const rank = (c: Candidate) => (c.isElsewhere ? 4 : 0) + (c.isSpecial ? 2 : 0) + (c.sectors.some((code) => sameZone(code, family[0])) ? -1 : 0);
    reading.candidates = reading.candidates.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).slice(0, MAX_PER_TOPIC).map(({ c }) => c);
  }
  return { chapter: found.chapter, pages: { first: found.pages[0].page, last: found.pages.at(-1)!.page }, topics: [...topics.values()] };
}

/** La consigne tirée d'une valeur choisie par l'utilisateur. */
export const candidateRequirement = ({ subject, min, max, quote, page }: Pick<Candidate, "subject" | "min" | "max" | "quote" | "page">, source: Pick<Source, "label" | "date">, id: string): Requirement => ({
  id, subject, typology: null, min, max, text: "", level: "required",
  source: { kind: "document", label: source.label.slice(0, 200), quote: quote.slice(0, 400), page, date: source.date },
});
