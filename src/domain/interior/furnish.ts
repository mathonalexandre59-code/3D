import { FURNITURE } from "./catalogue";
import { inspectPlan } from "./checks";
import {
  FACING,
  TOUCH,
  WALL_THICKNESS,
  around,
  cm,
  doorClearance,
  freeId,
  frontArea,
  isTurned,
  itemArea,
  overlaps,
  placeDoors,
  solidsOf,
  spanOf,
  thicknessOf,
  type Area,
  type Point,
} from "./geometry";
import { onOutline } from "./outline";
import { roomsOf, within, type Room } from "./rooms";
import type { FurnitureType, Interior, Item, Rotation, Wall } from "./schema";
import { entranceOf, openingFront, openingPoint, windowsOf, type Shell } from "./shell";
import { groundOf, reachable } from "./walk";

/*
 * Ameublement automatique. Chaque meuble est essayé contre tous les murs de sa pièce, et la
 * meilleure position qui respecte les règles est gardée : ne rien chevaucher, laisser les portes
 * s'ouvrir, ne pas masquer une fenêtre, garder de la place devant, et pouvoir circuler partout.
 */

type Draft = Omit<Item, "id">;
/** Un mur vu de l'intérieur d'une pièce : sa position, et le sens d'un meuble qui s'y adosse. */
export interface Face {
  rotation: Rotation;
  line: number;
  from: number;
  to: number;
}
interface Candidate {
  item: Draft;
  area: Area;
  face: Face;
  along: number;
}
type Score = (candidate: Candidate) => number;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const OPPOSITE: Record<Rotation, Rotation> = { 0: 180, 90: 270, 180: 0, 270: 90 };

/** Les murs d'une pièce, vus de l'intérieur. Un mur porteur, plus épais, avance davantage dans la pièce. */
export function facesOf(room: Pick<Room, "cells">, shell: Pick<Shell, "width" | "depth" | "voids">, walls: readonly Wall[]): Face[] {
  const faces: Face[] = [];
  const bearing = walls.filter((w) => w.role === "bearing").map((w) => ({ ...spanOf(w), half: thicknessOf(w) / 2 }));
  const halfAt = (vertical: boolean, line: number, middle: number) =>
    bearing.find((b) => b.vertical === vertical && Math.abs(b.line - line) <= TOUCH && b.from < middle && b.to > middle)?.half ?? WALL_THICKNESS / 2;
  const add = (rotation: Rotation, line: number, from: number, to: number, outside: Point) => {
    if (within(room.cells, outside)) return;
    const middle = (from + to) / 2;
    const inset = onOutline(shell, isTurned(rotation), line, middle) ? 0 : halfAt(isTurned(rotation), line, middle);
    const inward = rotation === 0 || rotation === 270 ? 1 : -1;
    faces.push({ rotation, line: line + inward * inset, from, to });
  };
  for (const c of room.cells) {
    const middle = { x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 };
    add(0, c.y0, c.x0, c.x1, { x: middle.x, y: c.y0 - 0.05 });
    add(180, c.y1, c.x0, c.x1, { x: middle.x, y: c.y1 + 0.05 });
    add(270, c.x0, c.y0, c.y1, { x: c.x0 - 0.05, y: middle.y });
    add(90, c.x1, c.y0, c.y1, { x: c.x1 + 0.05, y: middle.y });
  }
  // Réunit les morceaux d'un même mur.
  const merged: Face[] = [];
  for (const face of faces.sort((a, b) => a.rotation - b.rotation || a.line - b.line || a.from - b.from)) {
    const last = merged.at(-1);
    if (last && last.rotation === face.rotation && Math.abs(last.line - face.line) < TOUCH && face.from - last.to < TOUCH) {
      last.to = Math.max(last.to, face.to);
    } else merged.push({ ...face });
  }
  return merged;
}

