import {
  addDoor,
  addItem,
  duplicateItem,
  FIXTURE_LABELS,
  FURNITURE,
  itemsIn,
  moveItem,
  moveWall,
  resettle,
  placeDoors,
  removeDoor,
  removeFixture,
  removeItem,
  removeWallAt,
  roomsBeside,
  roomsOf,
  sectionsBetween,
  setWallNature,
  spanOf,
  turnItem,
  updateDoor,
  wallLock,
  type Interior,
  type Room,
} from "../interior";
import { formatNumber } from "../program";
import { capital, furnitureOf, isFloor, isPaint, movedItems, roomsNamed, roomWithArticle, say, TIGHT, type InteriorReply, type OpenUnit, type Subject } from "./local-interior";
import { normalize } from "./normalize";

/*
 * « Peins-la en vert », « tourne-le », « cette cloison », « c'est trop petit », « encore » : ces phrases
 * parlent de ce que l'on a choisi sur le plan ou, à défaut, de ce que la dernière demande a touché.
 */

/** La place de la pièce dans une demande que l'on peut refaire ailleurs : « peins {pièce} en vert ». */
export const ROOM_SLOT = "{pièce}";

/** La chose désignée, telle qu'elle est sur le plan affiché. */
type Found =
  | { type: "room"; room: Room }
  | { type: "item"; item: Interior["items"][number]; room: Room | undefined }
  | { type: "wall"; id: string; along: number }
  | { type: "door"; id: string }
  | { type: "fixture"; id: string };

export function subjectIn({ plan, rooms, roomId, subject }: OpenUnit): Found | null {
  const about: Subject | null = subject ?? (roomId ? { type: "room", id: roomId } : null);
  if (!about) return null;
  switch (about.type) {
    case "room": {
      const room = rooms.find((r) => r.id === about.id);
      return room ? { type: "room", room } : null;
    }
    case "item": {
      const item = plan.items.find((i) => i.id === about.id);
      return item ? { type: "item", item, room: rooms.find((r) => itemsIn(plan, r).includes(item)) } : null;
    }
    case "wall":
      return plan.walls.some((w) => w.id === about.id) ? about : null;
    case "door":
      return plan.doors.some((d) => d.id === about.id) ? { type: "door", id: about.id } : null;
    case "fixture":
      return plan.fixtures.some((f) => f.id === about.id) ? { type: "fixture", id: about.id } : null;
  }
}

/** La pièce que nomme une phrase, même restée sans effet : « Ferme la cuisine », puis « peins-la ». */
export function roomMentioned(text: string, open: OpenUnit): Subject | null {
  const words = normalize(text).split(/[\s,.!?]+/).filter(Boolean);
  for (let size = Math.min(4, words.length); size > 0; size--)
    for (let i = 0; i + size <= words.length; i++) {
      const found = roomsNamed(words.slice(i, i + size).join(" "), open);
      if (found.length === 1) return { type: "room", id: found[0].id };
    }
  return null;
}

/** « la chambre 1 », « lit double », « cloison » : ce dont on parle, en quelques mots. */
export function nameSubject(open: Pick<OpenUnit, "plan" | "rooms" | "roomId" | "subject">): string | null {
  const found = subjectIn(open as OpenUnit);
  switch (found?.type) {
    case "room":
      return found.room.name;
    case "item":
      return `${FURNITURE[found.item.type].label}${found.room ? `, ${found.room.name.toLowerCase()}` : ""}`;
    case "wall": {
      const sides = sidesOf(open.plan, open.rooms, found.id, found.along);
      return sides ? `Cloison ${sides.map((r) => r.name.toLowerCase()).join(" / ")}` : "Cloison";
    }
    case "door":
      return "Porte";
    case "fixture":
      return FIXTURE_LABELS[open.plan.fixtures.find((f) => f.id === found.id)!.kind];
    default:
      return null;
  }
}

function sidesOf(plan: Interior, rooms: readonly Room[], wallId: string, along: number): [Room, Room] | null {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return null;
  const span = spanOf(wall);
  const [a, b] = roomsBeside(rooms, { span, center: span.vertical ? { x: span.line, y: along } : { x: along, y: span.line } });
  return a && b && a !== b ? [a, b] : null;
}

