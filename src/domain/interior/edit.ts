import { FURNITURE } from "./catalogue";
import { Furnisher, furnish } from "./furnish";
import {
  TOUCH,
  clamp,
  cm,
  fixtureArea,
  freeId,
  isBearing,
  itemArea,
  junctions,
  lengthOf,
  overlaps,
  placeDoors,
  pointOn,
  reshape,
  sectionsOf,
  solidsOf,
  spanOf,
  voidsOf,
  wallArea,
  wallOf,
  type Area,
  type Point,
  type Span,
} from "./geometry";
import { reachableRooms, roomAt, roomsOf, within, type Room } from "./rooms";
import type { Certainty, Door, Fixture, FixtureKind, FurnitureType, Interior, Item, RoomKind, RoomLabel, Rotation, Wall } from "./schema";
import { openingFront, windowsOf, type Shell } from "./shell";

/*
 * Les gestes de l'éditeur. Chacun reçoit un plan et en renvoie un nouveau, sans rien enregistrer.
 * `null` signifie que le geste est impossible à cet endroit.
 */

type Size = Pick<Shell, "width" | "depth">;
/** Distance d'accrochage aux murs et aux cloisons. */
const SNAP = 0.15;
const MIN_WALL = 0.3;
/** Écart minimal entre deux cloisons parallèles. */
const MIN_GAP = 0.6;

const near = (a: number, b: number) => Math.abs(a - b) <= TOUCH;
const limitOf = (shell: Size, vertical: boolean) => (vertical ? shell.width : shell.depth);
const reachOf = (shell: Size, vertical: boolean) => (vertical ? shell.depth : shell.width);
/** Longueur nécessaire aux portes d'une cloison. */
const doorRoom = (plan: Interior, wallId: string) =>
  plan.doors.filter((d) => d.wallId === wallId).reduce((sum, d) => sum + d.width + 0.12, 0);

// ─────────────────────────── Cloisons ───────────────────────────

/**
 * Ce qui empêche de déplacer ou de supprimer un mur : il est porteur, ou un mur porteur s'appuie
 * dessus. Pour corriger une erreur, on change d'abord sa nature (`setWallNature`).
 */
export function wallLock(plan: Pick<Interior, "walls">, wallId: string): "bearing" | "support" | null {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return null;
  if (isBearing(wall)) return "bearing";
  const span = spanOf(wall);
  const supports = plan.walls.some((other) => {
    if (!isBearing(other)) return false;
    const o = spanOf(other);
    return o.vertical !== span.vertical && o.line >= span.from - TOUCH && o.line <= span.to + TOUCH && (near(o.from, span.line) || near(o.to, span.line));
  });
  return supports ? "support" : null;
}

/** Jusqu'où une cloison peut être déplacée sans en croiser une autre. Un mur porteur ne bouge pas. */
export function wallRange(plan: Interior, shell: Size, wallId: string): [number, number] | null {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return null;
  const span = spanOf(wall);
  if (wallLock(plan, wallId)) return [span.line, span.line];
  let [low, high] = [MIN_GAP, limitOf(shell, span.vertical) - MIN_GAP];
  const above = (v: number) => (low = Math.max(low, v));
  const below = (v: number) => (high = Math.min(high, v));
  const doors = placeDoors(plan);

  // Les limites d'un logement redessiné arrêtent une cloison comme le ferait un mur.
  for (const v of voidsOf(plan)) {
    const [a, b, from, to] = span.vertical ? [v.x0, v.x1, v.y0, v.y1] : [v.y0, v.y1, v.x0, v.x1];
    if (to <= span.from + TOUCH || from >= span.to - TOUCH) continue;
    if (b < span.line + TOUCH) above(b + MIN_GAP);
    else if (a > span.line - TOUCH) below(a - MIN_GAP);
  }
  for (const other of plan.walls) {
    if (other.id === wall.id) continue;
    const o = spanOf(other);
    if (o.vertical === span.vertical) {
      if (o.to <= span.from + TOUCH || o.from >= span.to - TOUCH) continue;
      if (o.line < span.line - TOUCH) above(o.line + MIN_GAP);
      else if (o.line > span.line + TOUCH) below(o.line - MIN_GAP);
      continue;
    }
    if (o.line < span.from - TOUCH || o.line > span.to + TOUCH) continue;
    const needed = Math.max(MIN_WALL, doorRoom(plan, other.id));
    if (near(o.to, span.line)) above(o.from + needed);
    else if (near(o.from, span.line)) below(o.to - needed);
    else if (o.from < span.line && span.line < o.to) {
      if (near(o.line, span.from) || near(o.line, span.to)) {
        above(o.from);
        below(o.to);
      }
      // Ne pas venir s'arrêter dans le passage d'une porte.
      for (const door of doors.filter((d) => d.wall.id === other.id)) {
        if (door.to <= span.line + TOUCH) above(door.to + 0.05);
        else if (door.from >= span.line - TOUCH) below(door.from - 0.05);
      }
    }
  }
  return [Math.min(low, span.line), Math.max(high, span.line)];
}

