import {
  BALCONY_DEPTH,
  GABLE_WINDOWS,
  GEOMETRY,
  facadeOpenings,
  livingBay,
  outdoorSpace,
  rearOpenings,
  type BuildingLayout,
  type Cage,
  type PlacedUnit,
  type Rect,
} from "@/domain/building";

/** Boîte 3D : centre et dimensions, en mètres. `y` est la hauteur. */
export interface Box {
  position: [number, number, number];
  size: [number, number, number];
  /** Rotation autour de la verticale, en degrés, dans le sens des aiguilles d'une montre vu de dessus. */
  angle?: number;
}

export const SLAB = 0.3;
export const WALL_HEIGHT = GEOMETRY.floorHeight - SLAB;
export const floorBase = (floor: number) => floor * GEOMETRY.floorHeight;

/** Une partie de façade : à quel logement elle appartient, pour la peindre à sa couleur, et sa matière. */
export interface Wall extends Box {
  /** `null` : partie commune. */
  unitId: string | null;
  matter: "brick" | "render";
}

/** Éléments d'architecture d'un niveau, regroupés par matériau. */
export interface FloorDetails {
  slabs: Box[];
  /** Les façades, percées autour de chaque ouverture. */
  walls: Wall[];
  /** Dalles des balcons et auvent de l'entrée. */
  balconies: Box[];
  sills: Box[];
  frames: Box[];
  glazing: Box[];
  /** Volets roulants plus ou moins baissés. */
  shutters: Box[];
  /** Barreaudage des garde-corps, et ses lisses. */
  railings: Box[];
  handrails: Box[];
  corridors: Box[];
  residuals: Box[];
  stairs: Box[];
  coreWalls: Box[];
  coreGlass: Box[];
  mullions: Box[];
  doors: Box[];
}

const emptyFloor = (): FloorDetails => ({
  slabs: [],
  walls: [],
  balconies: [],
  sills: [],
  frames: [],
  glazing: [],
  shutters: [],
  railings: [],
  handrails: [],
  corridors: [],
  residuals: [],
  stairs: [],
  coreWalls: [],
  coreGlass: [],
  mullions: [],
  doors: [],
});

/** Épaisseur de la façade, devant le volume du logement : les fenêtres sont posées au fond. */
export const SKIN = 0.18;
const FRAME = 0.065;

/** Un choix varié mais toujours identique pour un même endroit : la maquette ne change pas toute seule. */
export const varies = (...values: number[]) => {
  const n = Math.sin(values.reduce((sum, v, i) => sum + v * (12.9898 + i * 65.233), 0)) * 43758.5453;
  return n - Math.floor(n);
};

/** Une face du bâtiment : `along` la parcourt, `line` est sa place sur l'autre axe, `out` son côté extérieur. */
interface Face {
  axis: "x" | "z";
  line: number;
  out: 1 | -1;
}
/** Une boîte donnée le long d'une façade : de `a` à `b`, de `low` à `high`, et de `near` à `far` devant la face. */
function onFace({ axis, line, out }: Face, [a, b]: [number, number], [low, high]: [number, number], [near, far]: [number, number]): Box {
  const across = line + (out * (near + far)) / 2;
  const [along, long, deep] = [(a + b) / 2, b - a, far - near];
  return axis === "x"
    ? { position: [along, (low + high) / 2, across], size: [long, high - low, deep] }
    : { position: [across, (low + high) / 2, along], size: [deep, high - low, long] };
}

interface Hole {
  at: number;
  width: number;
  bottom: number;
  height: number;
  /** Une porte-fenêtre à deux vantaux, ou une fenêtre. */
  leaves: number;
}

