import {
  addItem,
  FURNITURE,
  carveRoom,
  cm,
  divideRoom,
  emptyPlan,
  furnish,
  isBearing,
  isTracing,
  itemsIn,
  joinRooms,
  moveWall,
  neighboursOf,
  refitBathroom,
  refitKitchen,
  roomsOf,
  setWallNature,
  shellFor,
  spanOf,
  wallLock,
  wallRange,
  wallsAtWindows,
  within,
  type Interior,
  type Room,
  type RoomKind,
  type Shell,
} from "../interior";
import { formatArea, formatEuros, formatNumber, plural } from "../program/format";
import { TYPOLOGIES, type Typology } from "../program/typology";
import { analyse, fitsCircle, isMainRoom, narrowest, newBlocking, shown, type Dwelling, type Finding } from "./analyse";
import { ruleFor } from "./rules";
import type { DesignSettings } from "./settings";
import { costOf, hasWorks, worksBetween, type Works } from "./works";

/*
 * L'assistant d'optimisation. Il ne fait appel à aucune IA : il essaie des modifications réelles
 * (déplacer une cloison, réunir ou partager des pièces, refaire le plan), écarte celles que les
 * règles du projet interdisent, et mesure ce que les autres apportent et coûtent.
 */

/** Ce que l'on cherche à améliorer. */
export const FOCUSES = ["living", "bedrooms", "storage", "circulation"] as const;
export type Focus = (typeof FOCUSES)[number];
export type Goal =
  /** Changer le nombre de chambres. */
  | { kind: "convert"; typology: Typology }
  /** Améliorer sans changer de type. Sans `focus` : une piste de chaque sorte. */
  | { kind: "optimise"; focus?: Focus }
  | { kind: "kitchen" }
  | { kind: "bathroom" }
  | { kind: "corridor" };

export interface Variant {
  id: string;
  title: string;
  /** Ce que la variante fait, en une phrase. */
  summary: string;
  shell: Shell;
  plan: Interior;
  pros: string[];
  cons: string[];
  /** Ce qu'il faut savoir, sans que ce soit un avantage ni un inconvénient. */
  notes: string[];
  findings: Finding[];
  works: Works;
  /** Avec les prix de l'utilisateur ; `null` s'il manque un prix. */
  cost: number | null;
}

/** Les surfaces qui comptent pour juger un plan, en m². */
export interface Measures {
  living: number;
  bedrooms: number[];
  storage: number;
  circulation: number;
}
const STORAGE: readonly RoomKind[] = ["storage", "dressing", "laundry"];
const total = (rooms: readonly Room[]) => rooms.reduce((sum, r) => sum + r.area, 0);
export function measuresOf(rooms: readonly Room[]): Measures {
  return {
    living: total(rooms.filter((r) => r.kind === "living")),
    bedrooms: rooms.filter((r) => r.kind === "bedroom").map((r) => r.area),
    storage: total(rooms.filter((r) => STORAGE.includes(r.kind))),
    circulation: total(rooms.filter((r) => r.kind === "entrance")),
  };
}

// ─────────────────────────── Déplacer les cloisons ───────────────────────────

/** Largeur en dessous de laquelle une pièce devient difficile à meubler. Repères de dessin. */
const MIN_WIDTH: Partial<Record<RoomKind, number>> = { living: 2.8, bedroom: 2.3, office: 1.8, kitchen: 1.7, bathroom: 1.55, toilet: 0.85, laundry: 0.9 };

interface Search {
  /** Plus c'est grand, mieux c'est. */
  score: (rooms: readonly Room[], plan: Interior) => number;
  /** Ce qu'une pièce peut perdre, en part de sa surface de départ. */
  mayLose: (room: Room) => number;
  /** Le gain en dessous duquel la variante ne vaut pas la peine d'être proposée. */
  worth: number;
  /** Vrai si les circulations peuvent grandir. */
  widens?: boolean;
}

/**
 * Déplace les cloisons une à une, de la plus rentable à la moins rentable, tant que cela améliore
 * le plan et qu'aucune règle du projet n'est enfreinte. Les murs porteurs ne bougent pas.
 */