/** Garde chaque porte à sa place sur le plan quand le début de sa cloison bouge. */
function keepDoors(plan: Interior, walls: Wall[]): Door[] {
  return plan.doors.map((door) => {
    const before = plan.walls.find((w) => w.id === door.wallId);
    const after = walls.find((w) => w.id === door.wallId);
    if (!before || !after) return door;
    const [a, b] = [spanOf(before), spanOf(after)];
    const half = door.width / 2 + 0.03;
    return { ...door, at: cm(clamp(door.at + a.from - b.from, half, Math.max(half, lengthOf(b) - half))) };
  });
}

/** Un meuble ne sort jamais du logement. */
function keepInside(shell: Size, item: Omit<Item, "id">): Point {
  const a = itemArea(item);
  return {
    x: cm(item.x + Math.max(0, -a.x0) - Math.max(0, a.x1 - shell.width)),
    y: cm(item.y + Math.max(0, -a.y0) - Math.max(0, a.y1 - shell.depth)),
  };
}

/** Déplace une cloison ; celles qui s'y raccordent s'allongent ou raccourcissent avec elle. */
export function moveWall(plan: Interior, shell: Size, wallId: string, line: number): Interior {
  const range = wallRange(plan, shell, wallId);
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall || !range) return plan;
  const span = spanOf(wall);
  const target = cm(clamp(line, ...range));
  if (near(target, span.line)) return plan;

  const walls = plan.walls.map((other) => {
    if (other.id === wall.id) return reshape(wall, { ...span, line: target });
    const o = spanOf(other);
    if (o.vertical === span.vertical || o.line < span.from - TOUCH || o.line > span.to + TOUCH) return other;
    if (near(o.to, span.line)) return reshape(other, { ...o, to: target });
    if (near(o.from, span.line)) return reshape(other, { ...o, from: target });
    return other;
  });

  // La cloison pousse les meubles qu'elle rencontre.
  const area = wallArea(walls.find((w) => w.id === wall.id)!);
  const forward = target > span.line;
  const items = plan.items.map((item) => {
    const a = itemArea(item);
    const swept: Area = span.vertical
      ? { ...area, x0: Math.min(area.x0, span.line), x1: Math.max(area.x1, span.line) }
      : { ...area, y0: Math.min(area.y0, span.line), y1: Math.max(area.y1, span.line) };
    const ahead = span.vertical ? (forward ? item.x > span.line : item.x < span.line) : forward ? item.y > span.line : item.y < span.line;
    if (!ahead || !overlaps(a, swept, 0.005)) return item;
    const by = span.vertical
      ? { x: forward ? area.x1 - a.x0 : area.x0 - a.x1, y: 0 }
      : { x: 0, y: forward ? area.y1 - a.y0 : area.y0 - a.y1 };
    return { ...item, ...keepInside(shell, { ...item, x: item.x + by.x, y: item.y + by.y }) };
  });
  // De même pour le nom d'une pièce, qui doit rester du bon côté.
  const rooms = plan.rooms.map((r) => {
    const [value, across] = span.vertical ? [r.x, r.y] : [r.y, r.x];
    if (across < span.from || across > span.to) return r;
    const crossed = forward ? value > span.line && value < target + 0.2 : value < span.line && value > target - 0.2;
    if (!crossed) return r;
    const moved = cm(clamp(target + (forward ? 0.3 : -0.3), 0.1, limitOf(shell, span.vertical) - 0.1));
    return span.vertical ? { ...r, x: moved } : { ...r, y: moved };
  });
  return { ...plan, walls, doors: keepDoors(plan, walls), items, rooms };
}

/** Les lignes sur lesquelles une cloison peut s'arrêter : les murs et les cloisons perpendiculaires. */
function stops(plan: Interior, shell: Size, vertical: boolean, line: number, except?: string): number[] {
  const crossing = plan.walls.flatMap((w) => {
    const o = spanOf(w);
    return w.id !== except && o.vertical !== vertical && o.from - TOUCH <= line && line <= o.to + TOUCH ? [o.line] : [];
  });
  const outline = voidsOf(plan).flatMap((v) => {
    const [a, b, from, to] = vertical ? [v.y0, v.y1, v.x0, v.x1] : [v.x0, v.x1, v.y0, v.y1];
    return line > from - TOUCH && line < to + TOUCH ? [a, b] : [];
  });
  return [0, reachOf(shell, vertical), ...outline, ...crossing];
}
const snapTo = (value: number, targets: readonly number[], reach = SNAP) => {
  const best = targets.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a), Infinity);
  return Math.abs(best - value) <= reach ? best : value;
};

/** Allonge ou raccourcit une cloison par l'une de ses extrémités. */
export function resizeWall(plan: Interior, shell: Size, wallId: string, end: "from" | "to", value: number): Interior {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall || isBearing(wall)) return plan;
  const span = spanOf(wall);
  const needed = Math.max(MIN_WALL, doorRoom(plan, wallId));
  const wanted = snapTo(value, stops(plan, shell, span.vertical, span.line, wallId));
  const next = end === "from" ? { ...span, from: clamp(wanted, 0, span.to - needed) } : { ...span, to: clamp(wanted, span.from + needed, reachOf(shell, span.vertical)) };
  if (overlapsParallel(plan, next, wallId)) return plan;
  const walls = plan.walls.map((w) => (w.id === wallId ? reshape(w, next) : w));
  return { ...plan, walls, doors: keepDoors(plan, walls) };
}

