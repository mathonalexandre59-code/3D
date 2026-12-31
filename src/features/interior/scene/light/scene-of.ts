import { Color } from "three";
import {
  fixtureArea,
  isTurned,
  placeDoors,
  type Interior,
  type Item,
  type Room,
  type Shell,
} from "@/domain/interior";
import { FLOOR_COLORS, PAINT_COLORS } from "../../colors";
import { AMBIENCES, LAMP_COLOR, type Ambience } from "../ambiences";
import { FINISHES, furnitureParts } from "../furniture-parts";
import { boxOn, CEILING, innerWalls, inwardOf, leafOf, outerArea, outerWalls, slabOf, WALL_COLOR, type Box, type Panel } from "../structure";
import type { LightScene, Lamp, Portal, Surface } from "./bake";

/** Taille d'un point de l'image de lumière, en mètres : fin au sol, où se voient les ombres. */
const DETAIL = { floor: 0.07, wall: 0.1, ceiling: 0.16 };
const ATLAS_WIDTH = 512;
const PROBE_STEP = 0.28;

export interface RoomCharts {
  floor: Surface[];
  ceiling: Surface[];
  walls: Surface[];
}
/** Où se trouve chaque surface du logement dans l'image de lumière. */
export interface LightLayout {
  /** Deux plans de même clé ont les mêmes surfaces : seule la lumière diffère. */
  key: string;
  width: number;
  height: number;
  rooms: Map<string, RoomCharts>;
}

type Draft = Omit<Surface, "chart"> & { columns: number; rows: number };

function draft(origin: Surface["origin"], along: Surface["along"], across: Surface["across"], normal: Surface["normal"], detail: number): Draft {
  const steps = (side: Surface["along"]) => Math.max(2, Math.min(200, Math.round(Math.hypot(...side) / detail) + 1));
  return { origin, along, across, normal, columns: steps(along), rows: steps(across) };
}

/** Range toutes les surfaces d'un logement dans une seule image, par rangées de même hauteur. */
export function lightLayout(rooms: readonly Room[], panels: ReadonlyMap<string, readonly Panel[]>, cut: boolean): LightLayout {
  const drafts: Draft[] = [];
  const plan = rooms.map((room) => {
    const flat = (y: number, up: boolean) =>
      room.cells.map((c) => draft([c.x0, y, c.y0], [c.x1 - c.x0, 0, 0], [0, 0, c.y1 - c.y0], [0, up ? 1 : -1, 0], up ? DETAIL.floor : DETAIL.ceiling));
    const walls = (panels.get(room.id) ?? []).map(({ face, from, to, bottom, top }) => {
      const turned = isTurned(face.rotation);
      const inward = inwardOf(face);
      const rise = top - bottom;
      return turned
        ? draft([face.line, bottom, from], [0, 0, to - from], [0, rise, 0], [inward, 0, 0], DETAIL.wall)
        : draft([from, bottom, face.line], [to - from, 0, 0], [0, rise, 0], [0, 0, inward], DETAIL.wall);
    });
    const own = { floor: flat(0, true), ceiling: cut ? [] : flat(CEILING, false), walls };
    drafts.push(...own.floor, ...own.ceiling, ...own.walls);
    return { id: room.id, own };
  });
  const placed = new Map<Draft, Surface>();
  let [left, top, tallest] = [0, 0, 0];
  for (const d of [...drafts].sort((a, b) => b.rows - a.rows || b.columns - a.columns)) {
    // Un point de marge tout autour : au bord d'une surface, la carte graphique lit un peu au-delà.
    if (left + d.columns + 2 > ATLAS_WIDTH) [left, top, tallest] = [0, top + tallest, 0];
    const { origin, along, across, normal } = d;
    placed.set(d, { origin, along, across, normal, chart: [left + 1, top + 1, d.columns, d.rows] });
    left += d.columns + 2;
    tallest = Math.max(tallest, d.rows + 2);
  }
  const round = (n: number) => Math.round(n * 100);
  return {
    key: drafts.map((d) => [...d.origin, ...d.along, ...d.across].map(round).join()).join(";"),
    width: ATLAS_WIDTH,
    height: Math.max(1, top + tallest),
    rooms: new Map(
      plan.map(({ id, own }) => {
        const charts = (list: Draft[]) => list.map((d) => placed.get(d)!);
        return [id, { floor: charts(own.floor), ceiling: charts(own.ceiling), walls: charts(own.walls) }];
      }),
    ),
  };
}

