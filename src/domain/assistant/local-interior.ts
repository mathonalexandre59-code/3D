import {
  addDoor,
  addItem,
  clearItems,
  divideRoom,
  FLOOR_LABELS,
  FURNITURE,
  FURNITURE_TYPES,
  itemsIn,
  joinRooms,
  lengthOf,
  moveWall,
  PAINT_LABELS,
  placeDoors,
  refurnish,
  resettle,
  removeDoor,
  ROOM_KINDS,
  ROOMS,
  roomsBeside,
  roomsOf,
  sectionsBetween,
  setRoom,
  turnItem,
  wallLock,
  wallRange,
  type FloorFinish,
  type FurnitureType,
  type Interior,
  type Paint,
  type Room,
  type RoomKind,
  type Shell,
} from "../interior";
import { analyse, type DesignSettings, type Dwelling, type Goal, type Variant } from "../design";
import { formatArea, formatNumber, plural } from "../program";
import { describeAnalysis, interpretDesign } from "./local-design";
import { interpretReference, ROOM_SLOT, roomMentioned, subjectIn, wallNature } from "./local-references";
import { wantsBack } from "./local-small-talk";
import { normalize } from "./normalize";

/*
 * L'intérieur des logements, en langage courant et SANS IA. Comme pour le programme, une phrase
 * doit être comprise en entier. Le résultat est un brouillon de plan : rien n'est enregistré.
 */

/** Le logement ouvert, tel qu'il est à l'écran. */
export interface OpenUnit {
  /** Le logement tel qu'il est enregistré : les conséquences d'une modification se mesurent par rapport à lui. */
  saved: Dwelling;
  /** Les règles de conception du projet. */
  design: DesignSettings;
  shell: Shell;
  plan: Interior;
  rooms: readonly Room[];
  /** La pièce choisie : « cette pièce ». */
  roomId: string | null;
  /** Ce qui est choisi sur le plan ou, à défaut, ce que la dernière demande a touché : « peins-la ». */
  subject?: Subject | null;
  /** La dernière demande, prête à être refaite : « encore », « pareil pour la chambre 2 ». */
  again?: string | null;
  /** Le plan d'avant la dernière demande : « plutôt vers l'entrée » repart de lui. */
  before?: Interior | null;
}
/** Une chose du plan dont on peut parler. `along` : la portion de cloison, entre deux jonctions. */
export type Subject = { type: "room" | "item" | "door" | "fixture"; id: string } | { type: "wall"; id: string; along: number };

export type InteriorReply =
  /** Ouvre un logement ; `walk` : directement en visite. */
  | { kind: "open"; unitId: string; walk: boolean }
  | { kind: "close" }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "save" }
  /** Va voir une pièce. */
  | { kind: "visit"; roomId: string; text: string }
  /**
   * `about` : ce qui a été touché. `again` : la même demande, pour la refaire. `suggestions` : pour aller
   * plus loin. `base` : le plan dont on est parti, quand la demande corrige la précédente.
   */
  | { kind: "edit"; plan: Interior; text: string; about?: Subject | null; again?: string | null; suggestions?: string[]; base?: Interior }
  /** Plusieurs plans possibles : l'utilisateur en choisit un sur le plan. */
  | { kind: "variants"; goal: Goal; variants: Variant[]; text: string }
  /** `needsUnit` : la demande porte sur l'intérieur, alors qu'aucun logement n'est ouvert. */
  | { kind: "message"; text: string; suggestions: string[]; needsUnit?: boolean };

export const say = (text: string, suggestions: string[] = []): InteriorReply => ({ kind: "message", text, suggestions });
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** « chambres » et « chambre », « lits simples » et « lit simple » : même écriture. */
const singular = (text: string) =>
  text
    .split(" ")
    .map((word) => (word.length > 3 && word !== "tapis" ? word.replace(/[sx]$/, "") : word))
    .join(" ");
const bare = (text: string) =>
  singular(
    text
      .trim()
      .replace(/^(?:tou(?:te)?s |tout |toute )?(?:l |la |le |les |un |une |du |de la |de l |des |de |ce |cet |cette |mon |ma )/, "")
      .replace(/[-·]/g, " ")
      .replace(/\s+/g, " "),
  );

// ─────────────────────────── Vocabulaire ───────────────────────────

const PAINT_WORDS: [RegExp, Paint][] = [
  [/^(?:bleu (?:nuit|marine|fonce)|marine)$/, "navy"],
  [/^bleu(?: (?:clair|ciel|pale))?$/, "sky"],
  [/^(?:vert(?: (?:sauge|clair|pale))?|sauge)$/, "sage"],
  [/^(?:terre cuite|terracotta|orange|brique)$/, "clay"],
  [/^(?:lin|beige|ecru|creme|sable)$/, "linen"],
  [/^blanc(?:he)?$/, "white"],
];
const FLOOR_WORDS: [RegExp, FloorFinish][] = [
  [/^(?:parquet (?:fonce|noyer|sombre)|noyer)$/, "walnut"],
  [/^parquet(?: (?:chene|clair))?$/, "oak"],
  [/^carrelage(?: clair)?$/, "tile"],
  [/^(?:pierre(?: grise)?|dalle|beton)$/, "stone"],
  [/^moquette$/, "carpet"],
];
const wordOf = <T,>(words: [RegExp, T][], text: string) => words.find(([pattern]) => pattern.test(text))?.[1];

export const isPaint = (text: string) => wordOf(PAINT_WORDS, text) !== undefined;
export const isFloor = (text: string) => wordOf(FLOOR_WORDS, text) !== undefined;

/** Le meuble dont on parle : « lits doubles » → lit double. */
export function furnitureOf(text: string): FurnitureType | null {
  const name = bare(text);
  return FURNITURE_TYPES.find((t) => FURNITURE[t].words.some((w) => singular(w) === name) || singular(normalize(FURNITURE[t].label)) === name) ?? null;
}
/** Tous les meubles que ce mot désigne : « lit » vaut pour tous les lits. */
function furnitureFamily(text: string): FurnitureType[] {
  const name = bare(text);
  const exact = furnitureOf(text);
  const family = FURNITURE_TYPES.filter((t) => FURNITURE[t].words.some((w) => singular(w).split(" ")[0] === name));
  return family.length > 0 ? family : exact ? [exact] : [];
}

const kindOf = (text: string): RoomKind | null => {
  const name = bare(text);
  return ROOM_KINDS.find((k) => k !== "other" && ROOMS[k].words.some((w) => singular(w) === name)) ?? null;
};