/** Un meuble dos au mur, centré à la position `along`. */
function against(type: FurnitureType, { rotation, line }: Pick<Face, "rotation" | "line">, along: number): Draft {
  const { x, y } = FACING[rotation];
  const half = FURNITURE[type].depth / 2;
  return x === 0
    ? { type, rotation, x: cm(along), y: cm(line + y * half) }
    : { type, rotation, x: cm(line + x * half), y: cm(along) };
}

export class Furnisher {
  readonly items: Item[];
  private readonly walls: Area[];
  /** Zones où aucun meuble ne doit se trouver : portes, porte-fenêtre. */
  private readonly keepFree: Area[];
  private readonly fronts: Area[] = [];
  private readonly checkpoints: Point[];
  private readonly start: Point;

  constructor(
    private readonly plan: Interior,
    private readonly shell: Shell,
    kept: Item[],
  ) {
    this.items = [...kept];
    this.walls = solidsOf(plan);
    const doors = placeDoors(plan);
    const entrance = entranceOf(shell);
    this.keepFree = [
      ...doors.flatMap(doorClearance),
      openingFront(shell, entrance, 1),
      ...windowsOf(shell).filter((o) => o.kind === "french").map((o) => openingFront(shell, o, 0.7)),
    ];
    this.start = openingPoint(shell, entrance, 0.4);
    const sides = doors.flatMap((d) =>
      [-0.32, 0.32].map((s) => (d.span.vertical ? { x: d.center.x + s, y: d.center.y } : { x: d.center.x, y: d.center.y + s })),
    );
    const reached = reachable(groundOf({ ...plan, items: [] }, shell), this.start, sides);
    this.checkpoints = sides.filter((_, i) => reached[i]);
  }

  /** Le meuble respecte-t-il les règles ? Le passage est vérifié à part, car c'est plus long. */
  fits(room: Room, item: Draft, strict = true): boolean {
    const model = FURNITURE[item.type];
    const area = itemArea(item);
    const inset = 0.01;
    const corners = [
      { x: area.x0 + inset, y: area.y0 + inset },
      { x: area.x1 - inset, y: area.y0 + inset },
      { x: area.x0 + inset, y: area.y1 - inset },
      { x: area.x1 - inset, y: area.y1 - inset },
    ];
    if (!corners.every((c) => within(room.cells, c))) return false;
    if (this.walls.some((w) => overlaps(w, area, 0.012))) return false;
    if (model.flat) return true;
    const solid = this.items.filter((i) => !FURNITURE[i.type].flat).map(itemArea);
    if (solid.some((o) => overlaps(o, area, 0.012))) return false;
    if (this.keepFree.some((k) => overlaps(k, area, 0.03))) return false;
    if (this.fronts.some((f) => overlaps(f, area, 0.03))) return false;
    if (model.height > 0.9 && windowsOf(this.shell).some((o) => overlaps(openingFront(this.shell, o, 0.4), area))) return false;
    if (!strict || model.front === 0) return true;
    const front = frontArea(item, model.front);
    if (front.x0 < -TOUCH || front.y0 < -TOUCH || front.x1 > this.shell.width + TOUCH || front.y1 > this.shell.depth + TOUCH) return false;
    return ![...this.walls, ...solid].some((o) => overlaps(o, front, 0.03));
  }

  /** Peut-on toujours passer toutes les portes ? */
  private leavesPassage(item: Draft): boolean {
    const items = [...this.items, { ...item, id: "essai" }];
    return reachable(groundOf({ ...this.plan, items }, this.shell), this.start, this.checkpoints).every(Boolean);
  }

  add(item: Draft): Item {
    const added = { ...item, id: freeId("m", this.items) };
    this.items.push(added);
    const { front } = FURNITURE[item.type];
    if (front > 0) this.fronts.push(frontArea(item, front * 0.8));
    return added;
  }