const ROOM_VERB = /^(?:pein|repein|agrandi|elargi|redui|retreci|divis|coup|partag|scind|vid|meubl|remeubl|amenag|ferm|cloison|ouvr|transform|change|converti|reorganis|repens|visit|montr)/;
/** « Peins-la en vert », et « peins la en vert », comme on l'écrit vite. */
const PRONOUN = /^(?<verb>[a-z]+)(?:-(?:la|le|les|l)(?<rest>(?: .*)?)| (?:la|le|les)(?<quick>(?: (?:en|de|d|vers|dans|par|un peu|encore|plus)\b.*)?))$/;
/** « La peindre en vert », une fois « tu peux » retiré. */
const BEFORE_VERB = /^(?:la|le|les|l) (?<verb>[a-z]+(?:er|ir|re))(?<rest>(?: .*)?)$/;
const POINTED = /^(?<verb>[a-z]+) (?:moi )?(?<what>(?:ce|cet|cette) (?:meuble|objet|element|cloison|mur|porte|poteau|pilier|gaine)|(?:ce|celui|celle|ca)(?:[ -](?:la|ci))?)(?<rest>(?: .*)?)$/;
const AGAIN = /^(?:(?:et|ok|oui|super|parfait)[ ,]+)*(?:encore(?: (?:un peu|une?|plus))*(?: fois)?|continue[rz]?|refai(?:s|re|tes)(?:-le)?|(?:la )?meme chose|pareil|(?:un peu )?plus)$/;
const ELSEWHERE = /^(?:(?:et|ok|oui)[ ,]+)*(?:pareil(?:lement)?|idem|(?:la )?meme chose|fai(?:s|re|tes) (?:pareil|de meme|la meme chose))(?: (?:pour|dans|avec|sur))? (?<room>.+)$/;
const ALSO_ROOM = /^(?:et )?(?<room>(?:la |le |les |l |ma |mon )?[a-z].*?)(?: aussi| egalement)$|^et (?<other>(?:la |le |les |l |dans ).+)$/;
/** « Plutôt en bleu », « vers l'entrée plutôt » : la demande d'avant, corrigée. */
const INSTEAD = /^(?:(?:non|ou|et|mais)[ ,]+)*(?:(?:plutot|finalement|je (?:prefere|prefererais)|je veux plutot|mets(?:-la|-le)? plutot) (?<after>.+)|(?<before>.+) plutot)$/;
const LESS = /^(?:(?:non|un peu|c est trop|beaucoup)[ ,]+)*moins$|^c est trop$/;
const HERE = /^(?<order>.+?) (?:ici|la-dedans|dedans|a cet endroit)$/;
const SIZE = /^(?:(?:c est|elle est|il est|ca fait|je (?:la|le) trouve|la piece est|encore|un peu|beaucoup|vraiment|nettement) )*(?<way>trop (?:petit|etroit|grand|large)|plus (?:grand|petit|large))e?s?$/;

const SHOW_ME = "De quoi parlez-vous ? Cliquez dessus sur le plan, puis redites-le-moi.";

/** La demande d'avant, avec ce que l'utilisateur corrige : `null` si cela ne s'y applique pas. */
function corrected(again: string, change: string): string | null {
  const resizes = /^(?:agrandi|elargi|redui|retreci)/.test(again);
  const slides = resizes || again.startsWith("deplace-l");
  const toward = /^(?:vers|du cote (?:de|du)|sur) (?<room>.+)$/.exec(change)?.groups?.room;
  if (toward && slides) return again.includes(" vers ") ? again.replace(/ vers .+$/, ` vers ${toward}`) : `${again} vers ${toward}`;
  const amount = /^(?:de )?(?<n>\d+(?:\.\d+)?) ?(?<unit>m2|cm|m)$/.exec(change)?.groups;
  if (amount && slides) {
    const by = ` de ${amount.n} ${amount.unit}`;
    if (amount.unit === "m2" && !resizes) return null;
    const [start, end = ""] = again.replace(/ de \d+(?:\.\d+)? ?(?:m2|cm|m)\b/, "").split(" vers ");
    return `${start}${by}${end && ` vers ${end}`}`;
  }
  const words = change.replace(/^(?:en|du|de la|un|une) /, "");
  if (/^peins /.test(again)) return isPaint(words) ? again.replace(/ en .+$/, ` en ${words}`) : null;
  if (/^met/.test(again)) return isFloor(words) ? `mets du ${words} dans ${ROOM_SLOT}` : null;
  if (/^ajoute /.test(again)) {
    const count = /^\d+$/.exec(change)?.[0];
    if (count) return again.replace(/^ajoute \S+/, `ajoute ${count}`);
    const item = /^(?<count>\d+|une?|des) (?<what>.+)$/.exec(change)?.groups;
    return item && furnitureOf(item.what) ? `ajoute ${item.count} ${item.what} dans ${ROOM_SLOT}` : null;
  }
  return null;
}

