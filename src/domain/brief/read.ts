import { normalize } from "../assistant/normalize";
import { LIMITS, TYPOLOGIES, type ByTypology, type Typology } from "../program";
import { requirementProblem, subjectInfo, type Requirement, type Source, type Subject } from "../requirements/schema";

/**
 * Lit des consignes dans un texte : brief collé, règlement, PDF importé, message de la conversation.
 *
 * Lecture GRATUITE, par règles, phrase par phrase. Chaque information garde la phrase dont elle
 * vient, et l'utilisateur valide avant tout enregistrement. Ce qui n'est pas lu est annoncé : le
 * texte n'est jamais présenté comme entièrement compris.
 */
export type Found =
  | { kind: "requirement"; requirement: Requirement }
  /** Le terrain : des faits. */
  | { kind: "site_area"; area: number }
  | { kind: "site_size"; width: number; depth: number }
  | { kind: "street_side"; azimuth: number; name: string }
  | { kind: "parking_mode"; mode: "surface" | "underground" }
  /** Le programme de départ. */
  | { kind: "mix"; mix: Partial<ByTypology<number>> }
  | { kind: "total"; units: number }
  | { kind: "floors"; count: number }
  | { kind: "unit_area"; typology: Typology; area: number }
  | { kind: "price"; value: number }
  | { kind: "budget"; value: number }
  /** « à Lille » : à choisir ensuite dans la liste des communes. */
  | { kind: "place"; name: string }
  /** « Retire la consigne de hauteur » */
  | { kind: "drop"; subjects: Subject[] }
  /** « Propose-moi trois scénarios » */
  | { kind: "study"; count: number };

export interface Reading {
  found: Found;
  quote: string;
  page: number | null;
}
export interface UnreadSentence {
  text: string;
  page: number | null;
  /** Vrai si la phrase ressemble à une consigne : on propose alors de la garder telle quelle. */
  looksImportant: boolean;
  /** Vrai si la phrase a donné des consignes, mais contient encore un chiffre non reconnu. */
  isPartial: boolean;
}
export interface BriefReading {
  readings: Reading[];
  unread: UnreadSentence[];
  /** Vrai si tous les mots de toutes les phrases ont été compris. */
  complete: boolean;
}

// ─────────────────────────── Vocabulaire (texte normalisé) ───────────────────────────

const N = "\\d+(?:\\.\\d+)?";
const M = "(?:metres?|m)(?![a-z0-9])";
const M2 = "m2";
const PERCENT = "(?:%|pour ?cents?)";
/** Ce qui peut séparer un sujet de sa valeur, sans autre nombre ni fin de phrase. */
const gap = (max: number) => `[^0-9.;]{0,${max}}?`;
/** « 12 », « entre 60 et 70 », « de 60 à 70 ». */
const value = (unit: string) => `(?<n>${N})(?: ?${unit})?(?: ?(?:a|et|-) ?(?<m>${N}))? ?${unit}`;

const GREEN = "(?:espaces? (?:verts?|libres?(?: plantes?)?|paysagers?|plantes?|de pleine terre)|(?:de )?pleine terre|surfaces? (?:vegetalisees?|plantees?)|jardins?)";
const PLOT = "(?:terrain|parcelle|foncier|unite fonciere|assiette fonciere|tenement)";
const RETREAT = "\\b(?:retraits?|reculs?|marges? de recul|marges? d isolement|distances?|implantee?s?|implantation|prospects?)(?![a-z])";