function shiftWalls(start: Dwelling, settings: DesignSettings, { score, mayLose, worth, widens = false }: Search): Interior | null {
  const { shell } = start;
  const before = new Map(roomsOf(start.plan, shell).map((r) => [r.id, r]));
  const initial = new Map([...before].map(([id, r]) => [id, narrowest(r, start.plan, shell)]));
  const known = new Set(analyse(start, settings, null, true).filter((f) => f.level !== "info").map((f) => f.key));

  const masked = wallsAtWindows(start.plan, shell).length;
  const acceptable = (plan: Interior, rooms: readonly Room[]) =>
    rooms.length === before.size &&
    wallsAtWindows(plan, shell).length <= masked &&
    rooms.every((room) => {
      const old = before.get(room.id);
      if (!old || room.area < old.area * (1 - mayLose(old)) - 0.02) return false;
      if (Math.abs(room.area - old.area) < 0.01) return true;
      if (!widens && room.kind === "entrance" && room.area > old.area + 0.05) return false;
      const width = narrowest(room, plan, shell);
      const wanted = room.kind === "entrance" ? ruleFor(settings, "circulation-width").threshold : (MIN_WIDTH[room.kind] ?? 0.6);
      return width >= Math.min(wanted, initial.get(room.id)!) - 0.005;
    }) &&
    analyse({ shell, plan }, settings, start, true).every((f) => f.level === "info" || known.has(f.key) || f.rule === "facade");

  let plan = start.plan;
  const initially = score([...before.values()], plan);
  let best = initially;
  for (let round = 0; round < 5; round++) {
    const tries = plan.walls.flatMap((wall) => {
      const range = wallRange(plan, shell, wall.id);
      const { line } = spanOf(wall);
      if (!range || wallLock(plan, wall.id)) return [];
      const lines: number[] = [];
      for (let by = 0.1; by <= 1.5 + 1e-6; by += 0.1) lines.push(line - by, line + by);
      return lines
        .filter((l) => l >= range[0] - 1e-6 && l <= range[1] + 1e-6)
        .map((l) => {
          const next = moveWall(plan, shell, wall.id, cm(l));
          const rooms = roomsOf(next, shell);
          // À gain égal, le plus petit déplacement.
          return { next, rooms, value: score(rooms, next) - Math.abs(l - line) * 0.05 };
        });
    });
    const found = tries.sort((a, b) => b.value - a.value).find((t) => t.value <= best + 0.05 || acceptable(t.next, t.rooms));
    if (!found || found.value <= best + 0.05) break;
    plan = found.next;
    best = score(found.rooms, plan);
  }
  return best - initially >= worth ? plan : null;
}

const smallest = (values: readonly number[]) => Math.min(...values, Infinity);
/** Au-delà, agrandir encore une chambre n'apporte plus grand-chose. Repère de conception. */
const COMFORTABLE_BEDROOM = 12;

const searchLiving: Search = {
  score: (rooms) => measuresOf(rooms).living,
  mayLose: (r) => (r.kind === "bedroom" ? 0.25 : r.kind === "entrance" ? 0.4 : r.kind === "bathroom" ? 0.08 : 0.05),
  worth: 1,
};
const searchBedrooms: Search = {
  score: (rooms) => {
    const { bedrooms } = measuresOf(rooms);
    return bedrooms.reduce((sum, b) => sum + Math.min(b, COMFORTABLE_BEDROOM), 0) + 1.5 * Math.min(smallest(bedrooms), COMFORTABLE_BEDROOM);
  },
  mayLose: (r) => (r.kind === "living" ? 0.2 : r.kind === "entrance" ? 0.4 : r.kind === "bedroom" ? 0.2 : 0.05),
  worth: 1,
};
const searchCirculation: Search = {
  score: (rooms) => -measuresOf(rooms).circulation,
  mayLose: (r) => (r.kind === "entrance" ? 0.6 : 0.02),
  worth: 0.5,
};
const searchBathroom: Search = {
  score: (rooms) => Math.min(total(rooms.filter((r) => r.kind === "bathroom")), 8),
  mayLose: (r) => (r.kind === "bedroom" ? 0.12 : r.kind === "living" ? 0.1 : r.kind === "bathroom" ? 0 : 0.3),
  worth: 0.5,
};
const WIDE_CORRIDOR = 1.2;
const searchCorridor = (shell: Shell): Search => ({
  score: (rooms, plan) => {
    const widths = rooms.filter((r) => r.kind === "entrance").map((r) => narrowest(r, plan, shell));
    return widths.length === 0 ? 0 : 10 * Math.min(smallest(widths), WIDE_CORRIDOR) - total(rooms.filter((r) => r.kind === "entrance")) * 0.02;
  },
  mayLose: (r) => (r.kind === "bedroom" || r.kind === "living" ? 0.12 : r.kind === "entrance" ? 0 : 0.12),
  // Dix centimètres.
  worth: 0.95,
  widens: true,
});