const overlapsParallel = (plan: Interior, span: Span, except?: string) =>
  plan.walls.some((w) => {
    const o = spanOf(w);
    return w.id !== except && o.vertical === span.vertical && Math.abs(o.line - span.line) < 0.2 && o.from < span.to - TOUCH && o.to > span.from + TOUCH;
  });

/**
 * Aligne un tracé à main levée sur les murs existants. Sert aussi d'aperçu pendant le dessin.
 * `fine` : on suit un plan importé, à qui l'alignement ne doit pas se substituer.
 */
export function snapSpan(plan: Interior, shell: Size, a: Point, b: Point, fine = false): Span {
  const vertical = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
  const limit = limitOf(shell, vertical);
  const ends = plan.walls.flatMap((w) => {
    const o = spanOf(w);
    return o.vertical === vertical ? [o.line] : [o.from, o.to];
  });
  const line = cm(clamp(snapTo(vertical ? a.x : a.y, ends, fine ? 0.04 : 0.12), 0.2, limit - 0.2));
  const [p, q] = vertical ? [a.y, b.y] : [a.x, b.x];
  const targets = stops(plan, shell, vertical, line);
  const reach = reachOf(shell, vertical);
  const place = (v: number) => cm(clamp(snapTo(v, targets, fine ? 0.15 : 0.3), 0, reach));
  const [from, to] = [place(Math.min(p, q)), place(Math.max(p, q))];
  return { vertical, line, from, to };
}

export function drawWall(plan: Interior, span: Span): { plan: Interior; wallId: string } | null {
  if (lengthOf(span) < MIN_WALL || overlapsParallel(plan, span) || plan.walls.length >= 60) return null;
  const id = freeId("w", plan.walls);
  return { plan: { ...plan, walls: [...plan.walls, wallOf(id, span)] }, wallId: id };
}

/** Retire une partie de cloison ; ce qui reste de part et d'autre garde ses portes. */
function cutOut(plan: Interior, wallId: string, from: number, to: number): Interior {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall) return plan;
  const span = spanOf(wall);
  const parts = [
    { ...span, to: from },
    { ...span, from: to },
  ].filter((s) => lengthOf(s) > TOUCH);
  const others = plan.walls.filter((w) => w.id !== wallId);
  const added = parts.map((s, i) => reshape({ ...wall, id: i === 0 ? wallId : freeId("w", [...others, wall]) }, s));
  const doors = placeDoors(plan).flatMap(({ door, from: a, to: b }) => {
    if (door.wallId !== wallId) return [door];
    const index = parts.findIndex((s) => a >= s.from - TOUCH && b <= s.to + TOUCH);
    return index < 0 ? [] : [{ ...door, wallId: added[index].id, at: cm((a + b) / 2 - parts[index].from) }];
  });
  return { ...plan, walls: [...others, ...added], doors };
}

/** Supprime la portion de cloison située à cet endroit, entre deux jonctions. Un mur porteur reste en place. */
export function removeWallAt(plan: Interior, wallId: string, along: number): Interior {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall || isBearing(wall)) return plan;
  const sections = sectionsOf(plan.walls, wall);
  const section = sections.find((s) => along >= s.from && along <= s.to) ?? sections[0];
  return cutOut(plan, wallId, section.from, section.to);
}

/** Les portions de cloison qui séparent deux pièces. */
export function sectionsBetween(plan: Interior, rooms: readonly Room[], a: Room, b: Room) {
  return plan.walls.flatMap((wall) =>
    sectionsOf(plan.walls, wall).flatMap((section) => {
      const middle = pointOn(section, (section.from + section.to) / 2);
      const side = (d: number) => roomAt(rooms, section.vertical ? { x: middle.x + d, y: middle.y } : { x: middle.x, y: middle.y + d });
      const [p, q] = [side(-0.05), side(0.05)];
      return (p === a && q === b) || (p === b && q === a) ? [{ wallId: wall.id, section }] : [];
    }),
  );
}

/** Réunit deux pièces voisines en supprimant ce qui les sépare. */
export function joinRooms(plan: Interior, shell: Shell, a: string, b: string): Interior | null {
  const rooms = roomsOf(plan, shell);
  const [first, second] = [rooms.find((r) => r.id === a), rooms.find((r) => r.id === b)];
  if (!first || !second || first === second) return null;
  const between = sectionsBetween(plan, rooms, first, second);
  if (between.length === 0 || between.some(({ wallId }) => isBearing(plan.walls.find((w) => w.id === wallId)!))) return null;
  // De la fin vers le début : les portions déjà retirées ne décalent pas les suivantes.
  return between.reverse().reduce((p, { wallId, section }) => cutOut(p, wallId, section.from, section.to), plan);
}

/** Les pièces qui touchent celle-ci, séparées par une cloison. */
export function neighboursOf(plan: Interior, shell: Shell, roomId: string): Room[] {
  const rooms = roomsOf(plan, shell);
  const room = rooms.find((r) => r.id === roomId);
  return room ? rooms.filter((r) => r !== room && sectionsBetween(plan, rooms, room, r).length > 0) : [];
}