const PRE = /(?:(?:au |un |de |a )?(?:maximum|minimum|max|min)(?: de| :)?|au (?:moins|plus)|pas (?:plus|moins) (?:de|d)|jusqu a|moins de|plus de|environ|exactement|precisement|limitee?s? a|[<>≤≥]=?) ?$/;
const POST = /^ ?(?:(?:au |en )?(?:maximum|minimum|maxi?|mini?|maximale?s?|minimale?s?)(?![a-z])|au (?:moins|plus)(?![a-z])|environ|exactement|imperativement)/;
const SOFT = /\b(?:environ|idealement|souhait\w*|si possible|de preference|objectif|vise\w*|autour de|a peu pres)\b/;
const IMPORTANT =
  /\b(?:doi(?:t|vent)|devr(?:a|ont|ait)|oblig\w+|interdit\w*|imperati\w+|maximum|minimum|maximale?s?|minimale?s?|au moins|au plus|respect\w+|exig\w+|prevoir|prevu\w*|accessib\w+|pmr|imposee?s?|souhait\w+|sans|conserv\w+|contrainte\w*)\b/;
/** Une valeur restée dans une phrase lue : elle est signalée, jamais oubliée en silence. */
const LEFT_VALUE = /\d+(?:\.\d+)? ?(?:metres?|m2?|ha|hectares?|%|pour ?cents?|niveaux|etages?|places?|logements?|€|euros?)(?![a-z0-9])/;

function senseOf(text: string): "min" | "max" | null {
  if (/(?:\bne\b|\bpas\b|\bjamais\b|\bsans\b)[^0-9]{0,40}(?:superieur|exced|depass|\bplus\b)/.test(text)) return "max";
  if (/(?:\bne\b|\bpas\b|\bjamais\b)[^0-9]{0,40}(?:inferieur|\bmoins\b)/.test(text)) return "min";
  if (/\bau moins\b|\bminim|\bmini?\b|superieur|[>≥]|\bplus de\b/.test(text)) return "min";
  if (/\bmaxim|\bmaxi?\b|\bau plus\b|inferieur|\bjusqu a\b|\blimitee?s? a\b|\bplafonn|[<≤]|\bmoins de\b/.test(text)) return "max";
  return null;
}

/** « Retire la consigne de… » */
const DROPPED: [string, Subject[]][] = [
  ["hauteur(?: maximale)?", ["height"]],
  ["niveaux|nombre de niveaux", ["floors"]],
  ["emprise(?: au sol)?", ["footprint_share", "footprint_area"]],
  ["espaces verts|pleine terre", ["green_share"]],
  ["retraits?(?: (?:sur|par rapport a|depuis|de|a) (?:la )?rue)|rue", ["street_setback"]],
  ["retraits?(?: (?:sur|par rapport aux|des|aux) (?:limites|voisins))|limites|voisins", ["boundary_setback", "boundary_height"]],
  ["retraits?", ["street_setback", "boundary_setback", "boundary_height"]],
  ["distances? entre (?:les )?batiments", ["building_gap"]],
  ["stationnements?|places(?: de (?:stationnement|parking))?|parkings?", ["parking_per_unit", "parking_spaces"]],
  ["nombre de logements|logements", ["units"]],
  ["surface habitable", ["habitable_area"]],
];

/** Mots sans effet sur le sens. Dans la conversation, tout autre mot non lu fait renoncer. */
const FILLER = new Set(
  ("le la les l un une des du de d et ou avec pour sur dans je j ai nous on a au aux en y il elle ce cette ces mon ma notre nos votre me moi que qui " +
    "dispose disposons avons veux voulons voudrais souhaite faut doit doivent devra etre est sont sera fait fais faire prevoir prevois prevoyez comporte comprend compte " +
    "terrain parcelle foncier residence projet programme operation batiment batiments immeuble construire construction constructions realiser realise batir logements logement sociaux social sociale " +
    "bailleur habitat collectif neuf neuve situe situee surface superficie ajoute ajoutez note retiens respecte respecter respectez impose fixe consigne consignes contrainte regle regles plu " +
    "merci stp svp s il te vous plait bonjour total par rapport chaque environ exactement comme suit suivant suivante voici autorise autorisee autorises possible").split(" "),
);