// ─────────────────────────── Finitions ───────────────────────────

/** Remet des meubles corrects dans les pièces qui ont changé. Un logement vide reste vide. */
function tidy(plan: Interior, shell: Shell, from: Dwelling): Interior {
  if (from.plan.items.length === 0) return plan;
  const problems = (p: Interior) => analyse({ shell, plan: p }, { rules: {}, prices: { partition: null, removal: null, door: null } }).filter((f) => f.rule === "layout" && f.level === "warning" && f.theme !== "light").length;
  if (problems(plan) === 0) return plan;
  const old = roomsOf(from.plan, from.shell);
  const changed = roomsOf(plan, shell)
    .filter((r) => itemsIn(plan, r).length > 0 && !old.some((o) => o.kind === r.kind && Math.abs(o.area - r.area) < 0.05))
    .map((r) => r.id);
  const again = changed.length > 0 ? furnish(plan, shell, changed) : plan;
  return problems(again) < problems(plan) ? again : plan;
}

/**
 * Remet dans un plan refait les poteaux, les gaines et les murs porteurs de l'ancien : ils ne
 * bougent pas. `null` si un mur porteur ne trouve pas sa place dans le nouveau plan.
 */
function keepStructure(plan: Interior, shell: Shell, from: Interior): Interior | null {
  let next: Interior = { ...plan, fixtures: from.fixtures };
  for (const bearing of from.walls.filter(isBearing)) {
    const b = spanOf(bearing);
    const match = next.walls
      .map((wall) => ({ wall, span: spanOf(wall) }))
      .filter(({ wall, span }) => span.vertical === b.vertical && !isBearing(wall) && Math.abs(span.from - b.from) < 0.4 && Math.abs(span.to - b.to) < 0.4)
      .sort((p, q) => Math.abs(p.span.line - b.line) - Math.abs(q.span.line - b.line))[0];
    if (!match || Math.abs(match.span.line - b.line) > 1.2) return null;
    next = setWallNature(moveWall(next, shell, match.wall.id, b.line), shell, match.wall.id, "bearing", bearing.certainty);
  }
  return next;
}

// ─────────────────────────── Avantages et inconvénients ───────────────────────────

const signed = (from: number, to: number) => `${formatArea(shown(to))}, soit ${formatArea(shown(Math.abs(to - from)))} de ${to > from ? "plus" : "moins"}`;