/** Un mur de façade et ses ouvertures : des pleins autour des vides, puis les menuiseries au fond. */
function addWall(out: FloorDetails, face: Face, [from, to]: [number, number], floor: number, holes: readonly Hole[], skin: Pick<Wall, "unitId" | "matter">) {
  const base = floorBase(floor);
  const top = base + GEOMETRY.floorHeight;
  const wall = (span: [number, number], rise: [number, number]) => {
    if (span[1] - span[0] > 0.001 && rise[1] - rise[0] > 0.001) out.walls.push({ ...onFace(face, span, rise, [0, SKIN]), ...skin });
  };
  let done = from;
  for (const { at, width, bottom, height, leaves } of [...holes].sort((a, b) => a.at - b.at)) {
    const [a, b] = [at - width / 2, at + width / 2];
    const [low, high] = [base + SLAB + bottom, base + SLAB + bottom + height];
    wall([done, a], [base, top]);
    wall([a, b], [base, low]);
    wall([a, b], [high, top]);
    done = b;

    out.glazing.push(onFace(face, [a, b], [low, high], [0.01, 0.035]));
    const bar = (span: [number, number], rise: [number, number]) => out.frames.push(onFace(face, span, rise, [0.012, 0.075]));
    bar([a, a + FRAME], [low, high]);
    bar([b - FRAME, b], [low, high]);
    bar([a, b], [high - FRAME, high]);
    bar([a, b], [low, low + FRAME]);
    for (let i = 1; i < leaves; i++) {
      const x = a + (width * i) / leaves;
      bar([x - FRAME * 0.7, x + FRAME * 0.7], [low, high]);
    }
    if (bottom > 0.3) out.sills.push(onFace(face, [a - 0.03, b + 0.03], [low - 0.035, low + 0.005], [0.06, SKIN + 0.045]));
    // Quelques volets plus ou moins baissés : une façade habitée n'est jamais uniforme.
    const closed = skin.unitId === null ? 0 : varies(at, floor, face.out);
    if (closed > 0.62) out.shutters.push(onFace(face, [a, b], [high - height * (closed > 0.95 && height < 1.6 ? 1 : closed > 0.8 ? 0.42 : 0.2), high], [0.08, 0.1]));
  }
  wall([done, to], [base, top]);
}

/** Garde-corps à barreaux : une lisse haute, une lisse basse, et les barreaux entre les deux. */
function addRailing(out: FloorDetails, face: Face, [a, b]: [number, number], base: number, at: number) {
  out.railings.push(onFace(face, [a, b], [base + 0.09, base + 1], [at - 0.006, at + 0.006]));
  out.handrails.push(onFace(face, [a, b], [base + 1, base + 1.045], [at - 0.025, at + 0.025]), onFace(face, [a, b], [base + 0.06, base + 0.09], [at - 0.012, at + 0.012]));
}

/** Façade d'un logement, du côté `direction` (+1 avant, −1 arrière), et son balcon. */
function addFacade(out: FloorDetails, unit: PlacedUnit, direction: 1 | -1, withBalcony: boolean, matter: Wall["matter"]) {
  const face: Face = { axis: "x", line: unit.z + (direction * unit.depth) / 2, out: direction };
  const isRear = (unit.side === "front" ? 1 : -1) !== direction;
  const holes = (isRear ? rearOpenings(unit) : facadeOpenings(unit)).map((o): Hole => ({ ...o, at: o.x, leaves: o.width > 2.4 ? 3 : o.width > 1 ? 2 : 1 }));
  // Au bout du bâtiment, la façade couvre aussi l'épaisseur du pignon.
  const ends: [number, number] = [unit.x - unit.width / 2 - (unit.gables.left ? SKIN : 0), unit.x + unit.width / 2 + (unit.gables.right ? SKIN : 0)];
  addWall(out, face, ends, unit.floor, holes, { unitId: unit.unitId, matter });

  if (!withBalcony || unit.floor === 0) return;
  const { width, x } = livingBay(unit);
  const base = floorBase(unit.floor) + SLAB;
  if (outdoorSpace(unit) === "railing") {
    // Simple garde-corps devant la porte-fenêtre.
    const french = holes.find((h) => h.bottom < 0.3)!;
    addRailing(out, face, [french.at - french.width / 2, french.at + french.width / 2], base, SKIN + 0.03);
    return;
  }
  const [a, b] = [x - width / 2, x + width / 2];
  out.balconies.push(onFace(face, [a, b], [base - 0.2, base], [SKIN - 0.02, BALCONY_DEPTH]));
  addRailing(out, face, [a + 0.03, b - 0.03], base, BALCONY_DEPTH - 0.05);
  for (const [side, line] of [[-1, a + 0.05], [1, b - 0.05]] as const) {
    const [near, far] = [face.line + direction * SKIN, face.line + direction * (BALCONY_DEPTH - 0.03)];
    addRailing(out, { axis: "z", line, out: side }, [Math.min(near, far), Math.max(near, far)], base, 0);
  }
}