/** Les pièces que ce texte peut désigner. Plusieurs : il faudra préciser. */
export function roomsNamed(text: string, open: OpenUnit): Room[] {
  const { rooms } = open;
  const name = bare(text);
  if (/^(?:piece|ici)$/.test(name) || /^(?:ce|cet|cette) /.test(text.trim())) {
    const about = subjectIn(open);
    const chosen = about?.type === "room" ? about.room : about?.type === "item" ? about.room : undefined;
    // « Cette chambre » : celle que l'on a choisie, si c'en est une.
    if (chosen && (/^(?:piece|ici)$/.test(name) || chosen.labels.some((l) => ROOMS[l.kind].words.some((w) => singular(w) === name)))) return [chosen];
    if (/^(?:piece|ici)$/.test(name)) return [];
  }
  if (/^chambre (?:parentale|principale)$/.test(name)) {
    const bedrooms = rooms.filter((r) => r.kind === "bedroom");
    return bedrooms.length ? [bedrooms.reduce((a, b) => (b.area > a.area ? b : a))] : [];
  }
  const exact = rooms.filter((r) => bare(normalize(r.name)) === name || r.labels.some((l) => l.name && bare(normalize(l.name)) === name));
  if (exact.length > 0) return exact;
  const holds = (part: string) => (r: Room) => r.labels.some((l) => ROOMS[l.kind].words.some((w) => singular(w) === part));
  // « La chambre 1 », dans un logement qui n'en a qu'une.
  const only = name.endsWith(" 1") ? rooms.filter(holds(name.slice(0, -2))) : [];
  if (only.length === 1) return only;
  const found = rooms.filter(holds(name));
  // « Le séjour-cuisine » reste reconnu quand la pièce s'est agrandie d'une chambre.
  const parts = text.split("-").map(bare);
  return found.length > 0 || parts.length === 1 ? found : rooms.filter((r) => parts.every((part) => holds(part)(r)));
}

/** « la chambre 1 », « le séjour », « l'entrée » */
const FEMININE: RoomKind[] = ["kitchen", "entrance", "bedroom", "bathroom", "laundry", "other"];
export function roomWithArticle(room: Pick<Room, "name" | "kind">): string {
  // « Séjour · Cuisine » se dit « le séjour-cuisine ».
  const name = room.name.startsWith("WC") ? room.name : room.name.replace(/ · /g, "-").replace(/(^|-)\p{Lu}/gu, (c) => c.toLowerCase());
  if (room.kind === "toilet" && room.name.startsWith("WC")) return "les WC";
  if (/^[aeiouyéèêîôû]/i.test(name)) return `l'${name}`;
  return `${FEMININE.includes(room.kind) ? "la" : "le"} ${name}`;
}

// ─────────────────────────── Phrases ───────────────────────────

const START = /^(?:(?:est ce que )?(?:tu peux|vous pouvez|(?:peux|pourrais)[ -]tu|(?:pouvez|pourriez)[ -]vous|je (?:veux|voudrais|souhaite)|j aimerais|il (?:faut|faudrait)) )?/;
const END = /(?: (?:s il te plait|s il vous plait|svp|stp|merci))?[\s.!?]*$/;
/** Des souhaits de tous les jours, ramenés aux phrases que les règles comprennent. */
const SAID_OTHERWISE: [RegExp, string][] = [
  // « La chambre 1 est trop petite », « une plus grande chambre », « rends le séjour plus grand »
  [/^((?:la|le|l|les|ma|mon) (?!piece\b).+?) (?:est|sont|parait|me parait|semble|me semble) (?:vraiment |bien |un peu |beaucoup )?trop (?:petit|etroit)e?s?$/, "agrandis $1"],
  [/^((?:la|le|l|les|ma|mon) (?!piece\b).+?) (?:est|sont|parait|me parait|semble|me semble) (?:vraiment |bien |un peu |beaucoup )?trop (?:grand|large)e?s?$/, "reduis $1"],
  [/^(?:avoir )?(?:une?|la|le|l|de|des) (?:bien |beaucoup )?plus (?:grande?|large)s? (.+)$/, "agrandis la $1"],
  [/^(?:(?:avoir|fai(?:s|re|tes)|ren(?:ds|dre|dez)) )?((?:une?|la|le|l) .+?) (?:un peu |bien |beaucoup )?plus (?:grande?|large|spacieuse|spacieux)$/, "agrandis $1"],
  [/^(?:(?:avoir|fai(?:s|re|tes)|ren(?:ds|dre|dez)) )?((?:une?|la|le|l) .+?) (?:un peu |bien |beaucoup )?plus (?:petite?|etroite?)$/, "reduis $1"],
  [/^(.+?) (?:au detriment du|en prenant (?:un peu )?sur le) (.+)$/, "$1 vers le $2"],
  [/^(.+?) (?:au detriment de|en prenant (?:un peu )?sur) ((?:la|l|les) .+)$/, "$1 vers $2"],
  [/^change[rz]? (?:la couleur|la peinture) (?:des murs )?(?:du |de )(.+?) en (.+)$/, "peins $1 en $2"],
  [/^(?:plus|davantage|d avantage) de (?:rangements?|placards?)$|^(?:il n y a |y a )?pas assez de (?:rangements?|placards?)$/, "ajoute des rangements"],
];

const verb = (...stems: string[]) => `(?:${stems.join("|")})`;
const REMOVE = verb("supprime[rz]?", "enleve[rz]?", "retire[rz]?", "ote[rz]?");
const BREAK = verb("supprime[rz]?", "enleve[rz]?", "retire[rz]?", "abat(?:s|tre|tez)?", "casse[rz]?", "demoli(?:s|r|ssez)");
const ADD = verb("ajoute[rz]?", "rajoute[rz]?", "met(?:s|tre|tez)", "place[rz]?", "installe[rz]?", "pose[rz]?");
const WALL = "(?:la |le |une |un )?(?:cloison|mur)";
const COUNTED = "(?<count>\\d+|une?|des|du|le|la|l)";
const UNIT_NAME = "(?:le |l |la )?(?:logements )?(?<unit>[a-z]\\d{3,4})";
const HOME = /^(?:l |le |tout l |tout le |la )?(?:logements|ensemble|interieur|tout|totalite)$/;

/** Ce qu'on peut proposer pour le logement ouvert. */
export function interiorExamples({ rooms, plan }: Pick<OpenUnit, "rooms" | "plan">): string[] {
  const open = rooms.find((r) => r.labels.length > 1);
  const [kitchen, living] = [rooms.find((r) => r.kind === "kitchen"), rooms.find((r) => r.kind === "living")];
  const bedroom = rooms.filter((r) => r.kind === "bedroom").at(-1);
  return [
    open ? "Ferme la cuisine" : kitchen && living ? "Ouvre la cuisine sur le séjour" : null,
    bedroom ? `Ajoute un bureau dans ${roomWithArticle(bedroom)}` : null,
    living ? "Peins le séjour en vert" : null,
    plan.items.length === 0 ? "Meuble le logement" : bedroom ? `Divise ${roomWithArticle(bedroom)} en deux` : null,
  ].filter((e) => e !== null);
}