/** Les différences mesurées entre deux plans, rangées en avantages et inconvénients. */
export function weigh(before: Dwelling, after: Dwelling, settings: DesignSettings): Pick<Variant, "pros" | "cons" | "notes" | "findings" | "works" | "cost"> {
  const pros: string[] = [];
  const cons: string[] = [];
  const notes: string[] = [];
  const [old, now] = [roomsOf(before.plan, before.shell), roomsOf(after.plan, after.shell)];
  const [a, b] = [measuresOf(old), measuresOf(now)];
  const judge = (label: string, from: number, to: number, better: "more" | "less") => {
    if (Math.abs(to - from) < 0.25) return;
    ((to > from) === (better === "more") ? pros : cons).push(`${label} : ${signed(from, to)}`);
  };

  const rooms = b.bedrooms.length - a.bedrooms.length;
  if (rooms !== 0) (rooms > 0 ? pros : cons).push(`${plural(Math.abs(rooms), "chambre")} de ${rooms > 0 ? "plus" : "moins"} : ${b.bedrooms.map((x) => formatArea(shown(x))).join(", ") || "aucune chambre"}`);
  const openKitchen = (list: readonly Room[]) => list.some((r) => r.kind === "living" && r.labels.some((l) => l.kind === "kitchen"));
  const [was, is] = [openKitchen(old), openKitchen(now)];
  if (was === is) judge(is ? "Séjour avec cuisine" : "Séjour", a.living, b.living, "more");
  else {
    const kitchen = now.find((r) => r.kind === "kitchen");
    if (is) pros.push(`Cuisine ouverte : une grande pièce de ${formatArea(shown(b.living))}`);
    else if (kitchen) pros.push(`Cuisine séparée de ${formatArea(shown(kitchen.area))} : les odeurs et le bruit restent à part`);
    if (is) cons.push("Les odeurs et le bruit de la cuisine arrivent dans le séjour");
    else cons.push(`Séjour réduit à ${formatArea(shown(b.living))}${kitchen && !kitchen.openings.some((o) => o.kind !== "entrance") ? ", et cuisine sans fenêtre" : ""}`);
  }
  if (rooms === 0 && a.bedrooms.length > 0) {
    // Les chambres de même identité se comparent une à une.
    for (const r of now.filter((r) => r.kind === "bedroom")) {
      const same = old.find((o) => o.id === r.id && o.kind === "bedroom");
      if (same) judge(r.name, same.area, r.area, "more");
    }
  }
  if (Math.abs(b.storage - a.storage) >= 0.25) {
    (b.storage > a.storage ? pros : cons).push(a.storage < 0.1 ? `Rangements : ${formatArea(shown(b.storage))}, aucun auparavant` : b.storage < 0.1 ? `Plus de pièce de rangement : ${formatArea(shown(a.storage))} auparavant` : `Rangements : ${signed(a.storage, b.storage)}`);
  }
  const wardrobes = (d: Dwelling) => d.plan.items.filter((i) => i.type.startsWith("wardrobe") || i.type === "shelf" || i.type === "dresser").length;
  judge("Circulations", a.circulation, b.circulation, "less");
  const corridor = (list: readonly Room[], d: Dwelling) => smallest(list.filter((r) => r.kind === "entrance").map((r) => narrowest(r, d.plan, d.shell)));
  const [narrow, wide] = [corridor(old, before), corridor(now, after)];
  if (Number.isFinite(narrow) && Number.isFinite(wide) && wide > narrow + 0.05) pros.push(`Couloir plus large : ${formatNumber(cm(wide))} m, au lieu de ${formatNumber(cm(narrow))} m`);
  const diameter = ruleFor(settings, "turning-space").threshold;
  const turns = (list: readonly Room[], d: Dwelling) => list.filter((r) => r.kind === "bathroom").some((r) => fitsCircle(r, d.plan, diameter));
  if (!turns(old, before) && turns(now, after)) pros.push(`Salle de bains : un cercle libre de ${formatNumber(diameter)} m, pour faire demi-tour en fauteuil`);
  const bathrooms = [old, now].map((list) => total(list.filter((r) => r.kind === "bathroom")));
  judge("Salle de bains", bathrooms[0], bathrooms[1], "more");

  const converted = before.shell.typology !== after.shell.typology;
  if (converted && before.shell.envelope === after.shell.envelope) pros.push("Façade et fenêtres inchangées");
  const works = worksBetween(before.plan, after.plan);
  const cost = costOf(works, settings.prices);
  if (!hasWorks(works)) judgeFurniture();
  if (hasWorks(works)) {
    const text = [works.built > 0 && `${formatNumber(works.built)} m de cloison à créer`, works.removed > 0 && `${formatNumber(works.removed)} m à déposer`, works.doorsAdded > 0 && `${plural(works.doorsAdded, "porte")} à poser ou à déplacer`].filter(Boolean).join(", ");
    const amount = cost === null ? "" : ` (${formatEuros(cost)} avec vos prix)`;
    const limited = works.built + works.removed <= 4;
    if (text) (limited ? pros : cons).push(`${limited ? "Travaux limités" : "Travaux"} : ${text}${amount}`);
  } else pros.push("Aucune cloison à déplacer");

  const findings = analyse(after, settings, before);
  const known = new Set(analyse(before, settings).map((f) => f.key));
  // Une ligne par règle : trois chambres trop petites font un seul inconvénient.
  const news = findings.filter((f) => f.level !== "info" && !known.has(f.key));
  for (const first of news.filter((f, i) => f.rule === "layout" || news.findIndex((g) => g.rule === f.rule) === i)) {
    const others = first.rule === "layout" ? 0 : news.filter((f) => f.rule === first.rule).length - 1;
    cons.push(first.message.replace(/\.$/, "") + (others > 0 ? ` (et ${plural(others, "autre point", "autres points")} du même ordre)` : ""));
  }
  if (converted) {
    const people = findings.find((f) => f.rule === "occupancy");
    if (people) notes.push(people.message.replace(/\.$/, ""));
  }
  for (const f of findings) if (f.level === "info" && ["wet-moved", "bearing-opening"].includes(f.rule) && !notes.includes(f.message)) notes.push(f.message.replace(/\.$/, ""));
  return { pros, cons: cons.slice(0, MAX_POINTS), notes, findings, works, cost };

  /** Sans travaux, ce sont les meubles qui font la différence. */
  function judgeFurniture() {
    const [stored, storing] = [wardrobes(before), wardrobes(after)];
    if (storing > stored) pros.push(`${plural(storing - stored, "meuble")} de rangement en plus`);
    const worktop = (d: Dwelling) => d.plan.items.filter((i) => i.type.startsWith("kitchen")).reduce((sum, i) => sum + FURNITURE[i.type].width, 0);
    const [short, long] = [worktop(before), worktop(after)];
    if (Math.abs(long - short) > 0.05) (long > short ? pros : cons).push(`Plan de travail : ${formatNumber(cm(long))} m, au lieu de ${formatNumber(cm(short))} m`);
    const kitchens = [before, after].map((d) => JSON.stringify(d.plan.items.filter((i) => i.type.startsWith("kitchen"))));
    if (Math.abs(long - short) <= 0.05 && kitchens[0] !== kitchens[1]) notes.push(`Plan de travail inchangé : ${formatNumber(cm(long))} m`);
    const island = (d: Dwelling) => d.plan.items.some((i) => i.type === "island");
    if (island(after) && !island(before)) pros.push(`Un îlot de ${formatNumber(FURNITURE.island.width)} × ${formatNumber(FURNITURE.island.depth)} m, pour cuisiner et manger`);
    for (const room of now.filter((r) => r.kind === "bathroom" || r.labels.some((l) => l.kind === "kitchen"))) {
      const free = (d: Dwelling) => room.area - itemsIn(d.plan, room).filter((i) => !FURNITURE[i.type].flat).reduce((sum, i) => sum + FURNITURE[i.type].width * FURNITURE[i.type].depth, 0);
      judge(`Sol libre dans « ${room.name} »`, free(before), free(after), "more");
    }
  }
}

