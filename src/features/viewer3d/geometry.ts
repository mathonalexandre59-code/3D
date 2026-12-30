import {
  GEOMETRY,
  type BuildingLayout,
  type Cage,
  type PlacedUnit,
} from "@/domain/building";

/** Boîte 3D : centre et dimensions, en mètres. `y` est la hauteur. */
export interface Box {
  position: [number, number, number];
  size: [number, number, number];
}

export const SLAB = 0.3;
export const WALL_HEIGHT = GEOMETRY.floorHeight - SLAB;
export const floorBase = (floor: number) => floor * GEOMETRY.floorHeight;

/** Éléments d'architecture d'un niveau, regroupés par matériau. */
export interface FloorDetails {
  slabs: Box[];
  frames: Box[];
  glazing: Box[];
  railings: Box[];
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
  frames: [],
  glazing: [],
  railings: [],
  corridors: [],
  residuals: [],
  stairs: [],
  coreWalls: [],
  coreGlass: [],
  mullions: [],
  doors: [],
});

/** Ouvertures et balcon d'un logement, sur la façade située du côté `direction` (+1 avant, −1 arrière). */
function addFacade(out: FloorDetails, unit: PlacedUnit, direction: 1 | -1, withBalcony: boolean) {
  const base = floorBase(unit.floor) + SLAB;
  const face = unit.z + (direction * unit.depth) / 2;
  const opening = (x: number, bottom: number, width: number, height: number) => {
    const y = base + bottom + height / 2;
    out.frames.push({ position: [x, y, face + direction * 0.03], size: [width + 0.16, height + 0.16, 0.1] });
    out.glazing.push({ position: [x, y, face + direction * 0.06], size: [width, height, 0.1] });
    // Montant central de la fenêtre.
    out.frames.push({ position: [x, y, face + direction * 0.08], size: [0.07, height, 0.1] });
  };

  // Le séjour (porte-fenêtre et balcon) est placé côté extérieur du bâtiment.
  const living = Math.min(unit.width * 0.46, 4.4);
  const outward = unit.x < 0 ? -1 : 1;
  const livingX = unit.x + outward * (unit.width / 2 - living / 2 - 0.25);
  opening(livingX, 0.06, Math.max(living - 1.1, 0.9), 2.15);

  const rest = unit.width - living - 0.5;
  const windows = Math.floor(rest / 2.1);
  const restStart = unit.x - outward * (unit.width / 2 - 0.25);
  for (let i = 0; i < windows; i++) {
    opening(restStart + (outward * rest * (i + 0.5)) / windows, 0.85, 1.15, 1.36);
  }

  if (!withBalcony) return;
  if (unit.floor === 0 || unit.typology === "T1") {
    // Simple garde-corps devant la porte-fenêtre dans les étages.
    if (unit.floor > 0) {
      out.railings.push({ position: [livingX, base + 0.52, face + direction * 0.2], size: [living - 0.8, 0.95, 0.05] });
    }
    return;
  }
  const depth = 1.45;
  const z = face + (direction * depth) / 2;
  const height = 1;
  out.slabs.push({ position: [livingX, base - 0.09, z], size: [living, 0.18, depth] });
  out.railings.push(
    { position: [livingX, base + height / 2, face + direction * (depth - 0.04)], size: [living, height, 0.05] },
    { position: [livingX - living / 2 + 0.03, base + height / 2, z], size: [0.05, height, depth] },
    { position: [livingX + living / 2 - 0.03, base + height / 2, z], size: [0.05, height, depth] },
  );
}

function addGable(out: FloorDetails, unit: PlacedUnit, direction: 1 | -1) {
  const y = floorBase(unit.floor) + SLAB + 1.53;
  const x = unit.x + (direction * unit.width) / 2;
  for (const offset of [-1.7, 1.7]) {
    const z = unit.z + offset;
    out.frames.push({ position: [x + direction * 0.03, y, z], size: [0.1, 1.52, 1.31] });
    out.glazing.push({ position: [x + direction * 0.06, y, z], size: [0.1, 1.36, 1.15] });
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
      size: [footprint.width + 0.02, SLAB, footprint.depth + 0.24],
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

/** Toiture-terrasse d'une cage : dalle, acrotères et édicule de l'escalier. */
export function roofBoxes({ footprint, core, levels }: Cage): { light: Box[]; dark: Box[] } {
  const base = floorBase(levels);
  const [width, depth] = [footprint.width, footprint.depth + 0.24];
  const parapet = 0.55;
  const edge = (x: number, z: number, w: number, d: number): Box => ({
    position: [footprint.x + x, base + parapet / 2, footprint.z + z],
    size: [w, parapet, d],
  });
  return {
    light: [
      { position: [footprint.x, base + 0.06, footprint.z], size: [width, 0.12, depth] },
      edge(0, depth / 2 - 0.12, width, 0.24),
      edge(0, -depth / 2 + 0.12, width, 0.24),
      edge(-width / 2 + 0.12, 0, 0.24, depth),
      edge(width / 2 - 0.12, 0, 0.24, depth),
      { position: [core.x, base + 0.85, core.z + 0.5], size: [core.width - 0.6, 1.7, core.depth - 2] },
    ],
    dark: [
      { position: [footprint.x - width * 0.3, base + 0.5, footprint.z - depth * 0.2], size: [1.5, 0.75, 1.1] },
      { position: [footprint.x + width * 0.32, base + 0.5, footprint.z - depth * 0.1], size: [1.1, 0.75, 1.1] },
    ],
  };
}

/** Quelques arbres pour donner l'échelle, toujours placés aux mêmes endroits. */
export function treePositions({ size, cages }: BuildingLayout): { x: number; z: number; scale: number }[] {
  const front = Math.max(...cages.map((c) => c.footprint.z + c.footprint.depth / 2));
  const back = Math.min(...cages.map((c) => c.footprint.z - c.footprint.depth / 2));
  const trees: { x: number; z: number; scale: number }[] = [];
  const spacing = 8.5;
  const count = Math.ceil(size.width / spacing);
  for (let i = 0; i <= count; i++) {
    const x = -size.width / 2 + (i * size.width) / count;
    const wobble = Math.sin(i * 12.9898) * 1.3;
    const blocksEntrance = cages.some((c) => Math.abs(c.core.x - x) < 5);
    if (!blocksEntrance && i % 2 === 0) trees.push({ x: x + wobble, z: front + 8, scale: 0.72 + (i % 3) * 0.08 });
    trees.push({ x: x - wobble, z: back - 7 - (i % 2) * 2.5, scale: 1.05 + (i % 3) * 0.14 });
  }
  return trees;
}

/**
 * Distance à laquelle placer la caméra pour que tout le bâtiment tienne à
 * l'écran, quelles que soient sa taille et la forme de la fenêtre.
 */
export function fitDistance(
  half: [number, number, number],
  direction: [number, number, number],
  verticalFov: number,
  aspect: number,
): number {
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const [dx, dy, dz] = direction;
  const flat = Math.hypot(dx, dz);
  const right = [dz / flat, 0, -dx / flat];
  const up = [(-dx * dy) / flat, flat, (-dz * dy) / flat];
  const tanV = Math.tan((verticalFov * Math.PI) / 360);
  const tanH = tanV * aspect;
  let distance = 0;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const corner = [sx * half[0], sy * half[1], sz * half[2]];
        const depth = dot(corner, direction);
        distance = Math.max(
          distance,
          depth + Math.abs(dot(corner, right)) / tanH,
          depth + Math.abs(dot(corner, up)) / tanV,
        );
      }
  return distance;
}
