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
  removeDoor,
  ROOM_KINDS,
  ROOMS,
  roomsBeside,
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
import type { DesignSettings, Dwelling, Goal, Variant } from "../design";
import { formatArea, formatNumber, plural } from "../program";
import { describeAnalysis, interpretDesign } from "./local-design";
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
}

export type InteriorReply =
  /** Ouvre un logement ; `walk` : directement en visite. */
  | { kind: "open"; unitId: string; walk: boolean }
  | { kind: "close" }
  | { kind: "undo" }
  | { kind: "save" }
  /** Va voir une pièce. */
  | { kind: "visit"; roomId: string; text: string }
  | { kind: "edit"; plan: Interior; text: string }
  /** Plusieurs plans possibles : l'utilisateur en choisit un sur le plan. */
  | { kind: "variants"; goal: Goal; variants: Variant[]; text: string }
  | { kind: "message"; text: string; suggestions: string[] };

const say = (text: string, suggestions: string[] = []): InteriorReply => ({ kind: "message", text, suggestions });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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

/** Le meuble dont on parle : « lits doubles » → lit double. */
function furnitureOf(text: string): FurnitureType | null {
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
function roomsNamed(text: string, { rooms, roomId }: OpenUnit): Room[] {
  const name = bare(text);
  if (/^(?:piece|ici)$/.test(name)) return rooms.filter((r) => r.id === roomId);
  if (/^chambre (?:parentale|principale)$/.test(name)) {
    const bedrooms = rooms.filter((r) => r.kind === "bedroom");
    return bedrooms.length ? [bedrooms.reduce((a, b) => (b.area > a.area ? b : a))] : [];
  }
  const exact = rooms.filter((r) => bare(normalize(r.name)) === name || r.labels.some((l) => l.name && bare(normalize(l.name)) === name));
  if (exact.length > 0) return exact;
  const holds = (part: string) => (r: Room) => r.labels.some((l) => ROOMS[l.kind].words.some((w) => singular(w) === part));
  const found = rooms.filter(holds(name));
  // « Le séjour-cuisine » reste reconnu quand la pièce s'est agrandie d'une chambre.
  const parts = text.split("-").map(bare);
  return found.length > 0 || parts.length === 1 ? found : rooms.filter((r) => parts.every((part) => holds(part)(r)));
}

/** « la chambre 1 », « le séjour », « l'entrée » */
const FEMININE: RoomKind[] = ["kitchen", "bedroom", "bathroom", "laundry", "other"];
export function roomWithArticle(room: Pick<Room, "name" | "kind">): string {
  // « Séjour · Cuisine » se dit « le séjour-cuisine ».
  const name = room.name.startsWith("WC") ? room.name : room.name.replace(/ · /g, "-").replace(/(^|-)\p{Lu}/gu, (c) => c.toLowerCase());
  if (room.kind === "toilet" && room.name.startsWith("WC")) return "les WC";
  if (/^[aeiouyéèêîôû]/i.test(name)) return `l'${name}`;
  return `${FEMININE.includes(room.kind) ? "la" : "le"} ${name}`;
}

const ofRoom = (room: Room) => ` ${roomWithArticle(room)}`.replace(/^ le /, "du ").replace(/^ les /, "des ").replace(/^ (?=la |l')/, "de ");

// ─────────────────────────── Phrases ───────────────────────────

const START = /^(?:(?:est ce que )?(?:tu peux|vous pouvez|(?:peux|pourrais)[ -]tu|(?:pouvez|pourriez)[ -]vous|je (?:veux|voudrais|souhaite)|j aimerais|il (?:faut|faudrait)) )?/;
const END = /(?: (?:s il te plait|s il vous plait|svp|stp|merci))?[\s.!?]*$/;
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
): InteriorReply | null {
  const sentence = normalize(text).replace(START, "").replace(END, "");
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
  const anyUnit = match("(?:entre[rz]? dans|visite[rz]?|ouvr(?:e|ir|ez)|amenage[rz]?) (?:un|une|le premier) (?<type>t[1-5])");
  if (anyUnit) {
    const unit = units.find((u) => u.typology.toLowerCase() === anyUnit.type);
    return unit
      ? { kind: "open", unitId: unit.unitId, walk: sentence.startsWith("visite") }
      : say(`Le programme ne contient aucun ${anyUnit.type!.toUpperCase()}.`);
  }

  if (open) return interpretEdit(match, sentence, open);

  // Aucun logement ouvert : on ne devine pas lequel, mais on explique comment faire.
  if (/^(?:optimise|reorganise|repense|ameliore)[rz]? (?:ce |cet |l |le |la |une? |mon )?(?:logements?\b|t[1-5]\b|cuisine|salle de bain|sejour|chambre)/.test(sentence)) return say(...openUnitFirst(units));
  const own = /^(?:transforme|converti|change|passe|fai)\w* (?:ce|cet|mon) (?:logements?|(?<type>t[1-5])) en (?:un )?t[1-5]$/.exec(sentence);
  if (own) return say(openUnitFirst(units)[0], own.groups?.type ? [`Ouvre un ${own.groups.type.toUpperCase()}`] : openUnitFirst(units)[1]);
  if (/(?:cloison|canape|\blits?\b|armoire|baignoire|cuisine|sejour|salon|chambre)/.test(sentence) && new RegExp(`^(?:${REMOVE}|${BREAK}|${ADD}|ouvr|ferme|divis|cloisonn|pein|repein|meubl|vide|deplac)`).test(sentence)) {
    return say(...openUnitFirst(units));
  }
  return null;
}

/** Une demande d'aménagement, alors qu'aucun logement n'est ouvert. */
export const openUnitFirst = (units: readonly { label: string }[]): [text: string, suggestions: string[]] => [
  "Cette demande concerne l'intérieur d'un logement. Ouvrez-en un, puis redites-le-moi.",
  units.slice(0, 1).map((u) => `Entre dans le ${u.label}`),
];

function interpretEdit(match: (source: string) => Record<string, string> | null, sentence: string, open: OpenUnit): InteriorReply | null {
  const { shell, plan, rooms } = open;

  if (/^(?:(?:sor(?:s|tir|tez)|quitte[rz]?|ferme[rz]?) (?:du |le |de l |l )?logements|(?:reviens?|retourne[rz]?|retour|revenir) (?:au|a la|a l) (?:batiment|maquette|immeuble|residence))$/.test(sentence)) {
    return { kind: "close" };
  }
  if (/^(?:annule[rz]?|defai(?:s|re|tes))(?: (?:ca|cela|le dernier geste|la derniere modification))?$/.test(sentence)) return { kind: "undo" };
  if (/^(?:enregistre[rz]?|sauvegarde[rz]?)(?: (?:le plan|l amenagement|ca|tout))?$/.test(sentence)) return { kind: "save" };

  /** Une seule pièce, sinon une question. `null` : ce n'est pas une pièce. */
  const theRoom = (name: string, retry: (room: string) => string): Room | InteriorReply | null => {
    const found = roomsNamed(name, open);
    if (found.length === 1) return found[0];
    if (found.length === 0) {
      const kind = kindOf(name);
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
  const listOf = (some: readonly Room[]) => some.map(roomWithArticle).join(", ").replace(/, ([^,]*)$/, " et $1");
  const done = (next: Interior | null, message: string, failure: string): InteriorReply =>
    next && next !== plan ? { kind: "edit", plan: next, text: message } : say(failure);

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
  const larger = match("(?<verb>agrandi(?:s|r|ssez)?|elargi(?:s|r|ssez)?|redui(?:s|re|sez)|retreci(?:s|r|ssez)?) (?<room>.+)");
  if (larger) {
    const room = theRoom(larger.room, (r) => `${larger.verb} ${r}`);
    if (!isRoom(room)) return room;
    const outwards = /^(?:agrandi|elargi)/.test(larger.verb);
    const moves = movesOf(open, room, outwards);
    return moves.length > 0
      ? say(`Pour ${outwards ? "agrandir" : "réduire"} ${roomWithArticle(room)}, quelle cloison faut-il déplacer ?`, moves)
      : say(`Aucune cloison ${ofRoom(room)} ne peut bouger de ce côté. Essayez de supprimer ou de tracer une cloison sur le plan.`);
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
    return done(refurnish(clearItems(renamed, room), shell, id), `${capital(roomWithArticle(room))} devient « ${ROOMS[kind].label.toLowerCase()} », avec un mobilier adapté.`, "");
  }

  // ─── Meubles ───
  if (new RegExp(`^(?:vide[rz]?|${REMOVE} (?:tous )?les meubles (?:de |du |dans )?)`).test(sentence)) {
    const where = sentence.replace(new RegExp(`^(?:vide[rz]?|${REMOVE} (?:tous )?les meubles)\\s*`), "").replace(/^dans /, "");
    if (where === "" || HOME.test(where.replace(/^(?:du |de l |de )/, ""))) return done(clearItems(plan), "Le logement est vide.", "Le logement est déjà vide.");
    const room = theRooms(where, (r) => `vide ${r}`);
    if (!Array.isArray(room)) return room;
    const count = room.reduce((sum, r) => sum + itemsIn(plan, r).length, 0);
    return done(count > 0 ? room.reduce((p, r) => clearItems(p, r), plan) : null, `${capital(plural(count, "meuble"))} retiré${count > 1 ? "s" : ""} dans ${listOf(room)}.`, `Il n'y a pas de meuble dans ${listOf(room)}.`);
  }
  const furnish = match("(?:re)?(?:meuble[rz]?|amenage[rz]?)(?: (?<room>.+))?");
  if (furnish) {
    if (!furnish.room || HOME.test(furnish.room)) return done(refurnish(plan, shell), "Le logement est meublé.", "Je n'ai pas trouvé de place pour d'autres meubles.");
    const room = theRooms(furnish.room, (r) => `meuble ${r}`);
    if (!Array.isArray(room)) return room;
    return done(room.reduce((p, r) => refurnish(p, shell, r.id), plan), `Le mobilier est installé dans ${listOf(room)}.`, `Je n'ai pas trouvé comment meubler ${listOf(room)}.`);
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
    return { kind: "edit", plan: added.plan, text: `Échange fait : ${FURNITURE[found[0].type].label.toLowerCase()} → ${FURNITURE[type].label.toLowerCase()}.${added.placed ? "" : TIGHT}` };
  }
  const turn = match("(?<verb>tourne[rz]?|pivote[rz]?|deplace[rz]?|bouge[rz]?|pousse[rz]?) (?<what>.+)");
  if (turn) {
    const found = plan.items.filter((i) => furnitureFamily(turn.what).includes(i.type));
    if (found.length === 0) return null;
    if (/^(?:tourn|pivot)/.test(turn.verb) && found.length === 1) {
      return done(turnItem(plan, shell, found[0].id), `${FURNITURE[found[0].type].label} : tourné d'un quart de tour.`, "");
    }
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
    let where = named;
    for (let i = 0; i < count; i++) {
      const added = addItem(next, shell, type, isRoom(where) ? where.id : null);
      if (!added) return say("Ce logement contient déjà beaucoup de meubles.");
      next = added.plan;
      where = rooms.find((r) => r.id === added.room.id) ?? null;
      if (!added.placed) tight++;
    }
    const label = `${count > 1 ? `${count} × ` : ""}${FURNITURE[type].label.toLowerCase().replace("tv", "TV").replace("wc", "WC")}`;
    return { kind: "edit", plan: next, text: `Ajout dans ${isRoom(where) ? roomWithArticle(where) : "le logement"} : ${label}.${tight ? TIGHT : ""}` };
  }
  return null;

  function finish(name: string, change: Parameters<typeof setRoom>[2], retry: (room: string) => string, label: string): InteriorReply | null {
    if (HOME.test(name.trim())) {
      return done(rooms.reduce((p, r) => setRoom(p, r, change), plan), `${label} dans tout le logement.`, "");
    }
    const room = theRooms(name, retry);
    if (!Array.isArray(room)) return room;
    return done(room.reduce((p, r) => setRoom(p, r, change), plan), `${label} dans ${listOf(room)}.`, "");
  }
}

/** Les pièces séparées par une cloison, deux à deux. */
function pairsOf({ plan, rooms }: OpenUnit): [Room, Room][] {
  return rooms.flatMap((a, i) => rooms.slice(i + 1).flatMap((b): [Room, Room][] => (sectionsBetween(plan, rooms, a, b).length > 0 ? [[a, b]] : [])));
}

/** Les déplacements de cloison qui agrandissent (ou réduisent) une pièce, écrits comme des demandes. */
function movesOf({ shell, plan, rooms }: OpenUnit, room: Room, outwards: boolean): string[] {
  return rooms
    .flatMap((other) => {
      if (other === room) return [];
      const [shared] = sectionsBetween(plan, rooms, room, other).sort((x, y) => lengthOf(y.section) - lengthOf(x.section));
      if (!shared) return [];
      const { vertical, line } = shared.section;
      const from = vertical ? room.center.x : room.center.y;
      const away = Math.sign(line - from) * (outwards ? 1 : -1);
      const [low, high] = wallRange(plan, shell, shared.wallId)!;
      const by = Math.min(50, Math.floor(((away > 0 ? high - line : line - low) * 100 + 0.5) / 5) * 5);
      if (by < 5) return [];
      const [a, b] = [roomWithArticle(room), roomWithArticle(other)];
      return [{ by, text: `Déplace la cloison entre ${a} et ${b} de ${by} cm vers ${outwards ? b : a}` }];
    })
    .sort((x, y) => y.by - x.by)
    .slice(0, 3)
    .map((m) => m.text);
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
  return {
    kind: "edit",
    plan: moveWall(plan, shell, shared.wallId, to),
    text: `La cloison entre ${roomWithArticle(a)} et ${roomWithArticle(b)} est déplacée de ${formatNumber(wanted)} m.`,
  };
}