// ─────────────────────────── Propositions ───────────────────────────

interface Idea {
  title: string;
  summary: string;
  shell?: Shell;
  plan: Interior | null | undefined;
}
const MAX_VARIANTS = 4;
/** Au-delà, une liste d'inconvénients ne se lit plus. L'analyse complète reste affichée à côté. */
const MAX_POINTS = 6;

/**
 * Cherche des variantes pour ce logement. Toutes respectent les règles bloquantes du projet ; une
 * liste vide signifie qu'aucune piste ne convient, et l'application le dit.
 */
export function proposeVariants(current: Dwelling, goal: Goal, settings: DesignSettings): Variant[] {
  // Une variante se compare à un état existant complet.
  if (isTracing(current.shell)) return [];
  const ideas = ideasFor(current, goal, settings);
  const variants: Variant[] = [];
  const seen = new Set<string>();
  for (const { title, summary, shell: envelope = current.shell, plan: raw } of ideas) {
    if (!raw || variants.length >= MAX_VARIANTS) continue;
    const plan = tidy(raw, envelope, current);
    const shell = shellFor(envelope, plan);
    const after = { shell, plan };
    if (newBlocking(current, after, settings).length > 0) continue;
    // Deux chemins peuvent mener au même plan.
    const signature = roomsOf(plan, shell).map((r) => `${r.kind}${Math.round(r.area * 2)}`).sort().join() + (goal.kind === "kitchen" || goal.kind === "bathroom" ? JSON.stringify(plan.items) : plan.items.length);
    if (seen.has(signature)) continue;
    const judged = weigh(current, after, settings);
    if (judged.pros.length === 0) continue;
    seen.add(signature);
    variants.push({ id: `v${variants.length + 1}`, title, summary, shell, plan, ...judged });
  }
  return variants;
}