/** Comprend une demande sur l'intérieur, ou rend `null` : ce n'en est pas une, ou elle n'est pas comprise en entier. */
export function interpretInterior(
  text: string,
  units: readonly { unitId: string; label: string; typology: string }[],
  open: OpenUnit | null,
  /** Le logement choisi sur la maquette : « entre dedans ». */
  chosenId: string | null = null,
): InteriorReply | null {
  const plain = normalize(text).replace(START, "").replace(END, "");
  const other = SAID_OTHERWISE.find(([pattern]) => pattern.test(plain));
  const sentence = other ? plain.replace(...other) : plain;
  const match = (source: string) => new RegExp(`^${source}$`).exec(sentence)?.groups ?? null;

  // Entrer et sortir.
  const enter =
    match(`(?<walk>visite[rz]?|promene-moi dans|fai(?:s|tes)(?:-moi)? visiter) ${UNIT_NAME}`) ??
    match(`(?:(?:entre[rz]?|aller?|va|rentre[rz]?) (?:dans|a l interieur (?:du|de|de l)) |ouvr(?:e|ir|ez) |amenage[rz]? |zoome[rz]? sur |montre[rz]?(?:-moi)? (?:l interieur (?:du |de l |de )|le plan (?:du |de l |de ))?)${UNIT_NAME}`);
  if (enter) {
    const unit = units.find((u) => u.label.toLowerCase() === enter.unit);
    return unit
      ? { kind: "open", unitId: unit.unitId, walk: Boolean(enter.walk) }
      : say(`Je ne trouve pas de logement ${enter.unit!.toUpperCase()} dans ce programme.`, units.slice(0, 1).map((u) => `Entre dans le ${u.label}`));
  }
  const inside = open || chosenId === null ? null : match("(?:(?<walk>visite[rz]?|promene-moi dans|fai(?:s|tes)(?:-moi)? visiter)|entre[rz]?(?: dans)?|ouvr(?:e|ir|ez)|amenage[rz]?|montre[rz]?(?:-moi)? l interieur(?: de)?)[ -](?:le|la|y|dedans|l interieur|(?:ce|cet) (?:logements|t[1-5])|(?:celui|celle)-(?:ci|la))");
  if (inside) return { kind: "open", unitId: chosenId!, walk: Boolean(inside.walk) };
  const anyUnit = match("(?:entre[rz]? dans|visite[rz]?|ouvr(?:e|ir|ez)|amenage[rz]?) (?:un|une|le premier) (?<type>t[1-5])");
  if (anyUnit) {
    const unit = units.find((u) => u.typology.toLowerCase() === anyUnit.type);
    return unit
      ? { kind: "open", unitId: unit.unitId, walk: sentence.startsWith("visite") }
      : say(`Le programme ne contient aucun ${anyUnit.type!.toUpperCase()}.`);
  }

  if (open) {
    const read = (said: string, where = open) => interpretEdit((source) => new RegExp(`^${source}$`).exec(said)?.groups ?? null, said, where);
    const reply = wallNature(sentence, open) ?? interpretReference(sentence, open, read) ?? read(sentence);
    if (reply?.kind !== "edit" || reply.about !== undefined) return reply;
    // « Ferme la cuisine », puis « peins-la » : on parle alors de la pièce nommée, telle qu'elle est devenue.
    return { ...reply, about: roomMentioned(text, { ...open, plan: reply.plan, rooms: roomsOf(reply.plan, open.shell) }) };
  }

  // Aucun logement ouvert : on ne devine pas lequel, mais on explique comment faire.
  if (/^(?:optimise|reorganise|repense|ameliore)[rz]? (?:ce |cet |l |le |la |une? |mon )?(?:logements?\b|t[1-5]\b|cuisine|salle de bain|sejour|chambre)/.test(sentence)) return needsUnit(units);
  const own = /^(?:transforme|converti|change|passe|fai)\w* (?:ce|cet|mon) (?:logements?|(?<type>t[1-5])) en (?:un )?t[1-5]$/.exec(sentence);
  if (own) return needsUnit(units, own.groups?.type ? [`Ouvre un ${own.groups.type.toUpperCase()}`] : undefined);
  if (/(?:cloison|canape|\blits?\b|armoire|baignoire|cuisine|sejour|salon|chambre)/.test(sentence) && new RegExp(`^(?:${REMOVE}|${BREAK}|${ADD}|ouvr|ferme|divis|cloisonn|pein|repein|meubl|vide|deplac)`).test(sentence)) {
    return needsUnit(units);
  }
  return null;
}
function needsUnit(units: readonly { label: string }[], instead?: string[]): InteriorReply {
  const [text, suggestions] = openUnitFirst(units);
  return { kind: "message", text, suggestions: instead ?? suggestions, needsUnit: true };
}

export const OPEN_A_UNIT = "Cette demande concerne l'intérieur d'un logement. Ouvrez-en un, ou cliquez dessus dans la maquette.";
/** Une demande d'aménagement, alors qu'aucun logement n'est ouvert. */
export const openUnitFirst = (units: readonly { label: string }[]): [text: string, suggestions: string[]] => [
  OPEN_A_UNIT,
  units.slice(0, 1).map((u) => `Entre dans le ${u.label}`),
];