/** Une phrase qui ne se comprend qu'avec ce que l'on a choisi, ou `null`. `read` lit une phrase complète. */
export function interpretReference(sentence: string, open: OpenUnit, read: (sentence: string, where?: OpenUnit) => InteriorReply | null): InteriorReply | null {
  const found = subjectIn(open);
  const room = found?.type === "room" ? found.room : found?.type === "item" ? (found.room ?? null) : null;
  const name = (r: Room) => normalize(roomWithArticle(r));
  const again = open.again ?? null;

  const redo = (said: string, where: OpenUnit = open) => interpretReference(said, where, read) ?? read(said, where);

  // ─── Encore, moins, plutôt autrement ───
  if (AGAIN.test(sentence)) {
    if (!again) return null;
    if (again.includes(ROOM_SLOT)) return room ? read(again.replace(ROOM_SLOT, name(room))) : say("Dans quelle pièce ?", open.rooms.slice(0, 4).map((r) => capital(again.replace(ROOM_SLOT, roomWithArticle(r)))));
    return redo(again);
  }
  if (LESS.test(sentence) && room && again && /^(?:agrandi|redui)/.test(again)) {
    return read(`${again.startsWith("a") ? "reduis" : "agrandis"} ${name(room)} de 20 cm${/ vers .+$/.exec(again)?.[0] ?? ""}`);
  }
  const instead = INSTEAD.exec(sentence)?.groups;
  if (instead && again && open.before) {
    const before: OpenUnit = { ...open, plan: open.before, rooms: roomsOf(open.before, open.shell), before: null };
    const change = instead.after ?? instead.before;
    const other = again.includes(ROOM_SLOT) ? roomsNamed(change.replace(/^dans /, ""), before) : [];
    const said = other.length === 1 ? again.replace(ROOM_SLOT, name(other[0])) : corrected(again, change)?.replace(ROOM_SLOT, room ? name(room) : ROOM_SLOT);
    const reply = said && !said.includes(ROOM_SLOT) ? redo(said, before) : null;
    if (reply) return reply.kind === "edit" ? { ...reply, base: open.before } : reply;
  }

  // ─── Pareil ailleurs, et aussi ───
  const where = ELSEWHERE.exec(sentence)?.groups?.room ?? (ALSO_ROOM.exec(sentence)?.groups?.room || ALSO_ROOM.exec(sentence)?.groups?.other);
  if (where && again?.includes(ROOM_SLOT)) {
    const target = where.replace(/^dans /, "");
    if (roomsNamed(target, open).length > 0) return read(again.replace(ROOM_SLOT, target));
  }

  const also = /^(?:et |ajoute aussi )(?<count>\d+|une?|des) (?<what>.+?)(?: aussi| egalement| en plus)?$/.exec(sentence)?.groups;
  if (also && room && again?.startsWith("ajoute ") && furnitureOf(also.what)) return read(`ajoute ${also.count} ${also.what} dans ${name(room)}`);
  const here = HERE.exec(sentence)?.groups?.order;
  if (here) return room ? read(`${here} dans ${name(room)}`) : say("Dans quelle pièce ?", open.rooms.slice(0, 4).map((r) => `${capital(here)} dans ${roomWithArticle(r)}`));
  if (/^(?:ajoute|perce|cree|met|pose)\w* une porte$/.test(sentence)) {
    if (found?.type === "wall") return changeWall(found, "perce", "", open);
    return say("Dans quelle cloison ? Vous pouvez aussi la choisir sur le plan.", closedPairs(open).slice(0, 4).map(([a, b]) => `Ajoute une porte entre ${roomWithArticle(a)} et ${roomWithArticle(b)}`));
  }

  // ─── Trop petit, plus grand ───
  const size = SIZE.exec(sentence)?.groups?.way;
  if (size) {
    const larger = /petit|etroit/.test(size) === size.startsWith("trop");
    return room ? read(`${larger ? "agrandis" : "reduis"} ${name(room)}`) : say("De quelle pièce parlez-vous ?", open.rooms.slice(0, 4).map((r) => capital(`${larger ? "agrandis" : "réduis"} ${roomWithArticle(r)}`)));
  }

  // ─── « -la », « cette cloison » ───
  const pointed = PRONOUN.exec(sentence)?.groups ?? BEFORE_VERB.exec(sentence)?.groups ?? POINTED.exec(sentence)?.groups;
  if (!pointed) return null;
  const { verb } = pointed;
  const rest = (pointed.rest ?? pointed.quick ?? "").trim().replace(/^(?:(?:un peu|encore|plus) ?)+$/, "");
  const what = pointed.what ?? "";
  if (/^(?:enregistr|sauvegard|annul|export|telecharg|accept|refus|valid|fai|defai|dis|dit|montr|promen|donn|propos|emmen|parl|regard)/.test(verb) && !what) return null;
  // « Transforme ce T2 en T3 » parle du logement entier : les autres règles s'en chargent.
  if (/^(?:logements|t[1-5]|plan|batiment|etage|niveaux)\b/.test(what) || /^(?:(?:ce|cet|cette) )?(?:logements|t[1-5]|plan)\b/.test(rest)) return null;
  if (!found) return say(SHOW_ME);
  // Le mot employé doit convenir à ce qui est choisi : « cette porte » ne désigne pas un lit.
  const kinds: [RegExp, Found["type"][]][] = [[/meuble|objet/, ["item"]], [/cloison|mur/, ["wall"]], [/porte/, ["door"]], [/poteau|pilier|gaine/, ["fixture"]]];
  const expected = kinds.find(([word]) => word.test(what))?.[1];
  if (expected && !expected.includes(found.type)) return say(SHOW_ME);

  if (room && (found.type === "room" || ROOM_VERB.test(verb)) && !(found.type === "item" && /^(?:change|transform)/.test(verb))) {
    if (/^(?:supprim|enlev|retir|ot|abat|cass)/.test(verb)) {
      const walls = open.rooms.filter((r) => r !== room && sectionsBetween(open.plan, open.rooms, room, r).length > 0);
      return say(`Une pièce disparaît quand on retire l'une de ses cloisons. Avec quelle pièce réunir ${roomWithArticle(room)} ?`, walls.slice(0, 4).map((r) => `Réunis ${roomWithArticle(room)} et ${roomWithArticle(r)}`));
    }
    if (/^(?:remplac|echang)/.test(verb) && /^par /.test(rest)) return read(`transforme ${name(room)} en ${rest.replace(/^par (?:une? )?/, "")}`);
    return read(`${verb} ${name(room)}${rest ? ` ${rest}` : ""}`);
  }
  switch (found.type) {
    case "item":
      return changeItem(found, verb, rest, open);
    case "wall":
      return changeWall(found, verb, rest, open);
    case "door":
      return changeDoor(found.id, verb, rest, open);
    case "fixture":
      return /^(?:supprim|enlev|retir|ot)/.test(verb) && !rest
        ? { kind: "edit", plan: removeFixture(open.plan, found.id), text: `${capital(FIXTURE_LABELS[open.plan.fixtures.find((f) => f.id === found.id)!.kind].toLowerCase())} : retiré du plan.` }
        : null;
    default:
      return null;
  }
}