// ─────────────────────────── Portes ───────────────────────────

/** La place libre autour d'un point d'une cloison, entre les jonctions et les autres portes. */
function freeSpan(plan: Interior, wall: Wall, along: number, except?: string): [number, number] {
  const span = spanOf(wall);
  let [low, high] = [span.from, span.to];
  const taken: [number, number][] = [
    ...junctions(plan.walls, wall).map((j): [number, number] => [j, j]),
    ...placeDoors(plan).filter((d) => d.wall.id === wall.id && d.door.id !== except).map((d): [number, number] => [d.from, d.to]),
  ];
  for (const [a, b] of taken) {
    if ((a + b) / 2 <= along) low = Math.max(low, b);
    else high = Math.min(high, a);
  }
  return [low + 0.06, high - 0.06];
}

export function addDoor(plan: Interior, wallId: string, along: number, kind: Door["kind"] = "hinged"): { plan: Interior; doorId: string } | null {
  const wall = plan.walls.find((w) => w.id === wallId);
  if (!wall || plan.doors.length >= 60) return null;
  const [low, high] = freeSpan(plan, wall, along);
  const width = cm(Math.min(kind === "opening" ? 1.2 : 0.83, high - low));
  if (width < 0.6) return null;
  const id = freeId("d", plan.doors);
  const middle = clamp(along, low + width / 2, high - width / 2);
  const door: Door = { id, wallId, at: cm(middle - spanOf(wall).from), width, kind, hinge: "start", swing: 1 };
  return { plan: { ...plan, doors: [...plan.doors, door] }, doorId: id };
}

export function moveDoor(plan: Interior, doorId: string, along: number): Interior {
  const door = plan.doors.find((d) => d.id === doorId);
  const wall = door && plan.walls.find((w) => w.id === door.wallId);
  if (!door || !wall) return plan;
  const span = spanOf(wall);
  const [low, high] = freeSpan(plan, wall, clamp(along, span.from + 0.05, span.to - 0.05), doorId);
  if (high - low < door.width - TOUCH) return plan;
  const middle = clamp(along, low + door.width / 2, Math.max(low + door.width / 2, high - door.width / 2));
  return updateDoor(plan, doorId, { at: cm(middle - span.from) });
}

export const updateDoor = (plan: Interior, doorId: string, change: Partial<Omit<Door, "id" | "wallId">>): Interior => ({
  ...plan,
  doors: plan.doors.map((d) => (d.id === doorId ? { ...d, ...change } : d)),
});

/** Change la largeur d'une porte, dans la limite de la place disponible. */
export function resizeDoor(plan: Interior, doorId: string, width: number): Interior {
  const placed = placeDoors(plan).find((d) => d.door.id === doorId);
  if (!placed) return plan;
  const middle = (placed.from + placed.to) / 2;
  const [low, high] = freeSpan(plan, placed.wall, middle, doorId);
  const fitted = cm(clamp(width, 0.6, Math.max(0.6, Math.min(4, high - low))));
  return updateDoor(plan, doorId, { width: fitted, at: cm(clamp(middle, low + fitted / 2, high - fitted / 2) - placed.span.from) });
}

export const removeDoor = (plan: Interior, doorId: string): Interior => ({ ...plan, doors: plan.doors.filter((d) => d.id !== doorId) });

// ─────────────────────────── Meubles ───────────────────────────

/** Pose un meuble près d'un point ; il se colle de lui-même aux murs et aux meubles voisins. */
export function moveItem(plan: Interior, shell: Size, itemId: string, point: Point, attracted = true): Interior {
  const item = plan.items.find((i) => i.id === itemId);
  if (!item) return plan;
  const at = attracted ? snapItem(plan, shell, item, point) : keepInside(shell, { ...item, ...point });
  return { ...plan, items: plan.items.map((i) => (i.id === itemId ? { ...item, ...at } : i)) };
}

function snapItem(plan: Interior, shell: Size, item: Item, point: Point): Point {
  const outside: Area[] = [
    { x0: -5, x1: 0, y0: -5, y1: shell.depth + 5 },
    { x0: shell.width, x1: shell.width + 5, y0: -5, y1: shell.depth + 5 },
    { x0: -5, x1: shell.width + 5, y0: -5, y1: 0 },
    { x0: -5, x1: shell.width + 5, y0: shell.depth, y1: shell.depth + 5 },
  ];
  const flat = FURNITURE[item.type].flat;
  const others = plan.items.filter((i) => i.id !== item.id && !FURNITURE[i.type].flat).map(itemArea);
  const at = { x: point.x, y: point.y };
  const attract = (axis: "x" | "y", targets: readonly Area[], reach: number) => {
    const a = itemArea({ ...item, ...at });
    let best = Infinity;
    for (const t of targets) {
      const beside = axis === "x" ? a.y0 < t.y1 - 0.02 && a.y1 > t.y0 + 0.02 : a.x0 < t.x1 - 0.02 && a.x1 > t.x0 + 0.02;
      if (!beside) continue;
      const moves = axis === "x" ? [t.x0 - a.x1, t.x1 - a.x0] : [t.y0 - a.y1, t.y1 - a.y0];
      for (const m of moves) if (Math.abs(m) < Math.abs(best)) best = m;
    }
    if (Math.abs(best) <= reach) {
      at[axis] += best;
      return true;
    }
    return false;
  };
  if (!flat) {
    const walls = [...outside, ...solidsOf(plan)];
    for (const axis of ["x", "y"] as const) if (!attract(axis, walls, SNAP)) attract(axis, others, 0.1);
  }
  return keepInside(shell, { ...item, ...at });
}