function addGable(out: FloorDetails, unit: PlacedUnit, direction: 1 | -1, matter: Wall["matter"]) {
  const { from, width, bottom, height } = GABLE_WINDOWS;
  const face: Face = { axis: "z", line: unit.x + (direction * unit.width) / 2, out: direction };
  const holes = from.map((distance): Hole => ({ at: unit.z + (unit.side === "front" ? 1 : -1) * (unit.depth / 2 - distance), width, bottom, height, leaves: 2 }));
  addWall(out, face, [unit.z - unit.depth / 2, unit.z + unit.depth / 2], unit.floor, holes, { unitId: unit.unitId, matter });
}

/** Escalier vitré : c'est lui qui rend visible l'accès aux différents niveaux. */
function addCore(out: FloorDetails, cage: Cage, floor: number) {
  const { core } = cage;
  const base = floorBase(floor) + SLAB;
  const front = core.z + core.depth / 2;
  const stairZone = 3.2;
  const hasFlightAbove = floor < cage.levels - 1;

  out.coreWalls.push({
    position: [core.x, base + WALL_HEIGHT / 2, core.z - stairZone / 2],
    size: [core.width - 0.04, WALL_HEIGHT, core.depth - stairZone],
  });
  for (const side of [-1, 1]) {
    out.coreWalls.push({
      position: [core.x + side * (core.width / 2 - 0.12), base + WALL_HEIGHT / 2, front - stairZone / 2],
      size: [0.2, WALL_HEIGHT, stairZone],
    });
  }
  out.coreGlass.push({
    position: [core.x, base + WALL_HEIGHT / 2, front - 0.08],
    size: [core.width - 0.44, WALL_HEIGHT, 0.03],
  });
  for (let i = 0; i <= 4; i++) {
    const x = core.x - core.width / 2 + 0.25 + (i * (core.width - 0.5)) / 4;
    out.mullions.push({ position: [x, base + WALL_HEIGHT / 2, front - 0.03], size: [0.055, WALL_HEIGHT, 0.14] });
  }
  for (const y of [base + 0.03, base + WALL_HEIGHT - 0.03, ...(floor === 0 ? [base + 2.3] : [base + 1.02])]) {
    out.mullions.push({ position: [core.x, y, front - 0.04], size: [core.width - 0.44, 0.055, 0.12] });
  }

  if (hasFlightAbove) {
    const steps = 8;
    const rise = GEOMETRY.floorHeight / (2 * steps);
    const run = 0.34;
    const span = steps * run;
    // Le plancher du dessus n'est pas percé : rien ne doit en dépasser.
    const ceiling = WALL_HEIGHT - 0.01;
    for (let i = 0; i < steps; i++) {
      const along = -span / 2 + (i + 0.5) * run;
      for (const [way, count, z, railing] of [[1, i + 1, 0.95, 1.47], [-1, steps + i + 1, 2.2, 1.68]] as const) {
        const top = count * rise;
        out.stairs.push({ position: [core.x + way * along, base + top - 0.02 - rise * 0.8, front - z], size: [run, rise * 1.6, 1.1] });
        // Le garde-corps, côté vide : il fait lire les marches derrière la vitre.
        const height = Math.min(top + 0.92, ceiling) - top;
        if (height < 0.1) continue;
        for (const shift of [-run / 4, run / 4]) {
          out.handrails.push({ position: [core.x + way * along + shift, base + top + height / 2, front - railing], size: [0.025, height, 0.025] });
        }
      }
    }
    out.stairs.push({
      position: [core.x + span / 2 + 0.36, base + steps * rise - 0.08, front - 1.6],
      size: [0.75, 0.16, 2.4],
    });
  }

  if (floor === 0) {
    out.doors.push({ position: [core.x, base + 1.13, front + 0.01], size: [1.9, 2.26, 0.1] });
    out.balconies.push({ position: [core.x, base + 2.42, front + 0.75], size: [3.4, 0.14, 1.6] });
  }
}

/** La brique habille le rez-de-chaussée et une cage sur deux ; l'enduit, le reste. Une matière de dessin, sans rapport avec les façades futures. */
export const matterOf = (cages: readonly Cage[], cage: Cage, floor: number): Wall["matter"] =>
  floor === 0 || cages.indexOf(cage) % 2 === 1 ? "brick" : "render";