/** Les volumes d'un meuble, tournés et posés à leur place. */
function boxesOf(item: Item): { box: Box; finish: keyof typeof FINISHES }[] {
  const turn = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[item.rotation];
  const [cos, sin] = turn;
  return furnitureParts(item.type)
    .filter(({ finish }) => finish !== "glass" && finish !== "shade")
    .map(({ at, size, shape, finish }) => {
      // Une boule ou un cylindre occupe moins que sa boîte.
      const s = shape === "box" ? 1 : 0.84;
      const [w, d] = [size[0] * s, size[2] * s];
      const [x, z] = [at[0] * cos - at[2] * sin, at[0] * sin + at[2] * cos];
      return {
        finish,
        box: { at: [item.x + x, at[1], item.y + z], size: isTurned(item.rotation) ? [d, size[1], w] : [w, size[1], d] },
      };
    });
}

const linear = (color: string) => new Color(color).toArray() as [number, number, number];

/** Une pièce sans fenêtre : on y allume la lumière, même en plein jour. */
const isBlind = (room: Room) => !room.openings.some((o) => o.kind !== "entrance");

/** Les plafonniers et les lampadaires. */
export function lampsOf(rooms: readonly Room[], items: readonly Item[], ambience: Ambience): Lamp[] {
  const { lamps } = AMBIENCES[ambience];
  // En plein jour, une ampoule paraît moins jaune qu'en pleine nuit.
  const tint = linear(lamps > 0 ? LAMP_COLOR : "#fff2e3");
  const bright = (strength: number) => tint.map((c) => c * strength) as unknown as Lamp["color"];
  const ceiling = rooms.flatMap((room): Lamp[] => {
    const strength = Math.max(lamps, isBlind(room) ? 1 : 0) * (3 + Math.min(room.area, 30) * 0.62);
    return strength > 0 ? [{ at: [room.center.x, CEILING - 0.14, room.center.y], radius: 0.18, color: bright(strength), down: true }] : [];
  });
  const standing = items
    .filter((i) => i.type === "lamp" && lamps > 0)
    .slice(0, 3)
    .map((i): Lamp => ({ at: [i.x, 1.44, i.y], radius: 0.16, color: bright(lamps * 4.5), down: false }));
  return [...ceiling, ...standing];
}

