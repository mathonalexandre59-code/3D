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

/** Éléments d'architecture d'un niveau, regroupés par matériau. */
export interface FloorDetails {
  slabs: Box[];
  /** Refends blancs : ils séparent les logements en façade, comme les nez de dalle séparent les niveaux. */
  fins: Box[];
  frames: Box[];
  glazing: Box[];
  blinds: Box[];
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
  fins: [],
  frames: [],
  glazing: [],
  blinds: [],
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

/** Débord des dalles et des refends par rapport au mur : c'est lui qui dessine la façade. */
const RELIEF = 0.12;

/** Un choix varié mais toujours identique pour un même endroit : la maquette ne change pas toute seule. */
export const varies = (...values: number[]) => {
  const n = Math.sin(values.reduce((sum, v, i) => sum + v * (12.9898 + i * 65.233), 0)) * 43758.5453;
  return n - Math.floor(n);
};

/** Ouvertures et balcon d'un logement, sur la façade située du côté `direction` (+1 avant, −1 arrière). */
function addFacade(out: FloorDetails, unit: PlacedUnit, direction: 1 | -1, withBalcony: boolean) {
  const base = floorBase(unit.floor) + SLAB;
  const face = unit.z + (direction * unit.depth) / 2;
  const opening = (x: number, bottom: number, width: number, height: number) => {
    const y = base + bottom + height / 2;
    out.frames.push({ position: [x, y, face + direction * 0.03], size: [width + 0.18, height + 0.18, 0.12] });
    out.glazing.push({ position: [x, y, face + direction * 0.06], size: [width, height, 0.1] });
    // Montant central de la fenêtre.
    out.frames.push({ position: [x, y, face + direction * 0.08], size: [0.07, height, 0.1] });
    // Quelques stores plus ou moins baissés : une façade habitée n'est jamais uniforme.
    const closed = varies(x, unit.floor, direction);
    if (closed > 0.55) {
      const drop = height * (closed > 0.85 ? 0.62 : 0.3);
      out.blinds.push({ position: [x, base + bottom + height - drop / 2, face + direction * 0.075], size: [width, drop, 0.09] });
    }
  };

  const { width: living, x: livingX } = livingBay(unit);
  const isRear = (unit.side === "front" ? 1 : -1) !== direction;
  for (const { x, bottom, width, height } of isRear ? rearOpenings(unit) : facadeOpenings(unit)) opening(x, bottom, width, height);

  for (const side of [-1, 1]) {
    out.fins.push({
      position: [unit.x + (side * unit.width) / 2, base + WALL_HEIGHT / 2, face + (direction * RELIEF) / 2],
      size: [0.2, WALL_HEIGHT, RELIEF],
    });
  }

  if (!withBalcony || unit.floor === 0) return;
  const height = 1;
  if (outdoorSpace(unit) === "railing") {
    // Simple garde-corps devant la porte-fenêtre.
    out.railings.push({ position: [livingX, base + 0.52, face + direction * 0.2], size: [living - 0.8, 0.95, 0.05] });
    out.handrails.push({ position: [livingX, base + height, face + direction * 0.2], size: [living - 0.7, 0.06, 0.08] });
    return;
  }
  const depth = BALCONY_DEPTH;
  const z = face + (direction * depth) / 2;
  out.slabs.push({ position: [livingX, base - 0.11, z], size: [living, 0.22, depth] });
  const front = face + direction * (depth - 0.04);
  out.railings.push(
    { position: [livingX, base + height / 2, front], size: [living, height, 0.05] },
    { position: [livingX - living / 2 + 0.03, base + height / 2, z], size: [0.05, height, depth] },
    { position: [livingX + living / 2 - 0.03, base + height / 2, z], size: [0.05, height, depth] },
  );
  out.handrails.push({ position: [livingX, base + height, front], size: [living + 0.04, 0.06, 0.09] });
  for (const side of [-1, 1]) {
    out.handrails.push({ position: [livingX + side * (living / 2 - 0.03), base + height, z], size: [0.09, 0.06, depth] });
  }
}

function addGable(out: FloorDetails, unit: PlacedUnit, direction: 1 | -1) {
  const { from, width, bottom, height } = GABLE_WINDOWS;
  const y = floorBase(unit.floor) + SLAB + bottom + height / 2;
  const x = unit.x + (direction * unit.width) / 2;
  for (const distance of from) {
    const z = unit.z + (unit.side === "front" ? 1 : -1) * (unit.depth / 2 - distance);
    out.frames.push({ position: [x + direction * 0.03, y, z], size: [0.1, height + 0.16, width + 0.16] });
    out.glazing.push({ position: [x + direction * 0.06, y, z], size: [0.1, height, width] });
  }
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
    size: [core.width - 0.5, WALL_HEIGHT, 0.06],
  });
  for (let i = 0; i <= 4; i++) {
    const x = core.x - core.width / 2 + 0.25 + (i * (core.width - 0.5)) / 4;
    out.mullions.push({ position: [x, base + WALL_HEIGHT / 2, front - 0.05], size: [0.09, WALL_HEIGHT, 0.12] });
  }

  if (hasFlightAbove) {
    const steps = 8;
    const rise = GEOMETRY.floorHeight / (2 * steps);
    const run = 0.34;
    const span = steps * run;
    for (let i = 0; i < steps; i++) {
      const along = -span / 2 + (i + 0.5) * run;
      out.stairs.push(
        { position: [core.x + along, base + (i + 0.5) * rise, front - 0.95], size: [run, rise * 1.6, 1.1] },
        { position: [core.x - along, base + (steps + i + 0.5) * rise, front - 2.2], size: [run, rise * 1.6, 1.1] },
      );
    }
    out.stairs.push({
      position: [core.x + span / 2 + 0.36, base + steps * rise - 0.08, front - 1.6],
      size: [0.75, 0.16, 2.4],
    });
  }

  if (floor === 0) {
    out.doors.push({ position: [core.x, base + 1.1, front + 0.02], size: [1.9, 2.2, 0.14] });
    out.slabs.push({ position: [core.x, base + 2.48, front + 0.8], size: [3.4, 0.16, 1.7] });
  }
}