export function floorDetails(layout: BuildingLayout, floor: number): FloorDetails {
  const out = emptyFloor();
  const base = floorBase(floor);
  for (const cage of layout.cages) {
    if (floor >= cage.levels) continue;
    const { footprint } = cage;
    out.slabs.push({
      position: [footprint.x, base + SLAB / 2, footprint.z],
      size: [footprint.width - 0.02, SLAB, footprint.depth - 0.02],
    });
    addCore(out, cage, floor);
  }
  for (const unit of layout.units) {
    if (unit.floor !== floor) continue;
    const cage = layout.cages.find((c) => c.name === unit.cage)!;
    const matter = matterOf(layout.cages, cage, floor);
    addFacade(out, unit, unit.side === "front" ? 1 : -1, true, matter);
    // Une cage à une seule rangée de logements a aussi une façade arrière.
    if (cage.footprint.depth === unit.depth) addFacade(out, unit, -1, false, matter);
    if (unit.gables.left) addGable(out, unit, -1, matter);
    if (unit.gables.right) addGable(out, unit, 1, matter);
  }
  for (const volume of layout.commons) {
    if (volume.floor !== floor) continue;
    const box: Box = {
      position: [volume.x, base + SLAB + WALL_HEIGHT / 2, volume.z],
      size: [volume.width - 0.02, WALL_HEIGHT, volume.depth - 0.02],
    };
    const cage = layout.cages.find((c) => c.name === volume.cage)!;
    const skin = { unitId: null, matter: matterOf(layout.cages, cage, floor) };
    const isCorridor = volume.kind === "corridor";
    (isCorridor ? out.corridors : out.residuals).push(box);
    const [x0, x1] = [volume.x - volume.width / 2, volume.x + volume.width / 2];
    const ends = { left: false, right: false };
    for (const [name, side] of [["left", -1], ["right", 1]] as const) {
      const line = volume.x + (side * volume.width) / 2;
      const atEdge = Math.abs(line - (cage.footprint.x + (side * cage.footprint.width) / 2)) < 0.02;
      ends[name] = atEdge && layout.units.some((u) => u.floor === floor && u.cage === volume.cage && u.gables[name]);
      if (!ends[name]) continue;
      // Au bout du bâtiment, le couloir prend le jour par une porte-fenêtre.
      const holes = isCorridor ? [{ at: volume.z, width: volume.depth - 0.5, bottom: 0.06, height: 2.15, leaves: 1 }] : [];
      addWall(out, { axis: "z", line, out: side }, [volume.z - volume.depth / 2, volume.z + volume.depth / 2], floor, holes, skin);
    }
    for (const side of [-1, 1] as const) {
      const line = volume.z + (side * volume.depth) / 2;
      if (isCorridor || Math.abs(line - (cage.footprint.z + (side * cage.footprint.depth) / 2)) > 0.02) continue;
      addWall(out, { axis: "x", line, out: side }, [x0 - (ends.left ? SKIN : 0), x1 + (ends.right ? SKIN : 0)], floor, [], skin);
    }
  }
  return out;
}

/** Coupe un niveau à la hauteur donnée au-dessus de son sol : on voit alors l'intérieur des logements. */
export function cutFloor(details: FloorDetails, floor: number, height: number): FloorDetails {
  const base = floorBase(floor) + SLAB;
  const cutAt = (top: number) => <T extends Box>(boxes: T[]) =>
    boxes.flatMap((box): T[] => {
      const { position: [x, y, z], size: [w, h, d] } = box;
      const [low, high] = [y - h / 2, Math.min(y + h / 2, top)];
      return high - low > 0.005 ? [{ ...box, position: [x, (low + high) / 2, z], size: [w, high - low, d] }] : [];
    });
  const cut = Object.fromEntries(Object.entries(details).map(([part, boxes]) => [part, cutAt(base + height)(boxes)])) as unknown as FloorDetails;
  // Les couloirs sont pleins dans la maquette : on n'en garde que le sol.
  return { ...cut, corridors: cutAt(base + 0.03)(details.corridors) };
}