export function turnItem(plan: Interior, shell: Size, itemId: string, by: 90 | 180 | 270 = 90): Interior {
  const items = plan.items.map((i) => (i.id === itemId ? { ...i, rotation: ((i.rotation + by) % 360) as Rotation } : i));
  const turned = items.find((i) => i.id === itemId);
  return turned ? moveItem({ ...plan, items }, shell, itemId, turned) : plan;
}

export const removeItem = (plan: Interior, itemId: string): Interior => ({ ...plan, items: plan.items.filter((i) => i.id !== itemId) });

const HOME: Partial<Record<RoomKind, readonly FurnitureType[]>> = {
  living: ["sofa", "sofa_small", "armchair", "coffee_table", "tv", "rug", "bookshelf", "plant", "lamp", "dining_2", "dining_4", "dining_6"],
  kitchen: ["kitchen_large", "kitchen", "kitchen_small", "fridge", "island"],
  bedroom: ["bed_double", "bed_single", "bunk_bed", "crib", "nightstand", "wardrobe", "wardrobe_small", "dresser", "desk"],
  bathroom: ["bathtub", "shower", "washbasin", "toilet", "washer"],
  entrance: ["console", "shelf"],
};
/** La pièce où l'on s'attend à trouver ce meuble. */
export const usualRoom = (rooms: readonly Room[], type: FurnitureType): Room => {
  const kind = (Object.keys(HOME) as RoomKind[]).find((k) => HOME[k]!.includes(type));
  return rooms.find((r) => r.labels.some((l) => l.kind === kind)) ?? rooms.reduce((a, b) => (b.area > a.area ? b : a));
};

/**
 * Ajoute un meuble là où il tient : contre un mur de la pièce, sinon au milieu. `placed` est faux
 * si aucune place correcte n'existe : il est alors posé au centre, à l'utilisateur de décider.
 */
export function addItem(plan: Interior, shell: Shell, type: FurnitureType, roomId?: string | null): { plan: Interior; itemId: string; room: Room; placed: boolean } | null {
  if (plan.items.length >= 150) return null;
  const rooms = roomsOf(plan, shell);
  const room = rooms.find((r) => r.id === roomId) ?? usualRoom(rooms, type);
  const f = new Furnisher(plan, shell, plan.items);
  const floating = FURNITURE[type].flat || type === "coffee_table" || type === "island" || type.startsWith("dining");
  const found = floating
    ? f.placeFree(room, [type], room.center)
    : (f.place(room, [type], (c) => f.corner(c) + f.farFromDoors(c) * 0.2) ?? f.placeFree(room, [type], room.center));
  const item = found ?? { id: freeId("m", plan.items), type, rotation: 0 as Rotation, ...room.center };
  return { plan: { ...plan, items: [...plan.items, item] }, itemId: item.id, room, placed: found !== null };
}

export function duplicateItem(plan: Interior, shell: Size, itemId: string): { plan: Interior; itemId: string } | null {
  const item = plan.items.find((i) => i.id === itemId);
  if (!item || plan.items.length >= 150) return null;
  const id = freeId("m", plan.items);
  const { x0, x1, y0, y1 } = itemArea(item);
  const [w, d] = [x1 - x0, y1 - y0];
  const spots = [
    { x: item.x + w, y: item.y },
    { x: item.x - w, y: item.y },
    { x: item.x, y: item.y + d },
    { x: item.x, y: item.y - d },
  ];
  const blocked = [...solidsOf(plan), ...plan.items.filter((i) => !FURNITURE[i.type].flat).map(itemArea)];
  const free = spots.find((s) => {
    const a = itemArea({ ...item, ...s });
    return a.x0 >= -TOUCH && a.y0 >= -TOUCH && a.x1 <= shell.width + TOUCH && a.y1 <= shell.depth + TOUCH && !blocked.some((b) => overlaps(a, b, 0.01));
  });
  const next = { ...plan, items: [...plan.items, { ...item, id }] };
  return { plan: moveItem(next, shell, id, free ?? { x: item.x + 0.3, y: item.y + 0.3 }), itemId: id };
}

/** Vide tout le logement, ou une seule pièce. */
export const clearItems = (plan: Interior, room?: Room): Interior => ({
  ...plan,
  items: room ? plan.items.filter((i) => !within(room.cells, i)) : [],
});

// ─────────────────────────── Murs porteurs, poteaux et gaines ───────────────────────────