function interpretEdit(match: (source: string) => Record<string, string> | null, sentence: string, open: OpenUnit): InteriorReply | null {
  const { shell, plan, rooms } = open;

  if (/^(?:(?:sor(?:s|tir|tez)|quitte[rz]?|ferme[rz]?) (?:du |le |de l |l )?logements|(?:reviens?|retourne[rz]?|retour|revenir) (?:au|a la|a l) (?:batiment|maquette|immeuble|residence))$/.test(sentence)) {
    return { kind: "close" };
  }
  if (/^(?:non )?(?:annule[rz]?|defai(?:s|re|tes))(?:-la|-le)?(?: (?:ca|cela|le dernier geste|la derniere modification))?$/.test(sentence) || wantsBack(sentence)) return { kind: "undo" };
  if (/^(?:retabli(?:s|r|ssez)?|refai(?:s|re|tes) ce (?:que )?(?:tu as|j ai|vous avez) annule)(?:-la|-le)?(?: (?:ca|cela|le dernier geste))?$/.test(sentence)) return { kind: "redo" };
  if (/^(?:enregistre[rz]?|sauvegarde[rz]?)(?: (?:le plan|l amenagement|ca|tout))?$/.test(sentence)) return { kind: "save" };

  const listOf = (some: readonly Room[]) => some.map(roomWithArticle).join(", ").replace(/, ([^,]*)$/, " et $1");
  /** Une seule pièce, sinon une question. `null` : ce n'est pas une pièce. */
  const theRoom = (name: string, retry: (room: string) => string): Room | InteriorReply | null => {
    const found = roomsNamed(name, open);
    if (found.length === 1) return found[0];
    if (found.length === 0) {
      // « La chambre 3 », dans un logement qui en a deux.
      const numbered = /^(.+) \d+$/.exec(name);
      const others = numbered && kindOf(numbered[1]) ? roomsNamed(numbered[1], open) : [];
      if (others.length > 0) return say(`Il n'y a pas de ${bare(name)} ici : ${listOf(others)} seulement.`, others.slice(0, 3).map((r) => capital(retry(roomWithArticle(r)))));
      const kind = kindOf(numbered?.[1] ?? name);
      return kind ? say(`Ce logement n'a pas de pièce « ${ROOMS[kind].label.toLowerCase()} ».`) : null;
    }
    return say("De quelle pièce parlez-vous ?", found.slice(0, 5).map((r) => capital(retry(roomWithArticle(r)))));
  };
  const isRoom = (value: Room | InteriorReply | null): value is Room => value !== null && "cells" in value;
  /** « les chambres » : toutes. Sinon une seule pièce, ou une question. */
  const theRooms = (name: string, retry: (room: string) => string): Room[] | InteriorReply | null => {
    if (/^(?:toutes |tous )?les .*s$/.test(name.trim())) {
      const all = roomsNamed(name, open);
      if (all.length > 1) return all;
    }
    const one = theRoom(name, retry);
    return isRoom(one) ? [one] : one;
  };
  const done = (next: Interior | null, message: string, failure: string, more: Pick<Extract<InteriorReply, { kind: "edit" }>, "about" | "again"> = {}): InteriorReply =>
    next && next !== plan ? { kind: "edit", plan: next, text: message, ...more } : say(failure);
  /** Ce que l'on retient d'une demande faite dans une ou plusieurs pièces. */
  const inRooms = (some: readonly Room[], again: string) => ({ about: some.length === 1 ? { type: "room" as const, id: some[0].id } : null, again });

  // ─── Questions ───
  if (/^(?:quelles? (?:est|sont) )?(?:la |les )?surfaces?(?: des pieces| de chaque piece)?$/.test(sentence)) {
    const list = [...rooms].sort((a, b) => b.area - a.area).map((r) => `${r.name} ${formatArea(Math.round(r.area * 10) / 10)}`);
    return say(`${list.join(", ")}. Total : ${formatArea(shell.area)}, la surface du programme.`);
  }
  if (/^(?:qu est ce qui ne va pas|quels sont les (?:problemes|points a revoir|points de vigilance)|verifie[rz]?(?: le plan| l amenagement)?|que faut il revoir)$/.test(sentence)) {
    return say(describeAnalysis({ shell, plan }, open.design, open.saved));
  }
  const designed = interpretDesign(match, sentence, open, theRoom);
  if (designed) return designed;
  const surface = match("(?:quelle est |donne[rz]?(?:-moi)? )?(?:la )?surface (?:du |de la |de l |des )(?<room>.+)");
  if (surface) {
    const room = theRoom(surface.room, (r) => `quelle est la surface de ${r}`);
    if (!isRoom(room)) return room;
    return say(`${capital(roomWithArticle(room))} : ${formatArea(Math.round(room.area * 10) / 10)}, sur ${formatArea(shell.area)} au total.`);
  }
  const seen = match("(?:va(?: voir)?|aller?(?: voir)?|visite[rz]?|montre[rz]?(?:-moi)?|emmene-moi) (?:dans |a |au )?(?<room>.+)");
  if (seen) {
    const room = theRoom(seen.room, (r) => `visite ${r}`);
    if (!isRoom(room)) return room;
    return { kind: "visit", roomId: room.id, text: `Voici ${roomWithArticle(room)} : ${formatArea(Math.round(room.area * 10) / 10)}.` };
  }

  // ─── Cloisons ───
  const kitchen = match("(?:avoir )?(?:une |la )?cuisine (?<state>ouverte|fermee|separee|americaine)");
  const again = kitchen && /^(?:ouv|am)/.test(kitchen.state) ? "ouvre la cuisine" : "ferme la cuisine";
  if (kitchen) return interpretEdit((source) => new RegExp(`^${source}$`).exec(again)?.groups ?? null, again, open);
  if (new RegExp(`^(?:${BREAK}|deplace[rz]?|pousse[rz]?|decale[rz]?) ${WALL}$`).test(sentence)) {
    const pairs = pairsOf(open).slice(0, 4).map(([a, b]) => `Supprime la cloison entre ${roomWithArticle(a)} et ${roomWithArticle(b)}`);
    return say("Quelle cloison ? Vous pouvez aussi la choisir sur le plan et la faire glisser.", sentence.startsWith("d") && !sentence.startsWith("demol") ? [] : pairs);
  }
  if (/(?:fenetres?|baies?(?: vitrees?)?|facade|murs? exterieurs?|balcons?|terrasses?|porte (?:d entree|paliere))/.test(sentence) && new RegExp(`^(?:${BREAK}|${ADD}|agrandi|deplac|perce|chang)`).test(sentence)) {
    return say("Les murs extérieurs, les fenêtres, le balcon et la porte d'entrée viennent de la maquette du bâtiment : ils ne se modifient pas ici.");
  }
  const larger = match("(?<verb>agrandi(?:s|r|ssez)?|elargi(?:s|r|ssez)?|redui(?:s|re|sez)|retreci(?:s|r|ssez)?)(?: encore)?(?: un peu)? (?<room>.+?)(?: un peu)?(?: de (?<n>\\d+(?:\\.\\d+)?) ?(?<unit>m2|cm|m))?(?: (?:vers|sur|du cote (?:de|du)) (?<toward>.+))?");
  if (larger) {
    const room = theRoom(larger.room, (r) => `${larger.verb} ${r}`);
    if (!isRoom(room)) return room;
    const toward = larger.toward ? theRoom(larger.toward, (r) => `${larger.verb} ${roomWithArticle(room)} vers ${r}`) : null;
    if (larger.toward && !isRoom(toward)) return toward;
    const wanted = larger.n ? { value: Number(larger.n) / (larger.unit === "cm" ? 100 : 1), isArea: larger.unit === "m2" } : null;
    return resizeRoom(open, room, /^(?:agrandi|elargi)/.test(larger.verb), wanted, isRoom(toward) ? toward : null);
  }

  const join =
    match(`${BREAK} ${WALL} (?:entre|qui separe) (?<a>.+?) (?:et|de) (?<b>.+)`) ??
    match("(?:reuni(?:s|r|ssez)|fusionne[rz]?|rassemble[rz]?) (?<a>.+?) (?:et|avec|a|au) (?<b>.+)") ??
    match("(?:ouvr(?:e|ir|ez)) (?<a>.+?) sur (?<b>.+)") ??
    match("ouvr(?:e|ir|ez) (?<a>(?:la |une )?cuisine)");
  if (join) {
    const a = theRoom(join.a, (r) => `réunis ${r} et ${join.b ?? "le séjour"}`);
    const b = theRoom(join.b ?? "sejour", (r) => `réunis ${join.a} et ${r}`);
    if (!isRoom(a)) return a;
    if (!isRoom(b)) return b;
    if (a === b) return say(`C'est déjà une seule pièce : « ${a.name} », ${formatArea(Math.round(a.area * 10) / 10)}.`);
    if (sectionsBetween(plan, rooms, a, b).some((s) => wallLock(plan, s.wallId) === "bearing")) return say(BEARING);
    return done(
      joinRooms(plan, shell, a.id, b.id),
      `La cloison entre ${roomWithArticle(a)} et ${roomWithArticle(b)} est supprimée.`,
      `${capital(roomWithArticle(a))} et ${roomWithArticle(b)} ne se touchent pas : aucune cloison ne les sépare directement.`,
    );
  }
  const close = match("(?:ferme[rz]?|cloisonne[rz]?|isole[rz]?|separe[rz]?) (?<a>.+?)(?: (?:du|de la|de l|et) (?<b>.+))?");
  if (close) {
    const a = theRoom(close.a, (r) => `ferme ${r}`);
    if (!isRoom(a)) return a;
    const b = close.b === undefined ? a : theRoom(close.b, (r) => `sépare ${close.a} et ${r}`);
    if (!isRoom(b)) return b;
    if (a !== b) return say(`${capital(roomWithArticle(a))} et ${roomWithArticle(b)} sont déjà deux pièces séparées.`);
    if (a.labels.length < 2) return say(`${capital(roomWithArticle(a))} est déjà une pièce fermée.`);
    return done(divideRoom(plan, shell, a.id)?.plan ?? null, `Une cloison et une porte séparent maintenant ${a.labels.slice(0, 2).map((l) => roomWithArticle({ name: l.name ?? ROOMS[l.kind].label, kind: l.kind })).join(" et ")}.`, "Je ne trouve pas de place correcte pour cette cloison. Tracez-la vous-même sur le plan.");
  }
  const wallIn = match(`(?:${ADD}|cree[rz]?|trace[rz]?|construi(?:s|re|sez)) ${WALL} (?:dans|au milieu (?:du|de la|de)) (?<room>.+)`);
  const divide =
    wallIn ??
    match("(?:divise[rz]?|coupe[rz]?|partage[rz]?|separe[rz]?|scinde[rz]?) (?<room>.+?)(?: en 2(?: pieces)?)?") ??
    match("(?:cree[rz]?|fai(?:s|re|tes)|amenage[rz]?|ajoute[rz]?) (?:une? )?(?<piece>piece )?(?<kind>.+?) (?:dans|en divisant|en coupant) (?<room>.+)");
  const kind = divide?.kind ? kindOf(divide.kind) : undefined;
  // « Un bureau » est un meuble, « une pièce bureau » est une pièce. Ce qui n'est ni l'un ni l'autre se lit plus bas.
  if (divide && kind !== null && !(divide.kind && !divide.piece && furnitureOf(divide.kind))) {
    const room = theRoom(divide.room, (r) => (kind ? `crée une pièce ${ROOMS[kind].label.toLowerCase()} dans ${r}` : `divise ${r} en deux`));
    if (!isRoom(room)) return room;
    return done(
      divideRoom(plan, shell, room.id, kind)?.plan ?? null,
      `${capital(roomWithArticle(room))} est partagé${FEMININE.includes(room.kind) ? "e" : ""} en deux par une cloison.${kind ? ` Nouvelle pièce : ${ROOMS[kind].label.toLowerCase()}.` : ""}`,
      `${capital(roomWithArticle(room))} est trop petit${FEMININE.includes(room.kind) ? "e" : ""} pour être divisé${FEMININE.includes(room.kind) ? "e" : ""}.`,
    );
  }
  const slide = match(`(?:deplace[rz]?|pousse[rz]?|decale[rz]?|recule[rz]?) ${WALL} entre (?<a>.+?) et (?<b>.+?) de (?<n>\\d+(?:\\.\\d+)?) ?(?<unit>cm|centimetres?|m|metres?) vers (?<to>.+)`);
  if (slide) return moveBetween(open, slide, theRoom, isRoom);

  // ─── Portes ───
  const door = match(`(?<verb>${ADD}|perce[rz]?|cree[rz]?|${REMOVE}) (?:une |la )?porte (?<sliding>coulissante )?(?:entre|qui separe) (?<a>.+?) (?:et|de) (?<b>.+)`);
  if (door) {
    const removing = new RegExp(`^${REMOVE}$`).test(door.verb);
    const word = removing ? "supprime la porte" : "ajoute une porte";
    const a = theRoom(door.a, (r) => `${word} entre ${r} et ${door.b}`);
    const b = theRoom(door.b, (r) => `${word} entre ${door.a} et ${r}`);
    if (!isRoom(a)) return a;
    if (!isRoom(b)) return b;
    const names = `entre ${roomWithArticle(a)} et ${roomWithArticle(b)}`;
    if (removing) {
      const found = placeDoors(plan).filter((d) => {
        const beside = roomsBeside(rooms, d);
        return beside.includes(a) && beside.includes(b);
      });
      return done(found.reduce((p, d) => removeDoor(p, d.door.id), plan), `La porte ${names} est supprimée.`, `Il n'y a pas de porte ${names}.`);
    }
    const longest = sectionsBetween(plan, rooms, a, b).sort((x, y) => lengthOf(y.section) - lengthOf(x.section))[0];
    const added = longest && addDoor(plan, longest.wallId, (longest.section.from + longest.section.to) / 2, door.sliding ? "sliding" : "hinged");
    return done(added?.plan ?? null, `Une porte est ajoutée ${names}.`, longest ? `Il n'y a pas la place pour une porte ${names}.` : `Aucune cloison commune ${names}.`);
  }

  // ─── Sols, murs et usage ───
  const color =
    match("(?:pein(?:s|dre|dez)|repein(?:s|dre|dez)) (?:les murs )?(?:d[ue]s? |de la |de l )?(?<room>.+?) en (?<color>.+)") ??
    match("(?:met(?:s|tre|tez)|passe[rz]?) les murs (?:du |de la |de l |des )(?<room>.+?) en (?<color>.+)");
  if (color) {
    const paint = wordOf(PAINT_WORDS, color.color);
    if (!paint) return say(`Les teintes disponibles sont : ${Object.values(PAINT_LABELS).map((l) => l.toLowerCase()).join(", ")}.`);
    return finish(color.room, { paint }, (r) => `peins ${r} en ${color.color}`, `Murs en « ${PAINT_LABELS[paint].toLowerCase()} »`);
  }
  const ground =
    match(`${ADD} (?:du |de la |un |une )?(?:sol en )?(?<floor>parquet.*?|carrelage.*?|moquette|pierre.*?) (?:dans|sur) (?<room>.+)`) ??
    match("(?:met(?:s|tre|tez)|passe[rz]?) le sol (?:du |de la |de l |des )(?<room>.+?) en (?<floor>.+)");
  if (ground) {
    const floor = wordOf(FLOOR_WORDS, ground.floor);
    if (!floor) return say(`Les sols disponibles sont : ${Object.values(FLOOR_LABELS).map((l) => l.toLowerCase()).join(", ")}.`);
    return finish(ground.room, { floor }, (r) => `mets ${/^(?:moq|pie)/.test(ground.floor) ? "de la" : "du"} ${ground.floor} dans ${r}`, `Sol en ${FLOOR_LABELS[floor].toLowerCase()}`);
  }
  const usage = match("(?:transforme[rz]?|change[rz]?|converti(?:s|r|ssez)?) (?<room>.+?) en (?<kind>.+)");
  if (usage) {
    const kind = kindOf(usage.kind);
    if (!kind) return null;
    const room = theRoom(usage.room, (r) => `transforme ${r} en ${ROOMS[kind].label.toLowerCase()}`);
    if (!isRoom(room)) return room;
    // Un nouvel usage appelle d'autres meubles.
    const renamed = setRoom(plan, room, { kind, name: null });
    const id = renamed.rooms.find((r) => room.labels.some((l) => l.id === r.id))?.id ?? renamed.rooms.at(-1)!.id;
    return done(refurnish(clearItems(renamed, room), shell, id), `${capital(roomWithArticle(room))} devient « ${ROOMS[kind].label.toLowerCase()} », avec un mobilier adapté.`, "", { about: { type: "room", id } });
  }

  // ─── Meubles ───
  if (new RegExp(`^(?:vide[rz]?|${REMOVE} (?:tous )?les meubles (?:de |du |dans )?)`).test(sentence)) {
    const where = sentence.replace(new RegExp(`^(?:vide[rz]?|${REMOVE} (?:tous )?les meubles)\\s*`), "").replace(/^dans /, "");
    if (where === "" || HOME.test(where.replace(/^(?:du |de l |de )/, ""))) return done(clearItems(plan), "Le logement est vide.", "Le logement est déjà vide.");
    const room = theRooms(where, (r) => `vide ${r}`);
    if (!Array.isArray(room)) return room;
    const count = room.reduce((sum, r) => sum + itemsIn(plan, r).length, 0);
    return done(count > 0 ? room.reduce((p, r) => clearItems(p, r), plan) : null, `${capital(plural(count, "meuble"))} retiré${count > 1 ? "s" : ""} dans ${listOf(room)}.`, `Il n'y a pas de meuble dans ${listOf(room)}.`, inRooms(room, `vide ${ROOM_SLOT}`));
  }
  const furnish = match("(?:re)?(?:meuble[rz]?|amenage[rz]?)(?: (?<room>.+))?");
  if (furnish) {
    if (!furnish.room || HOME.test(furnish.room)) return done(refurnish(plan, shell), "Le logement est meublé.", "Je n'ai pas trouvé de place pour d'autres meubles.");
    const room = theRooms(furnish.room, (r) => `meuble ${r}`);
    if (!Array.isArray(room)) return room;
    return done(room.reduce((p, r) => refurnish(p, shell, r.id), plan), `Le mobilier est installé dans ${listOf(room)}.`, `Je n'ai pas trouvé comment meubler ${listOf(room)}.`, inRooms(room, `meuble ${ROOM_SLOT}`));
  }
  const swap = match("(?:remplace[rz]?|change[rz]?|echange[rz]?) (?<old>.+?) (?:par|contre) (?<next>.+)");
  if (swap) {
    const [family, type] = [furnitureFamily(swap.old), furnitureOf(swap.next)];
    if (family.length === 0 || !type) return null;
    const found = plan.items.filter((i) => family.includes(i.type));
    if (found.length !== 1) return say(found.length === 0 ? "Je ne vois pas ce meuble dans le logement." : `Il y en a ${found.length}. Choisissez-le sur le plan, supprimez-le, puis ajoutez l'autre.`);
    const room = rooms.find((r) => itemsIn(plan, r).includes(found[0]));
    const added = addItem({ ...plan, items: plan.items.filter((i) => i !== found[0]) }, shell, type, room?.id);
    if (!added) return null;
    return { kind: "edit", plan: added.plan, about: { type: "item", id: added.itemId }, text: `Échange fait : ${FURNITURE[found[0].type].label.toLowerCase()} → ${FURNITURE[type].label.toLowerCase()}.${added.placed ? "" : TIGHT}` };
  }
  const recolor = match("(?:change[rz]?|modifie[rz]?|choisi(?:s|r|ssez)) (?:la couleur|les couleurs|la peinture) (?:des murs )?(?:du |de )(?<room>.+)");
  if (recolor) {
    const some = theRooms(recolor.room, (r) => `change la couleur de ${r}`);
    return Array.isArray(some) ? say("De quelle couleur ?", ["vert", "bleu clair", "lin"].map((c) => `Peins ${listOf(some)} en ${c}`)) : some;
  }
  const spin = match("(?:tourne[rz]?|pivote[rz]?|fai(?:s|re|tes) (?:tourner|pivoter)) (?<what>.+?) (?:de|du|dans) (?<room>(?:la |le |l |les )?.+)");
  const spun = spin && furnitureFamily(spin.what).length > 0 ? theRoom(spin.room, (r) => `tourne ${spin.what} de ${r}`) : null;
  if (spun && !isRoom(spun)) return spun;
  if (spin && isRoom(spun)) {
    const [item, ...more] = itemsIn(plan, spun).filter((i) => furnitureFamily(spin.what).includes(i.type));
    if (!item) return say(`Je ne trouve pas ce meuble dans ${roomWithArticle(spun)}.`);
    if (more.length > 0) return say("Il y en a plusieurs dans cette pièce. Cliquez sur le bon, puis dites « tourne-le ».");
    return done(turnItem(plan, shell, item.id), `${FURNITURE[item.type].label} : tourné d'un quart de tour.`, "", { about: { type: "item", id: item.id }, again: "tourne-le" });
  }
  const turn = match("(?<verb>tourne[rz]?|pivote[rz]?|deplace[rz]?|bouge[rz]?|pousse[rz]?) (?<what>.+)");
  if (turn) {
    const found = plan.items.filter((i) => furnitureFamily(turn.what).includes(i.type));
    if (found.length === 0) return null;
    if (/^(?:tourn|pivot)/.test(turn.verb) && found.length === 1) {
      return done(turnItem(plan, shell, found[0].id), `${FURNITURE[found[0].type].label} : tourné d'un quart de tour.`, "", { about: { type: "item", id: found[0].id }, again: "tourne-le" });
    }
    const where = rooms.filter((r) => itemsIn(plan, r).some((i) => found.includes(i)));
    if (/^(?:tourn|pivot)/.test(turn.verb) && where.length > 1) return say("Lequel ?", where.slice(0, 3).map((r) => `Tourne ${turn.what.replace(/^l /, "l'")} dans ${roomWithArticle(r)}`));
    return say("Le plus simple est de le prendre sur le plan ou dans la maquette et de le faire glisser. La touche R le fait tourner.");
  }
  const remove = match(`${REMOVE} (?<what>.+?)(?: (?:du|de la|de l|des|dans) (?<room>.+))?`);
  if (remove) {
    const family = furnitureFamily(remove.what);
    if (family.length === 0) return null;
    const room = remove.room ? theRoom(remove.room, (r) => `enlève ${remove.what} dans ${r}`) : null;
    if (remove.room && !isRoom(room)) return room;
    const found = plan.items.filter((i) => family.includes(i.type) && (!isRoom(room) || itemsIn(plan, room).includes(i)));
    if (found.length === 0) return say(`Je ne vois pas ce meuble ${isRoom(room) ? `dans ${roomWithArticle(room)}` : "dans le logement"}.`);
    if (found.length > 1 && !/^(?:tou(?:te)?s )?les /.test(remove.what)) {
      const inside = rooms.filter((r) => found.some((i) => itemsIn(plan, r).includes(i)));
      return say(
        `Il y en a ${found.length}. ${inside.length > 1 ? "Dans quelle pièce ?" : "Choisissez-le sur le plan, puis appuyez sur Suppr."}`,
        inside.length > 1 ? inside.slice(0, 5).map((r) => capital(`enlève ${remove.what} dans ${roomWithArticle(r)}`)) : [],
      );
    }
    const gone = new Set(found.map((i) => i.id));
    return done({ ...plan, items: plan.items.filter((i) => !gone.has(i.id)) }, `${plural(found.length, "meuble")} retiré${found.length > 1 ? "s" : ""} : ${FURNITURE[found[0].type].label.toLowerCase()}.`, "");
  }
  const add = match(`${ADD} ${COUNTED} ?(?<what>.+?)(?: (?:dans|a cote de|pour) (?<room>.+))?`);
  if (add) {
    // « une table pour 6 » est un meuble ; « une table pour le séjour » désigne une pièce.
    const whole = add.room ? furnitureOf(`${add.what} pour ${add.room}`) : null;
    const type = whole ?? furnitureOf(add.what);
    if (!type) return null;
    const named = add.room && !whole ? theRoom(add.room, (r) => `ajoute ${add.count} ${add.what} dans ${r}`) : null;
    if (named !== null && !isRoom(named)) return named;
    if (named === null && add.room && !whole) return null;
    const count = Math.min(Number(add.count) || 1, 6);
    let next = plan;
    let tight = 0;
    let last: string | null = null;
    let where = named;
    for (let i = 0; i < count; i++) {
      const added = addItem(next, shell, type, isRoom(where) ? where.id : null);
      if (!added) return say("Ce logement contient déjà beaucoup de meubles.");
      next = added.plan;
      last = added.itemId;
      where = rooms.find((r) => r.id === added.room.id) ?? null;
      if (!added.placed) tight++;
    }
    const label = `${count > 1 ? `${count} × ` : ""}${FURNITURE[type].label.toLowerCase().replace("tv", "TV").replace("wc", "WC")}`;
    return {
      kind: "edit",
      plan: next,
      text: `Ajout dans ${isRoom(where) ? roomWithArticle(where) : "le logement"} : ${label}.${tight ? TIGHT : ""}`,
      about: last === null ? null : { type: "item", id: last },
      again: whole ? sentence : `ajoute ${add.count} ${add.what} dans ${ROOM_SLOT}`,
    };
  }
  return null;

  function finish(name: string, change: Parameters<typeof setRoom>[2], retry: (room: string) => string, label: string): InteriorReply | null {
    if (HOME.test(name.trim())) {
      return done(rooms.reduce((p, r) => setRoom(p, r, change), plan), `${label} dans tout le logement.`, "");
    }
    const room = theRooms(name, retry);
    if (!Array.isArray(room)) return room;
    const same = room.every((r) => (change.paint === undefined || r.paint === change.paint) && (change.floor === undefined || r.floor === change.floor));
    return done(same ? null : room.reduce((p, r) => setRoom(p, r, change), plan), `${label} dans ${listOf(room)}.`, "C'est déjà le cas.", inRooms(room, retry(ROOM_SLOT)));
  }
}