  /** Pose le premier candidat acceptable, du meilleur au moins bon. */
  private best(candidates: { item: Draft; score: number }[]): Item | null {
    candidates.sort((a, b) => b.score - a.score);
    let tries = 0;
    for (const { item } of candidates) {
      if (FURNITURE[item.type].flat || this.leavesPassage(item)) return this.add(item);
      if (++tries >= 25) return null;
    }
    return null;
  }

  candidates(room: Room, type: FurnitureType): Candidate[] {
    const { width } = FURNITURE[type];
    return facesOf(room, this.shell, this.plan.walls).flatMap((face) => {
      const turned = isTurned(face.rotation);
      const half = width / 2;
      const [low, high] = [face.from + half, face.to - half];
      if (high < low - TOUCH) return [];
      const positions = [low, high, low + WALL_THICKNESS / 2, high - WALL_THICKNESS / 2, (low + high) / 2];
      for (let p = low; p < high; p += 0.1) positions.push(p);
      for (const other of this.items) {
        const o = itemArea(other);
        positions.push((turned ? o.y1 : o.x1) + half, (turned ? o.y0 : o.x0) - half);
      }
      return positions
        .filter((p) => p >= low - TOUCH && p <= high + TOUCH)
        .map((along) => {
          const item = against(type, face, along);
          return { item, area: itemArea(item), face, along };
        })
        .filter(({ item }) => this.fits(room, item));
    });
  }

  /** Essaie plusieurs modèles, du plus grand au plus petit. */
  place(room: Room, types: FurnitureType[], score: Score, accepts: (c: Candidate) => boolean = () => true): Item | null {
    for (const type of types) {
      const placed = this.best(this.candidates(room, type).filter(accepts).map((c) => ({ item: c.item, score: score(c) })));
      if (placed) return placed;
    }
    return null;
  }

  /** Repose un meuble au plus près de sa place, contre un mur s'il y était. Faux s'il ne tient nulle part. */
  replace(room: Room, item: Item, isBacked: boolean): boolean {
    const turned = (rotation: Rotation) => (rotation === item.rotation ? 0 : rotation === OPPOSITE[item.rotation] ? 0.4 : 0.6);
    const found = this.candidates(room, item.type).map((c) => ({ item: c.item, score: -distance(c.item, item) - turned(c.item.rotation) }));
    if (!isBacked) {
      for (let x = room.bounds.x0; x <= room.bounds.x1; x += 0.1)
        for (let y = room.bounds.y0; y <= room.bounds.y1; y += 0.1) {
          const free: Draft = { type: item.type, rotation: item.rotation, x: cm(x), y: cm(y) };
          if (this.fits(room, free, false)) found.push({ item: free, score: -distance(free, item) });
        }
    }
    const placed = this.best(found);
    // Le même meuble, déplacé : il garde son identifiant.
    if (placed) placed.id = item.id;
    return placed !== null;
  }

  /** Un meuble au milieu de la pièce, le plus près possible du point donné. */
  placeFree(room: Room, types: FurnitureType[], target: Point): Item | null {
    for (const type of types) {
      const { width, depth } = FURNITURE[type];
      const found: { item: Draft; score: number }[] = [];
      for (const rotation of [0, 90] as const) {
        const [w, d] = isTurned(rotation) ? [depth, width] : [width, depth];
        for (let x = room.bounds.x0 + w / 2; x <= room.bounds.x1 - w / 2; x += 0.1)
          for (let y = room.bounds.y0 + d / 2; y <= room.bounds.y1 - d / 2; y += 0.1) {
            const item: Draft = { type, rotation, x: cm(x), y: cm(y) };
            if (!this.fits(room, item)) continue;
            const roomy = around(item, w + 0.9, d + 0.9);
            const tight = [...this.walls, ...this.items.map(itemArea)].filter((o) => overlaps(o, roomy)).length;
            found.push({ item, score: -distance(item, target) - tight * 0.35 });
          }
      }
      const placed = this.best(found);
      if (placed) return placed;
    }
    return null;
  }

  // ───────────── Règles de placement ─────────────