/** Toiture-terrasse d'une cage : gravillons, acrotères et leur couvertine, édicule de l'escalier et sorties techniques. */
export function roofBoxes({ footprint, core, levels }: Cage): { parapets: Box[]; copings: Box[]; gravel: Box[]; shed: Box[]; equipment: Box[] } {
  const base = floorBase(levels);
  const [width, depth] = [footprint.width + 2 * SKIN, footprint.depth + 2 * SKIN];
  const { parapet } = GEOMETRY;
  const thickness = 0.24;
  const edges = (w: number, h: number, y: number, over: number): Box[] => [
    { position: [footprint.x, y, footprint.z + depth / 2 - thickness / 2], size: [width + over, h, w] },
    { position: [footprint.x, y, footprint.z - depth / 2 + thickness / 2], size: [width + over, h, w] },
    { position: [footprint.x - width / 2 + thickness / 2, y, footprint.z], size: [w, h, depth - 2 * thickness] },
    { position: [footprint.x + width / 2 - thickness / 2, y, footprint.z], size: [w, h, depth - 2 * thickness] },
  ];
  const at = (x: number, y: number, z: number, size: Box["size"]): Box => ({ position: [footprint.x + x * width, base + y, footprint.z + z * depth], size });
  return {
    parapets: edges(thickness, parapet - 0.03, base + (parapet - 0.03) / 2, 0),
    copings: edges(thickness + 0.07, 0.035, base + parapet - 0.015, 0.07),
    gravel: [{ position: [footprint.x, base + 0.08, footprint.z], size: [width - 2 * thickness, 0.16, depth - 2 * thickness] }],
    shed: [{ position: [core.x, base + 1, core.z + 0.4], size: [core.width - 0.8, 2, core.depth - 2.2] }],
    equipment: [
      { position: [core.x, base + 2.03, core.z + 0.4], size: [core.width - 0.66, 0.06, core.depth - 2.06] },
      at(-0.32, 0.5, -0.18, [1.7, 0.7, 1.1]),
      at(-0.22, 0.4, -0.18, [0.9, 0.5, 0.9]),
      at(0.33, 0.5, -0.12, [1.2, 0.7, 1.1]),
      at(0.24, 0.36, 0.2, [0.45, 0.4, 0.45]),
      at(-0.12, 0.36, 0.24, [0.45, 0.4, 0.45]),
    ],
  };
}

export interface Tree {
  x: number;
  z: number;
  scale: number;
  /** Teinte et forme, entre 0 et 1. */
  variety: number;
}

/** Le socle de la maquette et son décor. Neutre : il ne représente aucun terrain réel. */
export interface Site {
  /** Le plateau, en vue de dessus. */
  plate: Rect;
  paving: Box[];
  street: Box;
  dashes: Box[];
  hedges: Box[];
  trees: Tree[];
  /** Silhouettes d'1,70 m, pour donner l'échelle. */
  people: { x: number; z: number }[];
}

const GARDEN_DEPTH = 3.4;

export function siteOf({ size, cages, units }: BuildingLayout): Site {
  const front = Math.max(...cages.map((c) => c.footprint.z + c.footprint.depth / 2));
  const back = Math.min(...cages.map((c) => c.footprint.z - c.footprint.depth / 2));
  const half = size.width / 2;
  const sidewalk = front + 8.5;
  const [left, right] = [-half - 7, half + 7];
  const [near, far] = [sidewalk + 7.6, back - 11];
  const width = right - left;
  const plate: Rect = { x: 0, z: (near + far) / 2, width, depth: near - far };

  const paving: Box[] = [
    { position: [0, 0.03, sidewalk], size: [width - 1.2, 0.06, 2.2] },
    ...cages.map(({ core }): Box => {
      const start = core.z + core.depth / 2;
      return { position: [core.x, 0.03, (start + sidewalk - 1.1) / 2], size: [2.4, 0.06, sidewalk - 1.1 - start] };
    }),
  ];
  const hedges: Box[] = [];
  const hedge = (x: number, z: number, w: number, d: number) => hedges.push({ position: [x, 0.45, z], size: [w, 0.9, d] });
  for (const unit of units) {
    if (unit.floor !== 0) continue;
    // Jardin privatif des logements du rez-de-chaussée : une terrasse, et une haie sur trois côtés.
    const direction = unit.side === "front" ? 1 : -1;
    const face = unit.z + (direction * unit.depth) / 2;
    const living = livingBay(unit);
    paving.push({ position: [living.x, 0.04, face + direction * 1.1], size: [living.width, 0.08, 2.1] });
    hedge(unit.x, face + direction * GARDEN_DEPTH, unit.width - 0.5, 0.5);
    for (const side of [-1, 1]) {
      hedge(unit.x + side * (unit.width / 2 - 0.45), face + (direction * GARDEN_DEPTH) / 2, 0.4, GARDEN_DEPTH - 0.4);
    }
  }

  const street: Box = { position: [0, 0.015, sidewalk + 4.1], size: [width - 1.2, 0.03, 5.6] };
  const dashes = Array.from({ length: Math.floor((width - 6) / 5) }, (_, i): Box => ({
    position: [left + 5.5 + i * 5, 0.04, street.position[2]],
    size: [2.2, 0.02, 0.16],
  }));

  const trees: Tree[] = [];
  const isPath = (x: number, room: number) => cages.some((c) => Math.abs(c.core.x - x) < room);
  const plant = (x: number, z: number, scale: number) =>
    trees.push({ x, z, scale: scale * (0.86 + varies(x, z) * 0.3), variety: varies(z, x) });
  const spacing = 9.5;
  const count = Math.max(2, Math.round((width - 8) / spacing));
  for (let i = 0; i <= count; i++) {
    const x = left + 4 + (i * (width - 8)) / count;
    const shift = (varies(i, 1) - 0.5) * 3;
    if (!isPath(x, 3.4)) plant(x, sidewalk - 2.6, 0.62);
    plant(x + shift, far + 3.2 + varies(i, 2) * 2.4, 1);
  }
  for (const side of [-1, 1]) plant(side * (half + 4), back + 1.5 - side, 0.9);

  return {
    plate,
    paving,
    street,
    dashes,
    hedges,
    trees,
    people: [
      ...cages.flatMap(({ core }, i) => [
        { x: core.x + 0.5, z: core.z + core.depth / 2 + 4.4 },
        ...(i % 2 === 0 ? [{ x: core.x - 0.45, z: core.z + core.depth / 2 + 4.7 }] : []),
      ]),
      ...(width > 50
        ? [
            { x: left + width * 0.3, z: sidewalk + 0.3 },
            { x: left + width * 0.62, z: sidewalk - 0.4 },
            { x: left + width * 0.62 + 1.2, z: sidewalk - 0.2 },
          ]
        : []),
    ],
  };
}