/** Écarte les meubles de cette zone, du plus petit déplacement possible. */
function pushAway(items: Item[], shell: Size, area: Area): Item[] {
  return items.map((item) => {
    const a = itemArea(item);
    if (FURNITURE[item.type].flat || !overlaps(a, area, 0.005)) return item;
    const moves = [
      { x: area.x0 - a.x1, y: 0 },
      { x: area.x1 - a.x0, y: 0 },
      { x: 0, y: area.y0 - a.y1 },
      { x: 0, y: area.y1 - a.y0 },
    ];
    const by = moves.reduce((m, n) => (Math.abs(n.x) + Math.abs(n.y) < Math.abs(m.x) + Math.abs(m.y) ? n : m));
    return { ...item, ...keepInside(shell, { ...item, x: item.x + by.x, y: item.y + by.y }) };
  });
}

/** Indique la nature d'un mur, et ce que l'on en sait. Sans rien indiquer, il redevient une cloison supposée. */
export function setWallNature(plan: Interior, shell: Size, wallId: string, role: Wall["role"], certainty: Wall["certainty"] = "declared"): Interior {
  const walls = plan.walls.map((w): Wall => {
    if (w.id !== wallId) return w;
    const { id, x1, y1, x2, y2 } = w;
    return role ? { id, x1, y1, x2, y2, role, certainty } : { id, x1, y1, x2, y2 };
  });
  const wall = walls.find((w) => w.id === wallId);
  return wall ? { ...plan, walls, items: pushAway(plan.items, shell, wallArea(wall)) } : plan;
}

/** Dimensions de départ. L'utilisateur donne les vraies. */
export const FIXTURE_SIZES: Record<FixtureKind, { width: number; depth: number }> = {
  column: { width: 0.3, depth: 0.3 },
  shaft: { width: 0.6, depth: 0.4 },
};
const MAX_FIXTURES = 20;

/** Pose un poteau ou une gaine ; collé aux murs voisins, comme un meuble. */
export function addFixture(plan: Interior, shell: Size, kind: FixtureKind, point: Point, certainty: Certainty = "declared"): { plan: Interior; fixtureId: string } | null {
  if (plan.fixtures.length >= MAX_FIXTURES) return null;
  const id = freeId("g", plan.fixtures);
  const fixture: Fixture = { id, kind, ...point, ...FIXTURE_SIZES[kind], certainty };
  return { plan: moveFixture({ ...plan, fixtures: [...plan.fixtures, fixture] }, shell, id, point), fixtureId: id };
}

export function moveFixture(plan: Interior, shell: Size, fixtureId: string, point: Point, attracted = true): Interior {
  const fixture = plan.fixtures.find((f) => f.id === fixtureId);
  if (!fixture) return plan;
  let { x, y } = { x: clamp(point.x, fixture.width / 2, shell.width - fixture.width / 2), y: clamp(point.y, fixture.depth / 2, shell.depth - fixture.depth / 2) };
  if (attracted) {
    const walls = [...plan.walls.map(wallArea), ...voidsOf(plan)];
    const a = fixtureArea({ ...fixture, x, y });
    const lines = (axis: "x" | "y") => {
      const [low, high] = axis === "x" ? [a.x0, a.x1] : [a.y0, a.y1];
      const limit = axis === "x" ? shell.width : shell.depth;
      const beside = walls.filter((w) => (axis === "x" ? w.y0 < a.y1 && w.y1 > a.y0 : w.x0 < a.x1 && w.x1 > a.x0));
      const moves = [-low, limit - high, ...beside.flatMap((w) => (axis === "x" ? [w.x1 - low, w.x0 - high] : [w.y1 - low, w.y0 - high]))];
      const best = moves.reduce((m, n) => (Math.abs(n) < Math.abs(m) ? n : m));
      return Math.abs(best) <= SNAP ? best : 0;
    };
    const [dx, dy] = [lines("x"), lines("y")];
    [x, y] = [x + dx, y + dy];
  }
  const moved = { ...fixture, x: cm(x), y: cm(y) };
  return {
    ...plan,
    fixtures: plan.fixtures.map((f) => (f.id === fixtureId ? moved : f)),
    items: pushAway(plan.items, shell, fixtureArea(moved)),
  };
}

/** Change les dimensions, la nature ou la certitude d'un poteau ou d'une gaine. */
export function updateFixture(plan: Interior, shell: Size, fixtureId: string, change: Partial<Omit<Fixture, "id" | "x" | "y">>): Interior {
  const fixtures = plan.fixtures.map((f) =>
    f.id === fixtureId ? { ...f, ...change, width: cm(clamp(change.width ?? f.width, 0.1, 3)), depth: cm(clamp(change.depth ?? f.depth, 0.1, 3)) } : f,
  );
  const fixture = fixtures.find((f) => f.id === fixtureId);
  return fixture ? moveFixture({ ...plan, fixtures }, shell, fixtureId, fixture, false) : plan;
}

export const removeFixture = (plan: Interior, fixtureId: string): Interior => ({ ...plan, fixtures: plan.fixtures.filter((f) => f.id !== fixtureId) });

// ─────────────────────────── Pièces ───────────────────────────