  /** Reste-t-il, juste à côté et contre le même mur, la place d'un autre meuble ? */
  hasNeighbour(room: Room, { item, face, along }: Candidate, type: FurnitureType): boolean {
    const offset = (FURNITURE[item.type].width + FURNITURE[type].width) / 2 + 0.01;
    return [-offset, offset].some((o) => this.fits(room, against(type, face, along + o)));
  }

  /** Dans un angle, ou contre un autre meuble. */
  corner = ({ along, face, item }: Candidate) => {
    const half = FURNITURE[item.type].width / 2;
    const turned = isTurned(item.rotation);
    const gaps = [along - half - face.from, face.to - along - half];
    for (const other of this.items) {
      const o = itemArea(other);
      gaps.push(Math.abs((turned ? o.y1 : o.x1) - (along - half)), Math.abs((turned ? o.y0 : o.x0) - (along + half)));
    }
    return -Math.min(...gaps.filter((g) => g >= -TOUCH), 1.5);
  };
  centered = ({ along, face }: Candidate) => -Math.abs(along - (face.from + face.to) / 2);
  near = (point: Point) => (c: Candidate) => -distance(c.item, point);
  farFromDoors = ({ item }: Candidate) =>
    Math.min(3, ...this.checkpoints.map((p) => distance(p, item)));
  underWindow = ({ area }: Candidate) =>
    windowsOf(this.shell).some((o) => overlaps(openingFront(this.shell, o, 0.3), area)) ? 1 : 0;