/** Les pièces séparées par une cloison, deux à deux. */
function pairsOf({ plan, rooms }: OpenUnit): [Room, Room][] {
  return rooms.flatMap((a, i) => rooms.slice(i + 1).flatMap((b): [Room, Room][] => (sectionsBetween(plan, rooms, a, b).length > 0 ? [[a, b]] : [])));
}

/** Ce que l'on déplace sans précision : un demi-mètre se voit, et laisse de la place à côté. */
const USUAL_STEPS = [0.5, 0.4, 0.3, 0.2];

/**
 * Agrandit ou réduit une pièce en déplaçant l'une de ses cloisons. Sans autre précision, on garde le
 * déplacement qui dégrade le moins le plan, puis celui qui change le plus la surface.
 */
function resizeRoom(open: OpenUnit, room: Room, outwards: boolean, wanted: { value: number; isArea: boolean } | null, toward: Room | null): InteriorReply {
  const { shell, plan, rooms } = open;
  const areaIn = (p: Interior) => roomsOf(p, shell).find((r) => r.id === room.id)?.area ?? room.area;
  const check = (p: Interior) => analyse({ shell, plan: p }, open.design, open.saved).filter((f) => f.level !== "info");
  const known = new Set(check(plan).map((f) => f.message));
  /** Ce qui se dégrade : un défaut nouveau, ou une pièce trop petite qui le devient davantage. */
  const worries = (p: Interior) => check(p).reduce((sum, f) => sum + (known.has(f.message) ? 0 : f.level === "blocking" ? 10 : 1), 0);
  const shownArea = (area: number) => formatArea(Math.round(area * 10) / 10);
  const name = roomWithArticle(room);
  const verb = outwards ? "Agrandis" : "Réduis";
  const all = rooms.flatMap((other) => {
    if (other === room) return [];
    const [shared] = sectionsBetween(plan, rooms, room, other).sort((x, y) => lengthOf(y.section) - lengthOf(x.section));
    if (!shared || wallLock(plan, shared.wallId)) return [];
    const { line } = shared.section;
    const [low, high] = wallRange(plan, shell, shared.wallId)!;
    const gainOf = (p: Interior) => (areaIn(p) - room.area) * (outwards ? 1 : -1);
    // Le côté où la cloison doit aller se mesure : une pièce en L entoure parfois sa voisine.
    const away = gainOf(moveWall(plan, shell, shared.wallId, line + Math.min(0.1, high - line))) - gainOf(moveWall(plan, shell, shared.wallId, line - Math.min(0.1, line - low))) > 0 ? 1 : -1;
    const free = Math.floor((away > 0 ? high - line : line - low) * 20 + 0.01) / 20;
    if (free < 0.05) return [];
    const at = (by: number) => resettle(plan, moveWall(plan, shell, shared.wallId, line + away * by), shell);
    /** Ce que gagne la pièce, en m², pour un mètre de déplacement. */
    const rate = gainOf(moveWall(plan, shell, shared.wallId, line + away * free)) / free;
    if (rate < 0.3) return [];
    // Sans mesure donnée : un pas habituel, ou un peu moins s'il évite de dégrader le reste du logement.
    const steps = wanted === null ? USUAL_STEPS.filter((by) => by < free).concat(free < USUAL_STEPS[0] ? [free] : []) : [wanted.isArea ? Math.round((wanted.value / rate) * 100) / 100 : wanted.value];
    return steps.map((by) => {
      const next = at(Math.min(by, free));
      return { other, by: Math.min(by, free), free, rate, possible: by <= free + 0.01, next, worry: worries(next), gain: gainOf(next) };
    });
  });
  // Un gain qui ne se voit pas ne répond pas à la demande, même s'il ne dérange rien.
  const rank = (m: (typeof all)[number]) => (m.gain >= 0.5 ? 0 : 1);
  const ranked = all.sort((a, b) => rank(a) - rank(b) || a.worry - b.worry || b.gain - a.gain);
  const moves = ranked.filter((m, i) => ranked.findIndex((o) => o.other === m.other) === i);
  if (toward && !moves.some((m) => m.other === toward)) return say(`La cloison entre ${name} et ${roomWithArticle(toward)} ne peut pas bouger davantage dans ce sens.`, moves.slice(0, 3).map((m) => `${verb} ${name} vers ${roomWithArticle(m.other)}`));
  if (moves.length === 0) {
    const goal = room.kind === "living" ? "un séjour plus grand" : room.kind === "bedroom" ? "des chambres plus grandes" : null;
    return say(
      `Aucune cloison ne peut plus bouger pour ${outwards ? "agrandir" : "réduire"} ${name}. ${outwards && goal ? "Je peux chercher un autre plan." : "Vous pouvez en supprimer ou en tracer une sur le plan."}`,
      outwards && goal ? [`Optimise ce logement pour avoir ${goal}`] : [],
    );
  }
  const choices = moves.filter((m) => (toward === null || m.other === toward) && m.possible);
  if (choices.length === 0) {
    const most = Math.max(...moves.filter((m) => toward === null || m.other === toward).map((m) => m.free * m.rate));
    return say(`En déplaçant une seule cloison, ${name} peut ${outwards ? "gagner" : "perdre"} au plus ${formatArea(Math.floor(most * 10) / 10)}.`, [`${verb} ${name} de ${formatArea(Math.floor(most * 10) / 10)}`]);
  }
  const [best, ...others] = choices;
  const more = best.free - best.by >= 0.1 ? ["Encore"] : [];
  return {
    kind: "edit",
    plan: best.next,
    text: `${capital(name)} ${outwards ? "gagne" : "perd"} ${shownArea(best.gain)} : la cloison avec ${roomWithArticle(best.other)} ${outwards ? "recule" : "avance"} de ${Math.round(best.by * 100)} cm.${movedItems(plan, best.next)}`,
    about: { type: "room", id: room.id },
    again: `${normalize(verb)} ${ROOM_SLOT} vers ${normalize(roomWithArticle(best.other))}`,
    suggestions: [...more, ...others.slice(0, 2).map((m) => `Plutôt vers ${roomWithArticle(m.other)}`)],
  };
}