/** Les pièces voisines qu'aucune porte ne relie. */
function closedPairs({ plan, rooms }: OpenUnit): [Room, Room][] {
  const linked = placeDoors(plan).map((d) => roomsBeside(rooms, d));
  return rooms.flatMap((a, i) =>
    rooms.slice(i + 1).flatMap((b): [Room, Room][] => (sectionsBetween(plan, rooms, a, b).length > 0 && !linked.some((l) => l.includes(a) && l.includes(b)) ? [[a, b]] : [])),
  );
}

const REMOVES = /^(?:supprim|enlev|retir|ot|vir|jet)/;
const AMOUNT = "(?:de )?(?<n>\\d+(?:\\.\\d+)?) ?(?<unit>cm|centimetres?|m|metres?)";
const DIRECTION = "(?:(?:vers|a|sur) )?(?:(?:la|le|l) )?(?<to>gauche|droite|haut|bas)";
const metres = (n: string, unit: string) => Number(n) / (unit.startsWith("c") ? 100 : 1);

/** Le meuble choisi : le tourner, l'enlever, le remplacer, le changer de pièce ou le pousser. */
function changeItem({ item, room }: Extract<Found, { type: "item" }>, verb: string, rest: string, { plan, shell, rooms, ...open }: OpenUnit): InteriorReply | null {
  const { label } = FURNITURE[item.type];
  const edit = (next: Interior, text: string, about: Subject | null = { type: "item", id: item.id }, again: string | null = null): InteriorReply =>
    next === plan ? say("Il n'y a pas la place.") : { kind: "edit", plan: next, text, about, again };
  if (REMOVES.test(verb) && !rest) return edit(removeItem(plan, item.id), `${label} : retiré.`, null);
  if (/^(?:tourn|pivot|retourn)/.test(verb)) {
    if (rest && !/^(?:d un quart de tour|de 90 ?(?:degres?|°)?|encore|un peu)$/.test(rest)) return null;
    return edit(turnItem(plan, shell, item.id), `${label} : tourné d'un quart de tour.`, undefined, "tourne-le");
  }
  if (/^(?:dupli|copi|doubl)/.test(verb) && !rest) {
    const copy = duplicateItem(plan, shell, item.id);
    return copy ? edit(copy.plan, `${label} : copié.`, { type: "item", id: copy.itemId }) : say("Ce logement contient déjà beaucoup de meubles.");
  }
  const swap = /^(?:par|contre|en) (?<next>.+)$/.exec(rest)?.groups;
  if (/^(?:remplac|echang|chang|transform|met)/.test(verb) && swap) {
    const type = furnitureOf(swap.next);
    if (!type) return null;
    const added = addItem(removeItem(plan, item.id), shell, type, room?.id);
    return added && edit(added.plan, `Échange fait : ${label.toLowerCase()} → ${FURNITURE[type].label.toLowerCase()}.${added.placed ? "" : TIGHT}`, { type: "item", id: added.itemId });
  }
  if (!/^(?:deplac|boug|pouss|met|plac|decal|avanc|recul)/.test(verb)) return null;
  const push = new RegExp(`^(?:${AMOUNT} ${DIRECTION}|${DIRECTION.replace("<to>", "<side>")} ${AMOUNT.replace("<n>", "<by>").replace("<unit>", "<of>")}|${DIRECTION.replace("<to>", "<only>")})$`).exec(rest)?.groups;
  if (push) {
    const to = push.to ?? push.side ?? push.only;
    const by = push.to ? metres(push.n, push.unit) : push.side ? metres(push.by, push.of) : 0.5;
    const [dx, dy] = { gauche: [-1, 0], droite: [1, 0], haut: [0, -1], bas: [0, 1] }[to]!;
    return edit(moveItem(plan, shell, item.id, { x: item.x + dx * by, y: item.y + dy * by }, false), `${label} : déplacé de ${formatNumber(by)} m vers ${to === "haut" || to === "bas" ? "le" : "la"} ${to}.`, undefined, `deplace-le ${rest}`);
  }
  const target = /^(?:dans|a cote dans|vers) (?<room>.+)$/.exec(rest)?.groups?.room;
  if (target) {
    const named = roomsNamed(target, { plan, shell, rooms, ...open });
    if (named.length === 0) return null;
    if (named.length > 1) return say("Dans quelle pièce ?", named.slice(0, 4).map((r) => `Mets-le dans ${roomWithArticle(r)}`));
    const added = addItem(removeItem(plan, item.id), shell, item.type, named[0].id);
    return added && edit(added.plan, `${label} : déplacé dans ${roomWithArticle(named[0])}.${added.placed ? "" : TIGHT}`, { type: "item", id: added.itemId });
  }
  return rest ? null : say("Faites-le glisser sur le plan, ou dites-moi où : « Déplace-le de 50 cm vers la droite », « Mets-le dans la chambre 2 ».");
}