export function floorDetails(layout: BuildingLayout, floor: number): FloorDetails {
  const out = emptyFloor();
  const base = floorBase(floor);
  for (const cage of layout.cages) {
    if (floor >= cage.levels) continue;
    const { footprint } = cage;
    out.slabs.push({
      position: [footprint.x, base + SLAB / 2, footprint.z],
      size: [footprint.width + 2 * RELIEF, SLAB, footprint.depth + 2 * RELIEF],
    });
    addCore(out, cage, floor);
  }
  for (const unit of layout.units) {
    if (unit.floor !== floor) continue;
    const cage = layout.cages.find((c) => c.name === unit.cage)!;
    addFacade(out, unit, unit.side === "front" ? 1 : -1, true);
    // Une cage à une seule rangée de logements a aussi une façade arrière.
    if (cage.footprint.depth === unit.depth) addFacade(out, unit, -1, false);
    if (unit.gables.left) addGable(out, unit, -1);
    if (unit.gables.right) addGable(out, unit, 1);
  }
  for (const volume of layout.commons) {
    if (volume.floor !== floor) continue;
    const box: Box = {
      position: [volume.x, base + SLAB + WALL_HEIGHT / 2, volume.z],
      size: [volume.width - 0.02, WALL_HEIGHT, volume.depth - 0.02],
    };
    (volume.kind === "corridor" ? out.corridors : out.residuals).push(box);
  }
  return out;
}

/** Coupe un niveau à la hauteur donnée au-dessus de son sol : on voit alors l'intérieur des logements. */
export function cutFloor(details: FloorDetails, floor: number, height: number): FloorDetails {
  const base = floorBase(floor) + SLAB;
  const cutAt = (top: number) => (boxes: Box[]) =>
    boxes.flatMap(({ position: [x, y, z], size: [w, h, d] }): Box[] => {
      const [low, high] = [y - h / 2, Math.min(y + h / 2, top)];
      return high - low > 0.005 ? [{ position: [x, (low + high) / 2, z], size: [w, high - low, d] }] : [];
    });
  const cut = Object.fromEntries(Object.entries(details).map(([part, boxes]) => [part, cutAt(base + height)(boxes)])) as unknown as FloorDetails;
  // Les couloirs sont pleins dans la maquette : on n'en garde que le sol.
  return { ...cut, corridors: cutAt(base + 0.03)(details.corridors) };
}

/** Toiture-terrasse d'une cage : étanchéité, acrotères, édicule de l'escalier et sorties techniques. */
export function roofBoxes({ footprint, core, levels }: Cage): { light: Box[]; surface: Box[]; dark: Box[] } {
  const base = floorBase(levels);
  const [width, depth] = [footprint.width + 2 * RELIEF, footprint.depth + 2 * RELIEF];
  const parapet = 0.6;
  const thickness = 0.3;
  const edge = (x: number, z: number, w: number, d: number): Box => ({
    position: [footprint.x + x, base + parapet / 2, footprint.z + z],
    size: [w, parapet, d],
  });
  return {
    surface: [{ position: [footprint.x, base + 0.08, footprint.z], size: [width - 0.1, 0.16, depth - 0.1] }],
    light: [
      edge(0, depth / 2 - thickness / 2, width, thickness),
      edge(0, -depth / 2 + thickness / 2, width, thickness),
      edge(-width / 2 + thickness / 2, 0, thickness, depth),
      edge(width / 2 - thickness / 2, 0, thickness, depth),
      { position: [core.x, base + 1, core.z + 0.4], size: [core.width - 0.8, 2, core.depth - 2.2] },
    ],
    dark: [
      { position: [core.x, base + 2.05, core.z + 0.4], size: [core.width - 0.5, 0.12, core.depth - 1.9] },
      { position: [footprint.x - width * 0.32, base + 0.5, footprint.z - depth * 0.18], size: [1.7, 0.7, 1.1] },
      { position: [footprint.x - width * 0.22, base + 0.42, footprint.z - depth * 0.18], size: [0.9, 0.55, 0.9] },
      { position: [footprint.x + width * 0.33, base + 0.5, footprint.z - depth * 0.12], size: [1.2, 0.7, 1.1] },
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