/** Tout ce dont le calcul de lumière a besoin, en nombres seulement : il s'exécute à part. */
export function lightScene(shell: Shell, plan: Interior, rooms: readonly Room[], layout: LightLayout, ambience: Ambience, cut: boolean, height: number): LightScene {
  const { sun, lamps, sky: outdoor } = AMBIENCES[ambience];
  const lampsLit = lamps > 0;
  // La nuit, la maquette reste posée dans une pièce doucement éclairée.
  const sky = cut && ambience === "night" ? { zenith: "#e6eaf1", horizon: "#e6eaf1", ground: "#cfd2d6", strength: 2.2 } : outdoor;
  const solids: { box: Box; color: string }[] = [];
  const add = (boxes: readonly Box[], color: string) => solids.push(...boxes.map((box) => ({ box, color })));
  add(outerWalls(shell, height), WALL_COLOR);
  add(innerWalls(plan, height).flatMap((w) => w.boxes), WALL_COLOR);
  if (!cut) add(slabOf(shell, CEILING, CEILING + 0.2), "#fdfcfa");
  add(plan.fixtures.map((f) => boxOn(fixtureArea(f), 0, height)), "#d5d8db");
  for (const placed of placeDoors(plan)) {
    const leaf = leafOf(placed);
    if (leaf) add([cut ? { at: [leaf.at[0], height / 2, leaf.at[2]], size: [leaf.size[0], height - 0.02, leaf.size[2]] } : leaf], "#eeebe3");
  }
  for (const room of rooms) add(room.cells.map((c) => boxOn(c, -0.2, 0)), FLOOR_COLORS[room.floor]);
  for (const item of plan.items) for (const { box, finish } of boxesOf(item)) if (!cut || box.at[1] - box.size[1] / 2 < height) add([box], FINISHES[finish].color);

  // La porte palière est fermée : elle bouche le passage dans le mur.
  add(shell.openings.filter((o) => o.kind === "entrance").map((o) => boxOn(outerArea(shell, o), 0, Math.min(height, o.height || height))), "#51617a");

  const boxes = new Float32Array(solids.length * 6);
  const albedo = new Float32Array(solids.length * 3);
  solids.forEach(({ box: { at, size }, color }, i) => {
    for (let k = 0; k < 3; k++) {
      boxes[i * 6 + k] = at[k] - size[k] / 2;
      boxes[i * 6 + 3 + k] = at[k] + size[k] / 2;
    }
    albedo.set(linear(color), i * 3);
  });
  // Les murs d'une pièce peinte renvoient sa couleur : une peau très fine devant chaque mur.
  const skins = rooms.filter((r) => r.paint !== "white").flatMap((room) => (layout.rooms.get(room.id)?.walls ?? []).map((s) => ({ s, color: PAINT_COLORS[room.paint] })));
  const allBoxes = new Float32Array(boxes.length + skins.length * 6);
  const allAlbedo = new Float32Array(albedo.length + skins.length * 3);
  allBoxes.set(boxes);
  allAlbedo.set(albedo);
  skins.forEach(({ s: { origin, along, across, normal }, color }, i) => {
    for (let k = 0; k < 3; k++) {
      const ends = [origin[k], origin[k] + along[k] + across[k], origin[k] + normal[k] * 0.004];
      allBoxes[boxes.length + i * 6 + k] = Math.min(...ends);
      allBoxes[boxes.length + i * 6 + 3 + k] = Math.max(...ends);
    }
    allAlbedo.set(linear(color), albedo.length + i * 3);
  });

  const portals = shell.openings
    .filter((o) => o.kind !== "entrance")
    .map((o): Portal => {
      const a = outerArea(shell, o);
      const flat = o.side === "front" || o.side === "back";
      const sign = o.side === "front" || o.side === "left" ? 1 : -1;
      return {
        center: [(a.x0 + a.x1) / 2, o.bottom + o.height / 2, (a.y0 + a.y1) / 2],
        along: flat ? [o.width * 0.9, 0, 0] : [0, 0, o.width * 0.9],
        across: [0, o.height * 0.92, 0],
        normal: flat ? [0, 0, sign] : [sign, 0, 0],
      };
    });

  // Jusqu'au milieu des fenêtres, pas plus loin : la clarté du dehors ne doit pas traverser les murs.
  // La maquette, elle, se voit aussi de l'extérieur.
  const wide = cut ? 0.55 : 0.2;
  const min = [-wide, cut ? -0.1 : 0, -wide] as const;
  const max = [shell.width + wide, CEILING + (cut ? 0.1 : 0), shell.depth + wide] as const;
  const size = [0, 1, 2].map((k) => Math.max(3, Math.round((max[k] - min[k]) / PROBE_STEP))) as [number, number, number];
  const length = Math.hypot(...sun.position);
  return {
    boxes: allBoxes,
    albedo: allAlbedo,
    surfaces: [...layout.rooms.values()].flatMap((r) => [...r.floor, ...r.ceiling, ...r.walls]),
    portals,
    // La maquette est ouverte : de jour, le ciel éclaire même les pièces sans fenêtre.
    lamps: cut && !lampsLit ? [] : lampsOf(rooms, plan.items, ambience),
    sky: { zenith: scaled(sky.zenith, sky.strength), horizon: scaled(sky.horizon, sky.strength), ground: scaled(sky.ground, sky.strength * 0.5) },
    sun: { toward: sun.position.map((v) => v / length) as unknown as Portal["normal"], color: scaled(sun.color, sun.intensity) },
    open: cut,
    neutral: lampsLit ? 0.55 : 0.85,
    atlas: { width: layout.width, height: layout.height },
    indoor: { min: [0, -1, 0], max: [shell.width, 9, shell.depth] },
    grid: { min, max, size },
  };
}
const scaled = (color: string, by: number) => linear(color).map((c) => c * by) as unknown as Lamp["color"];