type Vector = [number, number, number];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Ce que la caméra voit à droite et en haut de l'écran, quand elle regarde le long de `direction`. */
function screenAxes([dx, dy, dz]: Vector): { right: Vector; up: Vector } {
  const flat = Math.hypot(dx, dz);
  return { right: [dz / flat, 0, -dx / flat], up: [(-dx * dy) / flat, flat, (-dz * dy) / flat] };
}
const cornersOf = (half: Vector): Vector[] =>
  [-1, 1].flatMap((sx) => [-1, 1].flatMap((sy) => [-1, 1].map((sz): Vector => [sx * half[0], sy * half[1], sz * half[2]])));

/**
 * Distance à laquelle placer la caméra pour que tout le bâtiment tienne à
 * l'écran, quelles que soient sa taille et la forme de la fenêtre.
 */
export function fitDistance(half: Vector, direction: Vector, verticalFov: number, aspect: number, corners = cornersOf(half)): number {
  const { right, up } = screenAxes(direction);
  const tanV = Math.tan((verticalFov * Math.PI) / 360);
  const tanH = tanV * aspect;
  return corners.reduce((distance, corner) => {
    const depth = dot(corner, direction);
    return Math.max(distance, depth + Math.abs(dot(corner, right)) / tanH, depth + Math.abs(dot(corner, up)) / tanV);
  }, 0);
}

/**
 * La même distance, et de combien viser à côté du milieu pour que l'ensemble soit centré à
 * l'écran : en perspective, le premier plan prend plus de place que le fond.
 */
export function fitFrame(half: Vector, direction: Vector, verticalFov: number, aspect: number): { distance: number; offset: Vector } {
  const { right, up } = screenAxes(direction);
  let offset: Vector = [0, 0, 0];
  let distance = 0;
  for (let step = 0; step < 4; step++) {
    const corners = cornersOf(half).map((c): Vector => [c[0] - offset[0], c[1] - offset[1], c[2] - offset[2]]);
    distance = fitDistance(half, direction, verticalFov, aspect, corners);
    const middle = (axis: Vector) => {
      const seen = corners.map((c) => dot(c, axis) / (distance - dot(c, direction)));
      return ((Math.min(...seen) + Math.max(...seen)) / 2) * distance;
    };
    const [x, y] = [middle(right), middle(up)];
    offset = [offset[0] + right[0] * x + up[0] * y, offset[1] + right[1] * x + up[1] * y, offset[2] + right[2] * x + up[2] * y];
  }
  return { distance, offset };
}