/** Pourquoi rien n'est proposé, et ce que l'on peut faire. */
export function noVariantReason(goal: Goal, { typology, area, survey }: Pick<Shell, "typology" | "area" | "survey">): string {
  if (isTracing({ survey })) return "Terminez d'abord le relevé de ce logement : les variantes se comparent à l'état existant. Quand tout est tracé, cliquez sur « Terminer le relevé ».";
  if (survey && goal.kind === "convert" && goal.typology !== typology)
    return `Aucune transformation simple de ce logement en ${goal.typology} ne respecte les règles bloquantes du projet. Les fenêtres et l'entrée relevées sur votre plan sont conservées. Vous pouvez déplacer les cloisons vous-même.`;
  if (goal.kind === "convert" && goal.typology !== typology)
    return `Aucun plan de ${goal.typology} de ${formatArea(area)} ne respecte les règles bloquantes du projet. Changez plutôt le type et la surface dans le programme, ou assouplissez une règle dans « Règles du projet ».`;
  if (goal.kind === "optimise" && goal.focus === "bedrooms")
    return "Aucun déplacement de cloison n'agrandit nettement les chambres sans réduire trop le séjour ou enfreindre une règle. Une surface plus grande se demande dans le programme.";
  return "Aucune solution nettement meilleure sans enfreindre une règle ni gêner le passage. Vous pouvez déplacer une cloison vous-même sur le plan.";
}

function ideasFor(current: Dwelling, goal: Goal, settings: DesignSettings): Idea[] {
  switch (goal.kind) {
    case "convert":
      return goal.typology === current.shell.typology ? ideasFor(current, { kind: "optimise" }, settings) : conversions(current, goal.typology, settings);
    case "optimise": {
      const all: Record<Focus, () => Idea[]> = {
        living: () => [{ title: "Séjour plus grand", summary: "Les cloisons se déplacent au profit du séjour.", plan: shiftWalls(current, settings, searchLiving) }, ...kitchenDoor(current)],
        bedrooms: () => [{ title: "Chambres plus confortables", summary: "Les cloisons se déplacent au profit des chambres.", plan: shiftWalls(current, settings, searchBedrooms) }],
        storage: () => storageIdeas(current, settings),
        circulation: () => [{ title: "Moins de couloir", summary: "Le couloir est réduit à la largeur utile ; les pièces en profitent.", plan: shiftWalls(current, settings, searchCirculation) }],
      };
      if (goal.focus) return all[goal.focus]();
      const [storage] = storageIdeas(current, settings);
      return [...all.living().slice(0, 1), ...all.bedrooms(), ...(storage ? [storage] : []), ...all.circulation(), ...kitchenDoor(current)];
    }
    case "kitchen":
      return kitchenIdeas(current);
    case "bathroom":
      return bathroomIdeas(current, settings);
    case "corridor":
      return [{ title: "Couloir élargi", summary: "Les cloisons du couloir s'écartent.", plan: shiftWalls(current, settings, searchCorridor(current.shell)) }];
  }
}

/** Ferme la cuisine si elle est ouverte, l'ouvre si elle est fermée. */
function kitchenDoor({ shell, plan }: Dwelling): Idea[] {
  const rooms = roomsOf(plan, shell);
  const living = rooms.find((r) => r.kind === "living");
  if (!living) return [];
  if (living.labels.some((l) => l.kind === "kitchen"))
    return [{ title: "Cuisine séparée", summary: "Une cloison et une porte séparent la cuisine du séjour.", plan: divideRoom(plan, shell, living.id)?.plan }];
  const kitchen = rooms.find((r) => r.kind === "kitchen");
  return kitchen ? [{ title: "Cuisine ouverte", summary: "La cloison entre la cuisine et le séjour disparaît.", plan: joinRooms(plan, shell, kitchen.id, living.id) }] : [];
}

function kitchenIdeas(current: Dwelling): Idea[] {
  const { shell, plan } = current;
  const room = roomsOf(plan, shell).find((r) => r.labels.some((l) => l.kind === "kitchen"));
  if (!room) return [];
  return [
    ...kitchenDoor(current),
    { title: "Contre un autre mur", summary: "Les meubles de cuisine changent de mur, le reste de la pièce suit.", plan: refitKitchen(plan, shell, room, "wall") },
    { title: "Avec un îlot", summary: "Un îlot complète la cuisine et la relie au séjour.", plan: refitKitchen(plan, shell, room, "island") },
  ];
}