  /** Le canapé et la télévision face à face. */
  placeLounge(room: Room, target: Point): Item | null {
    const pairs: { item: Draft; tv: Draft | null; score: number }[] = [];
    for (const type of ["sofa", "sofa_small"] as const) {
      const faces = facesOf(room, this.shell, this.plan.walls).filter((f) => f.to - f.from >= FURNITURE.tv.width);
      for (const sofa of this.candidates(room, type)) {
        const base = -distance(sofa.item, target) * 0.7 + (type === "sofa" ? 0.8 : 0) - (this.underWindow(sofa) ? 0.2 : 0);
        for (const face of faces) {
          if (face.rotation !== OPPOSITE[sofa.item.rotation]) continue;
          const gap = Math.abs(face.line - sofa.face.line) - FURNITURE[type].depth - FURNITURE.tv.depth;
          if (gap < 1.4 || gap > 4.2) continue;
          const tv = against("tv", face, sofa.along);
          if (!this.fits(room, tv)) continue;
          const { x, y } = FACING[sofa.item.rotation];
          const between = around(
            { x: (sofa.item.x + tv.x) / 2, y: (sofa.item.y + tv.y) / 2 },
            x === 0 ? 1.4 : gap - 0.1,
            y === 0 ? 1.4 : gap - 0.1,
          );
          const crossed = this.keepFree.some((k) => overlaps(k, between)) ? 1 : 0;
          const hidden = this.items.some((i) => overlaps(itemArea(i), between)) ? 3 : 0;
          pairs.push({ item: sofa.item, tv, score: base + 2 - Math.abs(gap - 2.4) * 0.8 - crossed - hidden });
        }
        pairs.push({ item: sofa.item, tv: null, score: base });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    for (const { item, tv } of pairs.slice(0, 40)) {
      if (!this.leavesPassage(item)) continue;
      const sofa = this.add(item);
      if (tv && this.fits(room, tv) && this.leavesPassage(tv)) this.add(tv);
      return sofa;
    }
    return null;
  }
}

/** Un point devant un meuble, à la distance donnée de son bord, décalé de `side` sur le côté. */
function inFrontOf({ type, x, y, rotation }: Item, reach: number, side = 0): Point {
  const facing = FACING[rotation];
  const d = FURNITURE[type].depth / 2 + reach;
  return { x: cm(x + facing.x * d - facing.y * side), y: cm(y + facing.y * d + facing.x * side) };
}

function furnishLiving(f: Furnisher, room: Room, shell: Shell) {
  const label = (kind: string) => room.labels.find((l) => l.kind === kind);
  const kitchen = label("kitchen");
  const target: Point = label("living") ?? room.center;
  const studio = shell.typology === "T1";
  if (kitchen) furnishKitchen(f, room, kitchen);
  if (studio) {
    // Un studio : le lit partage le séjour, et passe avant le reste.
    f.place(room, room.area > 24 ? ["bed_double", "bed_single"] : ["bed_single"], (c) => f.corner(c) * 1.5 + f.farFromDoors(c) - f.underWindow(c));
    f.place(room, ["wardrobe_small"], (c) => f.corner(c) - f.farFromDoors(c) * 0.3);
  }
  const sofa = f.placeLounge(room, target);
  if (sofa) {
    const free = (type: FurnitureType, point: Point, rotation: Rotation) => {
      const item: Draft = { type, rotation, ...point };
      return f.fits(room, item, false) ? f.add(item) : null;
    };
    // Le tapis est posé en premier : les autres meubles viennent par-dessus.
    free("rug", inFrontOf(sofa, 0.62), sofa.rotation);
    const table = free("coffee_table", inFrontOf(sofa, 0.72), sofa.rotation);
    if (table && room.area > 24 && !studio) {
      const turn = (by: number) => ((sofa.rotation + by) % 360) as Rotation;
      void (free("armchair", inFrontOf(sofa, 0.85, 1.35), turn(270)) ?? free("armchair", inFrontOf(sofa, 0.85, -1.35), turn(90)));
    }
  }
  const dining = kitchen ? { x: (kitchen.x + target.x) / 2, y: (kitchen.y * 1.2 + target.y * 0.8) / 2 } : room.center;
  f.placeFree(room, studio ? ["dining_2"] : room.area > 27 ? ["dining_6", "dining_4", "dining_2"] : ["dining_4", "dining_2"], dining);
  f.place(room, ["bookshelf"], (c) => f.corner(c) + f.near(target)(c) * 0.4);
  f.place(room, ["plant"], (c) => f.corner(c) * 2 + f.near(openingPoint(shell, windowsOf(shell)[0], 0.4))(c));
  if (sofa) f.place(room, ["lamp"], (c) => f.corner(c) + f.near(sofa)(c) * 1.5);
}

function furnishKitchen(f: Furnisher, room: Room, target: Point) {
  const score: Score = (c) => f.near(target)(c) + f.corner(c) * 0.6;
  // Le plus grand modèle qui laisse la place du réfrigérateur à côté de lui.
  const unit =
    f.place(room, ["kitchen_large", "kitchen", "kitchen_small"], score, (c) => f.hasNeighbour(room, c, "fridge")) ??
    f.place(room, ["kitchen", "kitchen_small"], score);
  if (unit) f.place(room, ["fridge"], (c) => f.near(unit)(c) + f.corner(c) * 2);
}

function furnishBedroom(f: Furnisher, room: Room, main: boolean) {
  const bed = f.place(room, main ? ["bed_double", "bed_single"] : ["bed_single"], (c) =>
    main
      ? f.centered(c) * 0.8 + f.farFromDoors(c) * 0.4 - f.underWindow(c) * 0.5
      : f.corner(c) + f.farFromDoors(c) * 0.4 - f.underWindow(c) * 0.3,
  );
  f.place(room, main ? ["wardrobe", "wardrobe_small"] : ["wardrobe_small"], (c) => f.corner(c) - f.farFromDoors(c) * 0.3);
  if (bed) {
    const offset = FURNITURE[bed.type].width / 2 + FURNITURE.nightstand.width / 2 + 0.04;
    const back = FURNITURE.nightstand.depth - FURNITURE[bed.type].depth;
    for (const side of [-1, 1]) {
      const at = inFrontOf(bed, back / 2 - FURNITURE[bed.type].depth / 2, side * offset);
      const item: Draft = { type: "nightstand", rotation: bed.rotation, ...at };
      if (f.fits(room, item, false)) f.add(item);
    }
  }
  if (!main || room.area > 13) f.place(room, ["desk"], (c) => f.corner(c) + f.underWindow(c) * 0.8);
  if (main) f.place(room, ["dresser"], (c) => f.corner(c) * 0.5 + f.farFromDoors(c) * 0.2);
}

function furnishBathroom(f: Furnisher, room: Room, needs: { bath: boolean; toilet: boolean; washer: boolean }) {
  f.place(room, needs.bath ? ["bathtub", "shower"] : ["shower"], (c) => f.corner(c) * 2 + f.farFromDoors(c) - f.underWindow(c));
  // Le WC passe avant la vasque : il est indispensable.
  if (needs.toilet) f.place(room, ["toilet"], (c) => f.corner(c) + f.farFromDoors(c) * 0.5);
  f.place(room, ["washbasin"], (c) => f.corner(c) * 0.3 + f.centered(c) * 0.3);
  if (needs.washer) f.place(room, ["washer"], (c) => f.corner(c) * 2);
}

const itemsOutside = (plan: Interior, room: Room) => plan.items.filter((i) => !within(room.cells, i));

/** Refait la salle de bains avec une douche ou une baignoire. `null` si elle n'y tient pas. */
export function refitBathroom(plan: Interior, shell: Shell, room: Room, wanted: "shower" | "bathtub"): Interior | null {
  const own = plan.items.filter((i) => within(room.cells, i)).map((i) => i.type);
  const f = new Furnisher(plan, shell, itemsOutside(plan, room));
  furnishBathroom(f, room, { bath: wanted === "bathtub", toilet: own.includes("toilet"), washer: own.includes("washer") });
  const placed = f.items.filter((i) => within(room.cells, i)).map((i) => i.type);
  const complete = placed.includes(wanted) && placed.includes("washbasin") && (!own.includes("toilet") || placed.includes("toilet"));
  return complete ? { ...plan, items: f.items } : null;
}

/** Ce qui se pose au milieu d'une pièce, sans mur derrière. */
const isFree = (type: FurnitureType) => /^(?:dining|coffee_table|armchair|rug|island|plant|lamp)/.test(type);

const troublesOf = (plan: Interior, shell: Shell) => inspectPlan(plan, shell).filter((i) => i.code === "furniture" || i.code === "passage");

/**
 * Quand une cloison recule, les meubles qui y étaient adossés reculent avec elle : une armoire ne
 * reste pas au milieu de la pièce. Le tapis et la table basse suivent leur canapé.
 */
function follow(before: Interior, after: Interior, shell: Shell): Interior {
  const shifts = new Map<string, Point>();
  for (const wall of before.walls) {
    const moved = after.walls.find((w) => w.id === wall.id);
    if (!moved) continue;
    const [was, now] = [spanOf(wall), spanOf(moved)];
    const by = now.line - was.line;
    if (was.vertical !== now.vertical || Math.abs(by) < TOUCH) continue;
    for (const item of before.items) {
      const facing = FACING[item.rotation];
      const toward = was.vertical ? facing.x : facing.y;
      // Seulement ceux dont le dos perd son appui : la cloison s'éloigne.
      if (isFree(item.type) || toward === 0 || toward * by > 0) continue;
      const area = itemArea(item);
      const back = was.vertical ? (toward > 0 ? area.x0 : area.x1) : toward > 0 ? area.y0 : area.y1;
      const along = was.vertical ? item.y : item.x;
      const leans = Math.abs(back - (was.line + (toward * thicknessOf(wall)) / 2)) < 0.03 && along > was.from && along < was.to && along > now.from && along < now.to;
      if (!leans) continue;
      const shift = was.vertical ? { x: by, y: 0 } : { x: 0, y: by };
      shifts.set(item.id, shift);
      if (!item.type.startsWith("sofa")) continue;
      const front = frontArea(item, 0.8);
      for (const other of before.items) if (/^(?:rug|coffee_table)$/.test(other.type) && overlaps(front, itemArea(other))) shifts.set(other.id, shift);
    }
  }
  if (shifts.size === 0) return after;
  const shifted = (plan: Interior, ids: ReadonlySet<string>): Interior => ({
    ...plan,
    items: plan.items.map((i) => (ids.has(i.id) ? { ...i, x: cm(i.x + shifts.get(i.id)!.x), y: cm(i.y + shifts.get(i.id)!.y) } : i)),
  });
  let count = troublesOf(after, shell).length;
  const all = shifted(after, new Set(shifts.keys()));
  if (troublesOf(all, shell).length <= count) return all;
  // Ensemble, ils gêneraient : chacun suit s'il le peut.
  let plan = after;
  for (const id of shifts.keys()) {
    const next = shifted(plan, new Set([id]));
    const found = troublesOf(next, shell).length;
    if (found <= count) [plan, count] = [next, found];
  }
  return plan;
}

/**
 * Après un changement des cloisons : les meubles adossés à une cloison qui recule la suivent, et
 * ceux qu'elle gêne sont reposés dans leur pièce, au plus près de leur place. Un meuble qui ne
 * tient plus nulle part reste où il est, et le contrôle le signale.
 */
export function resettle(before: Interior, changed: Interior, shell: Shell): Interior {
  const troubles = (plan: Interior) => troublesOf(plan, shell);
  const after = follow(before, changed, shell);
  const known = new Set(troubles(before).map((t) => t.message + t.target?.id));
  const now = troubles(after);
  const ids = new Set(now.flatMap((t) => (t.target?.type === "item" && !known.has(t.message + t.target.id) ? [t.target.id] : [])));
  if (ids.size === 0) return after;
  const rooms = roomsOf(after, shell);
  const roomFor = (item: Item) => rooms.find((r) => within(r.cells, item));
  const size = ({ type }: Item) => FURNITURE[type].width * FURNITURE[type].depth;
  /** Reprend ces meubles, du plus grand au plus petit. `stuck` : ceux qui n'ont pas trouvé de place. */
  const settle = (moving: ReadonlySet<string>) => {
    const f = new Furnisher(after, shell, after.items.filter((i) => !moving.has(i.id)));
    const stuck = after.items
      .filter((i) => moving.has(i.id))
      .sort((a, b) => size(b) - size(a))
      .filter((item) => {
        const room = roomFor(item);
        if (room && f.replace(room, item, !isFree(item.type))) return false;
        f.items.push(item);
        return true;
      });
    // L'ordre des meubles reste celui du plan de départ.
    const plan: Interior = { ...after, items: after.items.map((i) => f.items.find((o) => o.id === i.id)!) };
    return { plan, stuck, count: troubles(plan).length };
  };
  const first = settle(ids);
  const best = [first, { plan: after, count: now.length }];
  if (first.stuck.length > 0) {
    // Un meuble ne trouve pas de place parmi les autres : on reprend alors tous ceux de sa pièce.
    const crowded = new Set(first.stuck.map(roomFor));
    best.unshift(settle(new Set(after.items.filter((i) => ids.has(i.id) || crowded.has(roomFor(i))).map((i) => i.id))));
  }
  return best.reduce((a, b) => (b.count <= a.count ? b : a)).plan;
}

const KITCHEN_ITEMS: readonly FurnitureType[] = ["kitchen_large", "kitchen", "kitchen_small", "fridge", "island"];
/** Refait la cuisine : contre un autre mur, ou avec un îlot. Le reste de la pièce est remeublé autour d'elle. */
export function refitKitchen(plan: Interior, shell: Shell, room: Room, style: "wall" | "island"): Interior | null {
  const units = plan.items.filter((i) => within(room.cells, i) && KITCHEN_ITEMS.includes(i.type));
  const current = units.find((i) => i.type.startsWith("kitchen"));
  const label = room.labels.find((l) => l.kind === "kitchen") ?? room.center;
  const f = new Furnisher(plan, shell, itemsOutside(plan, room));
  const near: Score = (c) => f.near(label)(c) + f.corner(c) * 0.6;
  const other = (c: Candidate) => style === "island" || !current || c.face.rotation !== current.rotation;
  const unit = f.place(room, ["kitchen_large", "kitchen", "kitchen_small"], near, (c) => other(c) && f.hasNeighbour(room, c, "fridge"));
  if (!unit || !f.place(room, ["fridge"], (c) => f.near(unit)(c) + f.corner(c) * 2)) return null;
  if (style === "island") {
    const island = f.placeFree(room, ["island"], inFrontOf(unit, 1.4));
    if (!island || distance(island, unit) > 2.6) return null;
  }
  if (room.kind === "living") furnishLiving(f, { ...room, labels: room.labels.filter((l) => l.kind !== "kitchen") }, shell);
  else if (room.area > 9 && style === "wall") f.placeFree(room, ["dining_4", "dining_2"], room.center);
  return { ...plan, items: f.items };
}

/**
 * Meuble tout le logement, ou seulement les pièces données : leur mobilier est alors remplacé.
 * Le résultat est toujours le même pour un même plan.
 */
export function furnish(plan: Interior, shell: Shell, roomIds?: readonly string[]): Interior {
  const rooms = roomsOf(plan, shell);
  const chosen = rooms.filter((r) => !roomIds || roomIds.includes(r.id));
  const kept = plan.items.filter((i) => rooms.some((r) => within(r.cells, i) && !chosen.includes(r)));
  const f = new Furnisher(plan, shell, kept);

  const has = (kind: string) => rooms.some((r) => r.labels.some((l) => l.kind === kind));
  const bedrooms = rooms.filter((r) => r.kind === "bedroom");
  const mainBedroom = bedrooms.reduce<Room | null>((a, b) => (a && a.area >= b.area ? a : b), null);
  const bathrooms = rooms.filter((r) => r.kind === "bathroom");
  const mainBathroom = bathrooms.reduce<Room | null>((a, b) => (a && a.area >= b.area ? a : b), null);

  for (const room of chosen) {
    switch (room.kind) {
      case "living":
        furnishLiving(f, room, shell);
        break;
      case "kitchen":
        furnishKitchen(f, room, room.center);
        if (room.area > 9) f.placeFree(room, ["dining_4"], room.center);
        break;
      case "bedroom":
        furnishBedroom(f, room, room === mainBedroom);
        break;
      case "bathroom":
        furnishBathroom(f, room, {
          bath: room === mainBathroom && shell.typology !== "T1",
          toilet: room === mainBathroom && !has("toilet"),
          washer: room === mainBathroom && !has("laundry"),
        });
        break;
      case "toilet":
        f.place(room, ["toilet"], (c) => f.centered(c) + f.farFromDoors(c) * 2);
        break;
      case "entrance":
        f.place(room, ["console"], (c) => f.corner(c));
        break;
      case "office":
        f.place(room, ["desk"], (c) => f.underWindow(c) + f.corner(c) * 0.5);
        f.place(room, ["bookshelf"], (c) => f.corner(c));
        f.place(room, ["armchair"], (c) => f.corner(c));
        f.place(room, ["plant"], (c) => f.corner(c) * 2);
        break;
      case "dressing":
        for (let i = 0; i < 3; i++) f.place(room, ["wardrobe", "wardrobe_small"], (c) => f.corner(c));
        break;
      case "laundry":
        f.place(room, ["washer"], (c) => f.corner(c) * 2 + f.farFromDoors(c));
        f.place(room, ["shelf"], (c) => f.corner(c));
        break;
      case "storage":
        f.place(room, ["shelf"], (c) => f.corner(c));
        f.place(room, ["shelf"], (c) => f.corner(c));
        break;
      case "other":
        break;
    }
  }
  return { ...plan, items: f.items };
}