const LOCKED = "Ce mur est porteur, ou en soutient un : il ne se déplace pas et ne se supprime pas. S'il est mal renseigné, changez d'abord sa nature sur le plan.";

/** La cloison choisie : la retirer, la pousser, y percer une porte. */
function changeWall({ id, along }: Extract<Found, { type: "wall" }>, verb: string, rest: string, { plan, shell, rooms }: OpenUnit): InteriorReply | null {
  const wall = plan.walls.find((w) => w.id === id)!;
  const span = spanOf(wall);
  const sides = sidesOf(plan, rooms, id, along);
  const between = sides ? `entre ${roomWithArticle(sides[0])} et ${roomWithArticle(sides[1])}` : "choisie";
  if (/^(?:supprim|enlev|retir|ot|abat|cass|demoli)/.test(verb) && !rest) {
    if (wallLock(plan, id)) return say(LOCKED);
    return { kind: "edit", plan: removeWallAt(plan, id, along), text: `La cloison ${between} est supprimée.`, about: null };
  }
  if (/^(?:perc|ouvr)/.test(verb) && (!rest || /^(?:d une porte|avec une porte)$/.test(rest))) {
    const added = addDoor(plan, id, along);
    return added ? { kind: "edit", plan: added.plan, text: `Une porte est ajoutée dans la cloison ${between}.`, about: { type: "door", id: added.doorId } } : say("Il n'y a pas la place pour une porte à cet endroit.");
  }
  if (!/^(?:deplac|boug|pouss|decal|recul|avanc)/.test(verb)) return null;
  if (wallLock(plan, id)) return say(LOCKED);
  const push = new RegExp(`^(?:${AMOUNT}(?: (?:vers|cote) (?<to>.+))?|(?:vers|cote) (?<only>.+?)(?: ${AMOUNT.replace("<n>", "<by>").replace("<unit>", "<of>")})?)$`).exec(rest)?.groups;
  if (!push) return say("De combien, et de quel côté ? Vous pouvez aussi la faire glisser sur le plan.", sides ? sides.map((r) => `Déplace-la de 30 cm vers ${roomWithArticle(r)}`) : []);
  const toward = push.to ?? push.only;
  const by = push.n ? metres(push.n, push.unit) : push.by ? metres(push.by, push.of) : 0.3;
  if (!toward) return say("De quel côté ?", sides ? sides.map((r) => `Déplace-la de ${push.n} ${push.unit} vers ${roomWithArticle(r)}`) : []);
  const word = toward.replace(/^(?:la|le|l) /, "");
  const direct = span.vertical ? { gauche: -1, droite: 1 }[word] : { haut: -1, bas: 1 }[word];
  const target = direct ? null : roomsNamed(toward, { plan, shell, rooms } as OpenUnit).find((r) => sides?.includes(r));
  if (!direct && !target) return null;
  const sign = direct ?? Math.sign((span.vertical ? target!.center.x : target!.center.y) - span.line);
  const next = resettle(plan, moveWall(plan, shell, id, span.line + sign * by), shell);
  const moved = Math.abs(spanOf(next.walls.find((w) => w.id === id)!).line - span.line);
  if (moved < 0.02) return say("Cette cloison ne peut pas bouger de ce côté.");
  return { kind: "edit", plan: next, text: `La cloison ${between} est déplacée de ${formatNumber(Math.round(moved * 100) / 100)} m${moved < by - 0.02 ? ", le maximum possible de ce côté" : ""}.${movedItems(plan, next)}`, about: { type: "wall", id, along }, again: `deplace-la ${rest}` };
}