function bathroomIdeas(current: Dwelling, settings: DesignSettings): Idea[] {
  const { shell, plan } = current;
  const bathrooms = roomsOf(plan, shell).filter((r) => r.kind === "bathroom");
  if (bathrooms.length === 0) return [];
  const room = bathrooms.reduce((a, b) => (b.area > a.area ? b : a));
  const hasBath = itemsIn(plan, room).some((i) => i.type === "bathtub");
  const wider = shiftWalls(current, settings, searchBathroom);
  const widerRoom = wider && roomsOf(wider, shell).find((r) => r.id === room.id);
  return [
    hasBath
      ? { title: "Douche à la place de la baignoire", summary: "La salle de bains est réorganisée autour d'une douche.", plan: refitBathroom(plan, shell, room, "shower") }
      : { title: "Baignoire à la place de la douche", summary: "La salle de bains est réorganisée autour d'une baignoire.", plan: refitBathroom(plan, shell, room, "bathtub") },
    { title: "Salle de bains agrandie", summary: "Les cloisons voisines reculent, les équipements restent.", plan: wider },
    { title: "Agrandie, avec une douche", summary: "Les cloisons reculent et une douche libère le passage.", plan: wider && widerRoom && refitBathroom(wider, shell, widerRoom, "shower") },
  ];
}

function storageIdeas({ shell, plan }: Dwelling, settings: DesignSettings): Idea[] {
  const rooms = roomsOf(plan, shell);
  const size = (min: number, best: number, max: number) => (piece: Room, rest: Room) => {
    const width = Math.min(piece.bounds.x1 - piece.bounds.x0, piece.bounds.y1 - piece.bounds.y0);
    if (piece.area < min || piece.area > max || width < 0.75 || piece.openings.length > 0) return null;
    return isMainRoom(rest) && shown(rest.area) < ruleFor(settings, rest.kind === "living" ? "living" : "bedroom").threshold ? null : -Math.abs(piece.area - best);
  };
  const ideas: Idea[] = [];
  const corridor = rooms.filter((r) => r.kind === "entrance").reduce<Room | null>((a, b) => (a && a.area >= b.area ? a : b), null);
  if (corridor) ideas.push({ title: "Placard au bout du couloir", summary: "Le fond du couloir devient un rangement fermé.", plan: carveRoom(plan, shell, corridor.id, "storage", size(0.8, 1.6, 3))?.plan });
  const bedroom = rooms.filter((r) => r.kind === "bedroom").reduce<Room | null>((a, b) => (a && a.area >= b.area ? a : b), null);
  if (bedroom) ideas.push({ title: "Dressing dans la grande chambre", summary: `« ${bedroom.name} » reçoit un dressing fermé.`, plan: carveRoom(plan, shell, bedroom.id, "dressing", size(1.8, 2.6, 4.5))?.plan });
  const living = rooms.find((r) => r.kind === "living");
  if (living) ideas.push({ title: "Cellier près du séjour", summary: "Un petit cellier est pris sur le séjour.", plan: carveRoom(plan, shell, living.id, "storage", size(1.5, 2.2, 4))?.plan });

  // Sans travaux : des armoires là où elles tiennent.
  let furnished = plan;
  for (const r of rooms.filter((r) => ["bedroom", "entrance", "living"].includes(r.kind))) {
    const added = addItem(furnished, shell, r.kind === "bedroom" ? "wardrobe" : r.kind === "living" ? "bookshelf" : "shelf", r.id);
    const small = added?.placed ? added : r.kind === "bedroom" ? addItem(furnished, shell, "wardrobe_small", r.id) : null;
    if (small?.placed) furnished = small.plan;
  }
  if (furnished !== plan) ideas.push({ title: "Rangements sans travaux", summary: "Des armoires et des étagères là où elles tiennent sans gêner.", plan: furnished });
  return ideas.map((idea) => {
    if (!idea.plan || plan.items.length === 0) return idea;
    // Un placard sans étagère ne se comprend pas sur le plan.
    const fresh = roomsOf(idea.plan, shell).filter((r) => STORAGE.includes(r.kind) && !rooms.some((o) => o.id === r.id));
    return fresh.length > 0 ? { ...idea, plan: furnish(idea.plan, shell, fresh.map((r) => r.id)) } : idea;
  });
}