/** Change l'usage, le nom, le sol ou la couleur d'une pièce. */
export function setRoom(plan: Interior, room: Room, change: Partial<Pick<RoomLabel, "kind" | "name" | "floor" | "paint">>): Interior {
  const own = new Set(room.labels.map((l) => l.id));
  const first = room.labels[0];
  if (!first) {
    const label: RoomLabel = { id: freeId("r", plan.rooms), kind: "other", name: null, ...room.center, floor: null, paint: null, ...change };
    return { ...plan, rooms: [...plan.rooms, label] };
  }
  // Un nouvel usage ou un nouveau nom vaut pour toute la pièce : il n'y reste qu'une étiquette.
  const single = change.kind !== undefined || change.name !== undefined;
  return {
    ...plan,
    rooms: plan.rooms.flatMap((l) => {
      if (!own.has(l.id)) return [l];
      if (single && l.id !== first.id) return [];
      return [{ ...l, ...(change.kind && change.kind !== l.kind ? { name: null } : {}), ...change }];
    }),
  };
}

/** Les positions possibles pour couper une pièce par une cloison, de la meilleure à la moins bonne. */
function cutsOf(plan: Interior, shell: Shell, room: Room, vertical: boolean, ideal: number): Span[] {
  const { bounds, cells, center } = room;
  const [low, high] = vertical ? [bounds.x0, bounds.x1] : [bounds.y0, bounds.y1];
  const doors = placeDoors(plan);
  const found: { span: Span; score: number }[] = [];
  for (let line = cm(low + 0.8); line <= high - 0.8 + TOUCH; line = cm(line + 0.1)) {
    // Toutes les cases de la pièce traversées par la ligne, réunies de proche en proche.
    const crossed = cells
      .filter((c) => (vertical ? c.x0 < line && c.x1 > line : c.y0 < line && c.y1 > line))
      .map((c) => (vertical ? [c.y0, c.y1] : [c.x0, c.x1]))
      .sort((a, b) => a[0] - b[0]);
    const pieces: number[][] = [];
    for (const [a, b] of crossed) {
      const last = pieces.at(-1);
      if (last && a - last[1] < TOUCH) last[1] = Math.max(last[1], b);
      else pieces.push([a, b]);
    }
    if (pieces.length !== 1) continue;
    const span: Span = { vertical, line, from: pieces[0][0], to: pieces[0][1] };
    const area = wallArea(wallOf("coupe", span));
    if (windowsOf(shell).some((o) => overlaps(openingFront(shell, o, 0.3), area))) continue;
    if (doors.some((d) => d.span.vertical !== vertical && line > d.from - 0.06 && line < d.to + 0.06 && overlaps(area, { ...wallArea(d.wall) }))) continue;
    const crossedItems = plan.items.filter((i) => !FURNITURE[i.type].flat && overlaps(itemArea(i), area, 0.01)).length;
    found.push({ span, score: -Math.abs(line - ideal) - crossedItems * 0.35 - Math.abs((span.from + span.to) / 2 - (vertical ? center.y : center.x)) * 0.01 });
  }
  return found.sort((a, b) => b.score - a.score).map((f) => f.span);
}

/** Écarte de la nouvelle cloison les meubles qu'elle traverse, et retire ceux qui ne tiennent plus. */
function makeWay(plan: Interior, shell: Shell, wallId: string): Interior {
  const wall = plan.walls.find((w) => w.id === wallId)!;
  const span = spanOf(wall);
  const area = wallArea(wall);
  const items = plan.items.flatMap((item) => {
    const a = itemArea(item);
    if (!overlaps(a, area, 0.005)) return [item];
    const others = [...solidsOf(plan), ...plan.items.filter((i) => i.id !== item.id && !FURNITURE[i.type].flat).map(itemArea)];
    const moves = span.vertical
      ? [{ x: area.x0 - a.x1, y: 0 }, { x: area.x1 - a.x0, y: 0 }]
      : [{ x: 0, y: area.y0 - a.y1 }, { x: 0, y: area.y1 - a.y0 }];
    const size = (m: Point) => Math.abs(m.x) + Math.abs(m.y);
    const moved = moves
      .sort((m, n) => size(m) - size(n))
      .map((m) => ({ ...item, x: cm(item.x + m.x), y: cm(item.y + m.y) }))
      .find((i) => {
        const b = itemArea(i);
        return b.x0 >= -TOUCH && b.y0 >= -TOUCH && b.x1 <= shell.width + TOUCH && b.y1 <= shell.depth + TOUCH && !others.some((o) => overlaps(o, b, 0.012));
      });
    return moved ? [moved] : [];
  });
  return { ...plan, items };
}