function changeDoor(id: string, verb: string, rest: string, { plan }: OpenUnit): InteriorReply | null {
  if (REMOVES.test(verb) && !rest) return { kind: "edit", plan: removeDoor(plan, id), text: "La porte est supprimée.", about: null };
  const sliding = /^(?:rend|met|pass|transform|chang|fai)/.test(verb) ? /^(?:en )?(?:porte )?(?<kind>coulissante?|battante?)$/.exec(rest)?.groups?.kind : undefined;
  if (!sliding) return null;
  const kind = sliding.startsWith("c") ? "sliding" : "hinged";
  return { kind: "edit", plan: updateDoor(plan, id, { kind }), text: `La porte devient ${kind === "sliding" ? "coulissante" : "battante"}.`, about: { type: "door", id } };
}

/** Le mur choisi est porteur : ce que l'utilisateur sait du bâtiment. */
export function wallNature(sentence: string, open: OpenUnit): InteriorReply | null {
  const found = subjectIn(open);
  const said = /^(?:c est |ce mur est |cette cloison est |elle est |il est )(?:un mur |une cloison )?porteu(?:r|se)$/.test(sentence);
  if (!said || found?.type !== "wall") return null;
  return { kind: "edit", plan: setWallNature(open.plan, open.shell, found.id, "bearing"), text: "Ce mur est indiqué comme porteur, sur toute sa longueur : il ne sera plus déplacé ni supprimé.", about: { type: "wall", id: found.id, along: found.along } };
}