/** « Meubles décalés : lit simple, bureau. » Vide si tous sont restés en place. */
export function movedItems(before: Interior, after: Interior): string {
  const was = new Map(before.items.map((i) => [i.id, i]));
  const moved = after.items.filter((i) => {
    const old = was.get(i.id);
    return old && (old.rotation !== i.rotation || Math.hypot(old.x - i.x, old.y - i.y) > 0.05);
  });
  const names = [...new Set(moved.map((i) => FURNITURE[i.type].label.toLowerCase()))];
  if (names.length === 0) return "";
  if (names.length > 3) return ` ${moved.length} meubles décalés pour suivre.`;
  return ` ${moved.length > 1 ? "Meubles décalés" : "Meuble décalé"} : ${names.join(", ")}.`;
}

const BEARING = "Un mur porteur est en jeu : il ne se déplace pas et ne se supprime pas. S'il est mal renseigné, changez d'abord sa nature sur le plan.";
/** Ajouté à la réponse quand un meuble ne rentre pas vraiment. */
export const TIGHT = " La place manque : à vous de l'ajuster sur le plan.";

/** « Déplace la cloison entre la chambre 1 et la chambre 2 de 50 cm vers la chambre 2 » */
function moveBetween(
  { shell, plan, rooms }: OpenUnit,
  slide: Record<string, string>,
  theRoom: (name: string, retry: (room: string) => string) => Room | InteriorReply | null,
  isRoom: (value: Room | InteriorReply | null) => value is Room,
): InteriorReply | null {
  const again = (a: string, b: string) => `déplace la cloison entre ${a} et ${b} de ${slide.n} ${slide.unit} vers ${slide.to}`;
  const a = theRoom(slide.a, (r) => again(r, slide.b));
  const b = theRoom(slide.b, (r) => again(slide.a, r));
  if (!isRoom(a)) return a;
  if (!isRoom(b)) return b;
  const [shared] = sectionsBetween(plan, rooms, a, b).sort((x, y) => lengthOf(y.section) - lengthOf(x.section));
  if (!shared) return say(`${capital(roomWithArticle(a))} et ${roomWithArticle(b)} ne se touchent pas.`);
  if (wallLock(plan, shared.wallId)) return say(BEARING);
  const { vertical, line } = shared.section;
  const aim = bare(slide.to);
  const direction = vertical ? { gauche: -1, droite: 1 }[aim] : { haut: -1, facade: -1, bas: 1, palier: 1 }[aim];
  const target = direction ? null : theRoom(slide.to, () => "");
  if (!direction && !isRoom(target)) return null;
  const sign = direction ?? Math.sign((vertical ? (target as Room).center.x : (target as Room).center.y) - line);
  const wanted = Number(slide.n) / (slide.unit.startsWith("c") ? 100 : 1);
  const [low, high] = wallRange(plan, shell, shared.wallId)!;
  const to = line + sign * wanted;
  if (to < low - 0.01 || to > high + 0.01) {
    const possible = Math.max(0, Math.floor((sign > 0 ? high - line : line - low) * 20) / 20);
    return say(`Cette cloison ne peut avancer que de ${formatNumber(possible)} m de ce côté : au-delà, elle rencontrerait une autre cloison ou une fenêtre.`);
  }
  const next = resettle(plan, moveWall(plan, shell, shared.wallId, to), shell);
  return {
    kind: "edit",
    plan: next,
    text: `La cloison entre ${roomWithArticle(a)} et ${roomWithArticle(b)} est déplacée de ${formatNumber(wanted)} m.${movedItems(plan, next)}`,
    again: normalize(again(roomWithArticle(a), roomWithArticle(b))),
  };
}