/** Ajoute une porte dans la nouvelle cloison si l'une des deux pièces serait sinon inaccessible. */
function connect(plan: Interior, shell: Shell, wallId: string): Interior {
  const rooms = roomsOf(plan, shell);
  const reached = reachableRooms(plan, shell, rooms);
  if (rooms.every((r) => reached.has(r.id))) return plan;
  const wall = plan.walls.find((w) => w.id === wallId)!;
  const span = spanOf(wall);
  const length = lengthOf(span);
  const half = 0.42;
  // Loin des meubles, et plutôt vers le fond du logement que contre la façade.
  const spots = Array.from({ length: 21 }, (_, i) => span.from + 0.1 + half + ((length - 0.2 - 2 * half) * i) / 20).filter((s) => s >= span.from);
  const best = spots
    .map((s) => {
      const p = pointOn(span, s);
      const zone: Area = { x0: p.x - (span.vertical ? 0.8 : half), x1: p.x + (span.vertical ? 0.8 : half), y0: p.y - (span.vertical ? half : 0.8), y1: p.y + (span.vertical ? half : 0.8) };
      return { s, score: -plan.items.filter((i) => !FURNITURE[i.type].flat && overlaps(itemArea(i), zone)).length * 3 + p.y * 0.1 };
    })
    .sort((a, b) => b.score - a.score)[0];
  return (best && addDoor(plan, wallId, best.s)?.plan) ?? plan;
}

/** Partage une pièce en deux par une cloison, avec une porte si elle est nécessaire. */
export function divideRoom(plan: Interior, shell: Shell, roomId: string, kind?: RoomKind): { plan: Interior; wallId: string; roomIds: string[] } | null {
  const rooms = roomsOf(plan, shell);
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return null;
  const { bounds } = room;
  const wide = bounds.x1 - bounds.x0 >= bounds.y1 - bounds.y0;
  for (const vertical of [wide, !wide]) {
    // Une pièce qui a deux usages (séjour et cuisine) est coupée entre les deux.
    const pair = room.labels.length > 1 ? room.labels.slice(0, 2) : null;
    const ideal = pair
      ? (vertical ? pair[0].x + pair[1].x : pair[0].y + pair[1].y) / 2
      : vertical
        ? (bounds.x0 + bounds.x1) / 2
        : (bounds.y0 + bounds.y1) / 2;
    if (pair && Math.abs(vertical ? pair[0].x - pair[1].x : pair[0].y - pair[1].y) < 0.8) continue;
    for (const span of cutsOf(plan, shell, room, vertical, ideal)) {
      const drawn = drawWall(plan, span);
      if (!drawn) continue;
      const cut = connect(makeWay(drawn.plan, shell, drawn.wallId), shell, drawn.wallId);
      const after = roomsOf(cut, shell);
      if (after.length !== rooms.length + 1) continue;
      const halves = after.filter((r) => within(room.cells, r.center));
      // La nouvelle pièce : celle qui n'a pas de nom, sinon la plus petite.
      const unnamed = halves.find((r) => r.labels.length === 0);
      const smaller = halves.reduce((a, b) => (b.area < a.area ? b : a), halves[0]);
      const target = unnamed ?? (kind ? smaller : null);
      const same = room.kind === "bedroom" || room.kind === "storage" || room.kind === "office";
      const named = target ? setRoom(cut, target, { kind: kind ?? (same ? room.kind : "other") }) : cut;
      if (named.rooms.length > 40) return null;
      const ids = roomsOf(named, shell).filter((r) => within(room.cells, r.center)).map((r) => r.id);
      return { plan: named, wallId: drawn.wallId, roomIds: ids };
    }
  }
  return null;
}

/**
 * Prend une petite pièce (rangement, dressing) sur une plus grande. `prefer` note chaque découpe
 * possible : la meilleure est retenue, `null` l'écarte.
 */
export function carveRoom(
  plan: Interior,
  shell: Shell,
  roomId: string,
  kind: RoomKind,
  prefer: (piece: Room, rest: Room) => number | null,
): { plan: Interior; pieceId: string } | null {
  const rooms = roomsOf(plan, shell);
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return null;
  let best: { plan: Interior; pieceId: string; score: number } | null = null;
  for (const vertical of [true, false]) {
    for (const span of cutsOf(plan, shell, room, vertical, 0)) {
      const drawn = drawWall(plan, span);
      if (!drawn) continue;
      const after = roomsOf(drawn.plan, shell);
      const halves = after.filter((r) => within(room.cells, r.center)).sort((a, b) => a.area - b.area);
      if (after.length !== rooms.length + 1 || halves.length !== 2) continue;
      const [piece, rest] = halves;
      const score = prefer(piece, rest);
      if (score === null || (best && score <= best.score)) continue;
      // Les étiquettes de la grande pièce restent avec elle, même si la découpe les en sépare.
      const own = new Set(room.labels.map((l) => l.id));
      const id = freeId("r", drawn.plan.rooms);
      const labels = drawn.plan.rooms.map((l) => (own.has(l.id) && within(piece.cells, l) ? { ...l, ...rest.center } : l));
      const named: Interior = { ...drawn.plan, rooms: [...labels, { id, kind, name: null, ...piece.center, floor: null, paint: null }] };
      const cut = connect(makeWay(named, shell, drawn.wallId), shell, drawn.wallId);
      const reached = reachableRooms(cut, shell, roomsOf(cut, shell));
      if (roomsOf(cut, shell).every((r) => reached.has(r.id))) best = { plan: cut, pieceId: id, score };
    }
  }
  return best && { plan: best.plan, pieceId: best.pieceId };
}

/** Remeuble une pièce, ou tout le logement. */
export const refurnish = (plan: Interior, shell: Shell, roomId?: string): Interior => furnish(plan, shell, roomId ? [roomId] : undefined);