/** Un nom de lieu : une majuscule, puis d'éventuels mots de liaison (« Villeneuve-d'Ascq », « Le Havre »). */
const PLACE = /(?:^|\s)(?:à|(?:commune|ville) de)\s+((?:L[ae]s?\s|L['’])?\p{Lu}\p{Ll}[\p{L}'’]*(?:[ -](?:sur|sous|en|lès|les|la|le|de|du|des|et|aux?|d['’]\p{L}+|\p{Lu}[\p{L}'’]*))*)/u;
const NOT_PLACES = new Set(["Les", "La", "Le"]);

// ─────────────────────────── Lecture d'une phrase ───────────────────────────

const COMPASS: Record<string, number> = { nord: 0, "nord est": 45, est: 90, "sud est": 135, sud: 180, "sud ouest": 225, ouest: 270, "nord ouest": 315 };
const isWhole = (subject: Subject) => subjectInfo(subject).whole === true;
const toNumber = (text: string) => (/^une?$/.test(text) ? 1 : Number(text));

interface Context {
  source: Source;
  createId: () => string;
}

function readSentence(quote: string, { source, createId }: Context): { found: Found[]; rest: string; missed: boolean } {
  const sentence = ` ${normalize(quote).replace(/\b(max|min|env)\. ?/g, "$1 ")} `;
  let text = sentence;
  /** Vrai si une valeur est reconnue comme n'étant PAS l'une de nos consignes : mieux vaut le dire que se tromper de règle. */
  let missed = false;
  const found: Found[] = [];
  const place = PLACE.exec(quote)?.[1].replace(/(?:[ -]\p{Ll}[\p{Ll}'’]*)+$/u, "");
  if (place && !NOT_PLACES.has(place)) {
    found.push({ kind: "place", name: place });
    text = text.replace(new RegExp(` (?:a|(?:sur )?(?:la )?(?:commune|ville) d(?:e|u)?) ${normalize(place).replace(/[^a-z0-9]+/g, "[^a-z0-9]+")}(?![a-z])`), " ¤ ");
  }
  const soft = SOFT.test(text);

  /** Cherche toutes les occurrences d'une formule, et retire du texte ce qui a été compris. */
  const each = (source: string, convert: (groups: Record<string, string | undefined>, whole: string) => Found[] | null) => {
    const pattern = new RegExp(source, "g");
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      let [start, end] = [match.index, match.index + match[0].length];
      const pre = PRE.exec(text.slice(0, start));
      const post = POST.exec(text.slice(end));
      if (pre) start = pre.index;
      if (post) end += post[0].length;
      const result = convert(match.groups ?? {}, text.slice(start, end));
      if (!result) continue;
      found.push(...result);
      text = `${text.slice(0, start)} ¤ ${text.slice(end)}`;
      pattern.lastIndex = start + 3;
    }
  };

  const requirement = (subject: Subject, min: number | null, max: number | null, options: { typology?: Typology; level?: Requirement["level"] } = {}): Found[] | null => {
    const draft: Requirement = {
      id: createId(), subject, typology: options.typology ?? null, min, max, text: "",
      level: options.level ?? (soft ? "wish" : "required"),
      source: { ...source, quote: quote.trim().slice(0, 400) },
    };
    return requirementProblem(draft) ? null : [{ kind: "requirement", requirement: draft }];
  };
  /** Les bornes d'une valeur : un intervalle, un maximum, un minimum, ou le sens habituel du sujet. */
  const bounded = (subject: Subject, g: Record<string, string | undefined>, whole: string, usual: "min" | "max" | "exact", typology?: Typology): Found[] | null => {
    const round = (v: number) => (isWhole(subject) ? Math.round(v) : v);
    const n = round(toNumber(g.n!));
    if (g.m !== undefined) {
      const m = round(Number(g.m));
      return n < m ? requirement(subject, n, m, { typology }) : null;
    }
    const said = senseOf(whole);
    const sense = said ?? usual;
    if (sense === "exact") return requirement(subject, n, n, { typology, level: "wish" });
    return requirement(subject, sense === "min" ? n : null, sense === "max" ? n : null, { typology });
  };

  const setAside = (source: string, unless: (g: Record<string, string | undefined>) => boolean = () => false) =>
    each(source, (g) => {
      if (unless(g)) return null;
      missed = true;
      return [];
    });

  each(`(?:retire|supprime|enleve|efface|oublie|annule)[rz]? (?:toutes )?(?:la |les |ma |mes )?consignes? (?:de |d |du |des |sur )?(?:la |le |l |les )?(?<what>${DROPPED.map(([words]) => words).join("|")})`, ({ what }) => [
    { kind: "drop", subjects: DROPPED.find(([words]) => new RegExp(`^(?:${words})$`).test(what!))![1] },
  ]);

  // ───────────── Terrain ─────────────
  const size = ({ a, b }: Record<string, string | undefined>): Found[] | null => {
    const [width, depth] = [Number(a), Number(b)];
    return width >= 5 && depth >= 5 && width <= 1000 && depth <= 1000 ? [{ kind: "site_size", width, depth }] : null;
  };
  each(`${PLOT}${gap(40)}(?<a>${N}) ?(?:${M})? ?(?:x|par|sur) ?(?<b>${N}) ?${M}`, size);
  if (new RegExp(PLOT).test(sentence)) each(`(?:largeur|facade)${gap(30)}(?<a>${N}) ?${M}[^0-9.;]{0,30}?profondeur${gap(30)}(?<b>${N}) ?${M}`, size);
  const area = ({ a, u }: Record<string, string | undefined>): Found[] | null => {
    const value = Number(a) * (u === M2 ? 1 : 10_000);
    return value >= 50 && value <= 200_000 ? [{ kind: "site_area", area: value }] : null;
  };
  each(`${PLOT}(?:[ :=,]+(?:d|une?|de|du|la|est|fait|mesure|a|superficie|surface|contenance|total\\w*|environ|constructible|cadastre\\w*|disponible|nu|actuel))*[ :=,]+(?<a>${N}) ?(?<u>m2|ha(?![a-z])|hectares?)`, area);
  each(`(?<a>${N}) ?(?<u>m2|ha(?![a-z])|hectares?) (?:de |d )?${PLOT}`, area);
  each(`(?:rue|voie|facade principale|acces)${gap(25)}(?:au|cote|plein|vers le|a l|orientee?s?(?: au| vers le| a l)?) (?<side>(?:nord|sud)[ -](?:est|ouest)|nord|sud|est|ouest)(?![a-z])`, ({ side }) => {
    const name = side!.replace("-", " ");
    return [{ kind: "street_side", azimuth: COMPASS[name], name }];
  });

  // ───────────── Urbanisme ─────────────
  each(`(?:coefficient d emprise(?: au sol)?|\\bces\\b)${gap(30)}(?<n>0\\.\\d+)`, ({ n }) => requirement("footprint_share", null, Math.round(Number(n) * 1000) / 10));
  each(`emprise(?: au sol)?(?! fonciere)${gap(90)}${value(PERCENT)}(?: (?:de|du) (?:la )?(?:superficie|surface)?(?: totale)?(?: (?:du|de la|de l) ?${PLOT})?)?`, (g, whole) => bounded("footprint_share", g, whole, "max"));
  each(`emprise(?: au sol)?(?! fonciere)${gap(90)}${value(M2)}`, (g, whole) => bounded("footprint_area", g, whole, "max"));
  each(`${value(PERCENT)} (?:d |de l )emprise(?: au sol)?`, (g, whole) => bounded("footprint_share", g, whole, "max"));
  each(`${value(M2)} d emprise(?: au sol)?`, (g, whole) => bounded("footprint_area", g, whole, "max"));
  // « 30 % d'espaces verts, dont 20 % de pleine terre » : la part de pleine terre n'est pas mesurée à part.
  setAside(`(?<=${PERCENT}.*)dont (?:au moins |au minimum )?${value(PERCENT)}[^0-9.;,]{0,30}?${GREEN}`);
  each(`${GREEN}${gap(60)}${value(PERCENT)}(?: (?:de|du) (?:la )?(?:superficie|surface)?(?: totale)?(?: (?:du|de la|de l) ?${PLOT})?)?`, (g, whole) => bounded("green_share", g, whole, "min"));
  each(`${value(PERCENT)}[^0-9.;,]{0,70}?${GREEN}`, (g, whole) => bounded("green_share", g, whole, "min"));

  // « La moitié de la hauteur, avec un minimum de 3 mètres »
  each(`(?:${RETREAT}${gap(70)})?(?:h ?/ ?2|(?:la )?moitie de (?:la |sa |leur )?hauteur(?: du batiment| de la construction)?|(?:la )?demi[ -]hauteur)(?:[^0-9;]{0,60}?(?<n>${N}) ?${M})?(?: (?:des|aux|par rapport aux) limites(?: separatives)?)?`, ({ n }) => [
    ...(requirement("boundary_height", 0.5, null) ?? []),
    ...((n && requirement("boundary_setback", Number(n), null)) || []),
  ]);
  each(`hauteur${gap(90)}r\\+(?<n>\\d+)`, ({ n }) => requirement("floors", null, Number(n) + 1));
  each(`hauteur${gap(90)}${value(M)}(?: (?:au|a l|a la|sous) (?:faitage|egout|acrotere|sabliere|total\\w*))?`, (g, whole) => bounded("height", g, whole, "max"));
  each(`${value(M)} de (?:haut|hauteur)(?: totale)?`, (g, whole) => bounded("height", g, whole, "max"));

  const FROM = "(?:par rapport )?(?:a|aux|au|des|de|de la|du|a la|a l|avec|en|depuis|cote|sur|/|vis a vis d(?:e|es))";
  const EDGE = "(?:la |les |l |le )?(?:rue|voies?(?! (?:ferree|d eau|navigable))|voirie|alignement|domaine public|limites?(?: separatives?| laterales?| de propriete| de fond| du terrain| de (?:la )?parcelle)*|voisins?|fond de (?:parcelle|terrain)|batiments?|constructions?|immeubles?)";
  // « 48 m de façade sur la rue » est une longueur, « 10 m par rapport à la voie ferrée » un recul particulier.
  setAside(`(?:facades?|lineaires?|largeurs?|longueurs?|fronts?)${gap(30)}${value(M)}(?: ${FROM} ${EDGE})?`);
  setAside(`${value(M)} (?:de |d )?(?:facades?|lineaires?|largeur|longueur)(?: ${FROM} ${EDGE})?`);
  setAside(`${RETREAT}${gap(80)}${value(M)}[^0-9.;,]{0,20}? (?:par rapport (?:aux?|a)|depuis|vis a vis d(?:es?|u)) (?!${EDGE})`);
  const setback = (g: Record<string, string | undefined>, whole: string): Found[] | null => {
    const STREET = /\b(?:rue|voies?|voirie|alignement|domaine public|chaussee|trottoir)\b/;
    const BOUNDARY = /\b(?:limites?|voisins?|separatives?|lateral(?:es?)?|lateraux|fond|mitoyen\w*)\b/;
    // Sans précision à côté du chiffre, le reste de la phrase dit souvent de quoi l'on parle.
    const near = STREET.test(whole) || BOUNDARY.test(whole) ? whole : sentence;
    const [isStreet, isBoundary] = [STREET.test(near), BOUNDARY.test(near)];
    if (!isStreet && !isBoundary && /\bentre\b|\bbatiments?\b|\bimmeubles?\b|\bconstructions?\b/.test(whole)) return bounded("building_gap", g, whole, "min");
    // « Un retrait de 4 m », sans dire de quoi : il vaut pour la rue et pour les limites.
    const subjects: Subject[] = isStreet === isBoundary ? ["street_setback", "boundary_setback"] : isStreet ? ["street_setback"] : ["boundary_setback"];
    const result = subjects.flatMap((s) => bounded(s, g, whole, "min") ?? []);
    return result.length > 0 ? result : null;
  };
  each(`(?:entre (?:les |deux |2 |chaque )*(?:batiments?|immeubles?|constructions?)${gap(40)}${value(M)}|${value(M).replaceAll("?<n>", "?<n2>").replaceAll("?<m>", "?<m2>")}(?: de distance| d ecart)?(?: (?:minimum|au moins|maximum))? entre (?:les |deux |2 |chaque )*(?:batiments?|immeubles?|constructions?))`, (g, whole) =>
    bounded("building_gap", { n: g.n ?? g.n2, m: g.m ?? g.m2 }, whole, "min"),
  );
  each(`${RETREAT}${gap(80)}${value(M)}(?:(?: (?:minimum|au moins|au minimum|mini?))? ${FROM} ${EDGE}(?: et ${FROM} ${EDGE})?)?`, setback);
  each(`${value(M)}(?: (?:minimum|au moins|au minimum))?(?: de (?:retrait|recul|distance))(?:(?: (?:minimum|au moins|au minimum))? ${FROM} ${EDGE}(?: et ${FROM} ${EDGE})?)?`, setback);
  // « … et de 4 m par rapport aux limites » : le mot « retrait » n'est pas répété.
  // « 12 m sur rue et 9 m en fond de parcelle », dans une phrase sur la hauteur : ce ne sont pas des retraits.
  if (!/\bhauteurs?\b/.test(sentence) || new RegExp(RETREAT).test(sentence)) each(`${value(M)}(?: (?:minimum|au moins))? ${FROM} ${EDGE}`, setback);

  // ───────────── Stationnement ─────────────
  const COUNT = `(?<n>${N}|une?)`;
  const SPACE = "(?:places?|emplacements?|aires?)(?: de (?:stationnement|parking))?";
  // « 1 place visiteur pour 10 logements » : ni un nombre de places, ni un nombre de logements.
  setAside(`${COUNT} ${SPACE}[^0-9.;,]{0,30}? (?:pour|par)(?: tranche de)? (?:[2-9]|\\d\\d+) logements`, ({ n }) => toNumber(n!) > 3);
  each(`(?:(?:stationnements?|parkings?)${gap(40)})?${COUNT} ${SPACE} ?(?:par|/|pour(?: chaque| un| 1)?) ?logements(?: social| sociaux)?`, (g, whole) => bounded("parking_per_unit", g, whole, "min"));
  each(`(?:(?:stationnements?|parkings?)${gap(40)})?(?<n>\\d+) (?:places|emplacements|aires)(?: de (?:stationnement|parking))?`, (g, whole) => bounded("parking_spaces", g, whole, "min"));
  each("(?:(?:places?|stationnements?|parkings?|garages?) )?(?:(?:en|au) )?(?:sous[ -]sol|souterrains?|enterres?)", () => [{ kind: "parking_mode", mode: "underground" }]);
  each("(?:places?|stationnements?|parkings?) (?:en surface|aeriens?|exterieurs?|en plein air)", () => [{ kind: "parking_mode", mode: "surface" }]);

  // ───────────── Programme ─────────────
  const T = "t(?<t>[1-5])(?![0-9])";
  const typeOf = (g: Record<string, string | undefined>) => `T${g.t}` as Typology;
  each(`${value(PERCENT)} (?:de |des |en |d )?(?:logements (?:en |de type )?)?${T}`, (g, whole) => bounded("typology_share", g, whole, "exact", typeOf(g)));
  each(`${T}[^0-9.;,]{0,20}?${value(PERCENT)}`, (g, whole) => bounded("typology_share", g, whole, "exact", typeOf(g)));
  const unitArea = (g: Record<string, string | undefined>, whole: string): Found[] | null => {
    const result = bounded("typology_area", g, whole, "exact", typeOf(g));
    if (!result || g.m !== undefined || senseOf(whole) !== null) return result;
    return [{ kind: "unit_area", typology: typeOf(g), area: Number(g.n) }];
  };
  each(`(?:surfaces? (?:habitables? )?(?:des |d un |du |de )?)?${T}[^0-9.;,]{0,32}?${value(M2)}`, unitArea);
  each(`${value(M2)} (?:pour |par )(?:les |un |chaque |le )?${T}`, unitArea);
  const mix: Partial<ByTypology<number>> = {};
  each(`(?<n>\\d+) ?${T}`, (g, whole) => {
    if (senseOf(whole)) return bounded("typology_units", g, whole, "exact", typeOf(g));
    mix[typeOf(g)] = (mix[typeOf(g)] ?? 0) + Number(g.n);
    return [];
  });
  if (Object.keys(mix).length > 0) found.push({ kind: "mix", mix });

  each(`surface habitable(?: totale)?${gap(40)}${value(M2)}`, (g, whole) => bounded("habitable_area", g, whole, "exact"));
  each(`${value(M2)} (?:de )?(?:surface habitable|shab|habitables?)`, (g, whole) => bounded("habitable_area", g, whole, "exact"));
  each(`(?<n>\\d+)(?: ?(?:a|et|-) ?(?<m>\\d+))? logements`, (g, whole) => {
    const units = Number(g.n);
    if (units < 1 || units > LIMITS.maxUnits) return null;
    if (g.m !== undefined || senseOf(whole)) return bounded("units", g, whole, "exact");
    return [{ kind: "total", units }, ...(requirement("units", units, units, { level: /exactement|imperativement/.test(whole) ? "required" : "wish" }) ?? [])];
  });

  const floors = (count: number, whole: string): Found[] | null => {
    if (count < 1 || count > LIMITS.maxFloors) return null;
    const sense = senseOf(whole);
    if (sense) return requirement("floors", sense === "min" ? count : null, sense === "max" ? count : null);
    return [{ kind: "floors", count }];
  };
  each(`(?:(?:limitee?s?|plafonnee?s?|autorisee?s?|autorise) (?:a|au|en|jusqu a) )?r\\+(?<n>\\d+)`, ({ n }, whole) => floors(Number(n) + 1, whole));
  each(`(?:(?:limitee?s?|plafonnee?s?) a )?(?<n>\\d+) niveaux(?! de sous)`, ({ n }, whole) => floors(Number(n), whole));

  const money = (g: Record<string, string | undefined>) => Number(g.n) * (/^m/.test(g.u ?? "") ? 1_000_000 : /^k/.test(g.u ?? "") ? 1000 : 1);
  each(`budget${gap(40)}(?<n>${N}) ?(?<u>millions?|m(?= ?€)|k(?= ?€)|(?=€|euros?))(?: ?(?:d )?(?:€|euros?))?`, (g) => {
    const value = money(g);
    return value >= 1000 && value <= LIMITS.maxBudget ? [{ kind: "budget", value }] : null;
  });
  each(`prix${gap(40)}(?<n>${N}) ?(?:€|euros?) ?(?:/|par|le|du) ?m2(?: habitable)?`, ({ n }) => (Number(n) <= LIMITS.maxPricePerSqm ? [{ kind: "price", value: Number(n) }] : null));

  // « Qu'est-ce que je peux construire sur cette parcelle ? », « Étudie la faisabilité du terrain »
  each(
    `(?:(?:qu |que |qu est[ -]ce (?:que |qu )|combien de logements (?:est[ -]ce (?:que |qu ))?)(?:(?:je |on |nous )?(?:peux|peut|puis|pouvons|pourrais|pourrait|pourrions)(?:[ -](?:t[ -])?(?:je|on|nous))?) (?:construire|batir|realiser|implanter|loger)|(?:etudie[rz]?|lance[rz]?|fais|faire) (?:la |l |une )?(?:etude de )?(?:faisabilite|(?:le |ce )?terrain)(?: du terrain| de la parcelle)?)`,
    () => [{ kind: "study", count: 3 }],
  );
  each(
    "(?:(?:propose[rz]?|cherche[rz]?|etudie[rz]?|montre[rz]?|donne[rz]?|fais|faire|compare[rz]?)(?:[ -](?:moi|nous))? )?(?<n>\\d+|une?|des|les|plusieurs) (?:scenarios?|variantes?|implantations?|solutions?|hypotheses?|partis?)(?: (?:de construction|d implantation|de faisabilite|differente?s?|possibles?|d amenagement))*",
    ({ n }) => [{ kind: "study", count: /^(?:des|les|plusieurs)$/.test(n!) ? 3 : Math.max(1, Math.min(4, toNumber(n!))) }],
  );

  return { found, rest: text, missed: missed || LEFT_VALUE.test(text) };
}

// ─────────────────────────── Texte entier ───────────────────────────

/** Coupe un texte en phrases. « max. 12 m » et « 1.5 » ne sont pas des fins de phrase. */
export function sentencesOf(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/\n\s*(?=[-•–—*▪◦])|\n{2,}|;|(?<![\s(](?:[Mm]ax|[Mm]in|[Ee]nv|[Aa]rt|cf|hab|surf|haut)|\b[A-Z])[.!?](?=\s|$)/)
    .flatMap((part) => (part.length > 400 ? part.split("\n") : [part]))
    .map((part) => part.replace(/\s+/g, " ").replace(/^[-•–—*▪◦\s]+/, "").trim())
    .filter((part) => /[a-z0-9]/i.test(part));
}

export interface ReadOptions {
  source?: Partial<Source> & Pick<Source, "kind">;
  createId?: () => string;
}

/** Au-delà, un document contient sans doute les règles de plusieurs zones : la liste serait inutilisable. */
export const MAX_READINGS = 80;

/** `pages` : le texte de chaque page d'un document, ou un seul texte sans numéro de page. */
export function readBrief(text: string | { page: number; text: string }[], { source, createId = () => crypto.randomUUID() }: ReadOptions = {}): BriefReading {
  const pages = typeof text === "string" ? [{ page: null, text }] : text;
  const readings: Reading[] = [];
  const unread: UnreadSentence[] = [];
  let complete = true;
  const seen = new Set<string>();
  for (const { page, text } of pages) {
    const origin: Source = { kind: "brief", label: "", quote: "", date: null, ...source, page };
    for (const quote of sentencesOf(text)) {
      const { found, rest, missed } = readSentence(quote, { source: origin, createId });
      const left = rest.replace(new RegExp(SOFT.source, "g"), " ").replace(/¤/g, " ").split(/[^a-z0-9%€+]+/).filter((word) => word !== "" && !FILLER.has(word));
      if (left.length > 0 || missed) complete = false;
      if (found.length === 0) {
        if (left.length > 0 || missed) unread.push({ text: quote.slice(0, 400), page, looksImportant: missed || IMPORTANT.test(rest), isPartial: false });
        continue;
      }
      if (missed) unread.push({ text: quote.slice(0, 400), page, looksImportant: true, isPartial: true });
      for (const item of found) {
        // La même règle répétée d'une page à l'autre n'est proposée qu'une fois.
        const key = JSON.stringify(item.kind === "requirement" ? [item.requirement.subject, item.requirement.typology, item.requirement.min, item.requirement.max] : item);
        if (seen.has(key) || readings.length >= MAX_READINGS) continue;
        seen.add(key);
        readings.push({ found: item, quote, page });
      }
    }
  }
  return { readings, unread, complete: complete && readings.length > 0 };
}

/** Une consigne que l'application ne sait pas mesurer, gardée telle quelle. */
export const noteFrom = ({ text, page }: Pick<UnreadSentence, "text" | "page">, source: Partial<Source> & Pick<Source, "kind">, id: string = crypto.randomUUID()): Requirement => ({
  id, subject: "note", typology: null, min: null, max: null, text, level: "wish",
  source: { label: "", date: null, ...source, quote: text, page },
});

export const mixTotal = (mix: Partial<ByTypology<number>>) => TYPOLOGIES.reduce((n, t) => n + (mix[t] ?? 0), 0);