const rank = (t: Typology) => TYPOLOGIES.indexOf(t);

/** Changer de type : garder la façade quand c'est possible, sinon refaire le plan. */
function conversions(current: Dwelling, typology: Typology, settings: DesignSettings): Idea[] {
  const { shell, plan } = current;
  const same = shell.as(typology, shell.envelope);
  const redrawn = shell.as(typology);
  const steps = rank(typology) - rank(shell.typology);
  const ideas: Idea[] = [];
  const rooms = roomsOf(plan, shell);

  if (steps === 1) {
    // Une pièce qui a deux fenêtres peut donner deux pièces éclairées.
    const candidates = rooms.filter((r) => isMainRoom(r) && r.openings.filter((o) => o.kind !== "entrance").length > 1).sort((a, b) => b.area - a.area);
    for (const room of candidates) {
      const cut = carveRoom(plan, same, room.id, "bedroom", (piece, rest) => {
        const lit = [piece, rest].every((r) => r.openings.some((o) => o.kind !== "entrance"));
        const enough = piece.area >= Math.min(8, ruleFor(settings, "bedroom").threshold) && Math.min(piece.bounds.x1 - piece.bounds.x0, piece.bounds.y1 - piece.bounds.y0) >= 2.2;
        return lit && enough ? -Math.abs(piece.area - 10) : null;
      });
      if (!cut) continue;
      const fresh = roomsOf(cut.plan, same).filter((r) => r.id === cut.pieceId || r.id === room.id).map((r) => r.id);
      ideas.push({
        title: "Façade conservée",
        summary: `« ${room.name} » est partagé en deux pièces éclairées.`,
        shell: same,
        plan: plan.items.length > 0 ? furnish(cut.plan, same, fresh) : cut.plan,
      });
    }
  }
  if (steps === -1) {
    const living = rooms.find((r) => r.kind === "living");
    const bedrooms = rooms.filter((r) => r.kind === "bedroom");
    const merge = (into: Room, bedroom: Room, title: string, summary: string) => {
      const joined = joinRooms(plan, shell, into.id, bedroom.id);
      if (!joined) return;
      const without = { ...joined, rooms: joined.rooms.filter((l) => !bedroom.labels.some((b) => b.id === l.id)) };
      const room = roomsOf(without, same).find((r) => within(r.cells, into.center));
      ideas.push({ title, summary, shell: same, plan: room && plan.items.length > 0 ? furnish(without, same, [room.id]) : without });
    };
    const beside = living ? neighboursOf(plan, shell, living.id).filter((r) => r.kind === "bedroom") : [];
    if (living && beside[0]) merge(living, beside[0], "Grand séjour", `« ${beside[0].name} » est réunie avec le séjour, sans toucher à la façade.`);
    const pair = bedrooms.flatMap((a) => neighboursOf(plan, shell, a.id).filter((b) => b.kind === "bedroom").map((b) => [a, b] as const))[0];
    if (pair) merge(pair[0], pair[1], "Grande chambre", "Deux chambres voisines n'en font plus qu'une, sans toucher à la façade.");
  }

  // Un plan courant n'a pas la façade d'un logement redessiné : on n'y propose que des transformations.
  const base = shell.survey ? null : keepStructure(emptyPlan(redrawn), redrawn, plan);
  if (base) {
    const furnished = (p: Interior) => (plan.items.length > 0 ? furnish(p, redrawn) : p);
    const start = { shell: redrawn, plan: base };
    ideas.push({ title: "Plan refait, équilibré", summary: `Le plan courant d'un ${typology}, avec sa façade.`, shell: redrawn, plan: furnished(base) });
    const bigger = shiftWalls(start, settings, searchBedrooms);
    if (bigger) ideas.push({ title: "Plan refait, chambres plus grandes", summary: "Le même plan, au profit des chambres.", shell: redrawn, plan: furnished(bigger) });
    const roomy = shiftWalls(start, settings, searchLiving);
    if (roomy) ideas.push({ title: "Plan refait, séjour plus grand", summary: "Le même plan, au profit du séjour.", shell: redrawn, plan: furnished(roomy) });
  }
  return ideas;
}

