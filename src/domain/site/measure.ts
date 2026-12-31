import { cornersOnSite, heightOf, livingBay, outdoorSpace, BALCONY_DEPTH, toSite, type BuildingLayout } from "../building";
import type { Program } from "../program/schema";
import { findRequirement } from "../requirements/schema";
import {
  add,
  cellAt,
  cellCenter,
  direction,
  distance,
  distanceBetween,
  distanceToEdge,
  distanceToSegment,
  flood,
  gridOver,
  interiorMask,
  mainStreet,
  overhang,
  paint,
  pathFrom,
  pointOnEdge,
  polygonArea,
  quadAt,
  siteEdges,
  type SiteEdge,
} from "./geometry";
import { overlap, regionsArea } from "./polygons";
import type { Access, Site, SitePoint } from "./schema";

/**
 * Tout ce qui se mesure sur un terrain : emprise, distances, stationnement, accès, espaces verts.
 *
 * Rien n'est estimé par un ratio de surface : les places et les voies sont réellement posées sur le
 * terrain, puis comptées. Ce qui ne trouve pas sa place n'est pas compté.
 */

/** Hypothèses de DESSIN du stationnement et des voies, en mètres. Ce ne sont pas des règles. */
export const SITE_DRAWING = {
  spaceWidth: 2.5,
  spaceLength: 5,
  aisle: 6,
  lane: 4,
  path: 1.8,
  /** Entre une place et une façade, ou une limite du terrain. */
  parkingToBuilding: 3,
  parkingToBoundary: 1,
  terrace: 2.1,
  /** Surface d'une place en sous-sol, circulation comprise, en m². */
  undergroundSpace: 28,
  undergroundLevels: 2,
} as const;

/** Une rangée de places de part et d'autre d'une allée, ou d'un seul côté. */
export interface ParkingBay {
  center: SitePoint;
  angle: number;
  length: number;
  double: boolean;
  spaces: number;
}
export interface Ribbon {
  points: SitePoint[];
  width: number;
}

export interface SiteMeasure {
  area: number;
  /** Emprise au sol des bâtiments, balcons compris. */
  footprint: number;
  /** Le plus haut bâtiment. */
  height: number;
  /** De combien un bâtiment sort du terrain, en mètres. */
  overhang: number;
  /** Les zones à ne pas construire touchées par un bâtiment, et la surface concernée. */
  trespass: { labels: string[]; area: number };
  /** Distances des façades, balcons non comptés. `null` : sans objet. */
  toStreet: number | null;
  toBoundary: number | null;
  /** La plus petite distance à une limite, rapportée à la hauteur du bâtiment concerné. */
  toBoundaryByHeight: number | null;
  /** Entre les deux bâtiments les plus proches. `null` : un seul bâtiment. */
  gap: number | null;
  /** Places demandées par les consignes, et places qui tiennent réellement. */
  spacesNeeded: number;
  spaces: number;
  /** En sous-sol : le nombre de niveaux sous les bâtiments. */
  undergroundLevels: number;
  /** Ni bâti, ni stationnement, ni voie, ni allée, ni terrasse. */
  green: number;
  bays: ParkingBay[];
  lanes: Ribbon[];
  paths: Ribbon[];
  vehicleEntry: SitePoint | null;
  pedestrianEntry: SitePoint;
  /** Vrai si un véhicule atteint le stationnement, ou s'il n'y en a pas. */
  reachable: boolean;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Projection au sol des balcons : plusieurs étages l'un sur l'autre ne comptent qu'une fois. */
function balconiesArea(layout: BuildingLayout): number {
  const rows = new Map<string, [number, number][]>();
  for (const unit of layout.units) {
    if (outdoorSpace(unit) !== "balcony") continue;
    const { x, width } = livingBay(unit);
    const key = `${unit.cage}-${unit.side}`;
    rows.set(key, [...(rows.get(key) ?? []), [x - width / 2, x + width / 2]]);
  }
  let total = 0;
  for (const spans of rows.values()) {
    let end = -Infinity;
    for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
      total += Math.max(0, to - Math.max(from, end));
      end = Math.max(end, to);
    }
  }
  return total * BALCONY_DEPTH;
}

export const builtFootprint = (layout: BuildingLayout) =>
  round(layout.cages.reduce((sum, { footprint }) => sum + footprint.width * footprint.depth, 0) + balconiesArea(layout));

/** Le contour au sol de chaque cage, par bâtiment. */
export const buildingQuads = (layout: BuildingLayout) =>
  layout.buildings.map((building) => ({
    building,
    quads: layout.cages
      .filter((c) => c.building === building.index)
      .map((c) => cornersOnSite(building, c.footprint).map(({ x, z }): SitePoint => ({ x, y: z }))),
  }));

/** Les distances et l'emprise : rapide, sans chercher la place des voitures. */
export function measureBuildings(site: Site, layout: BuildingLayout) {
  const edges = siteEdges(site);
  const bodies = buildingQuads(layout);
  const nearest = (list: readonly SiteEdge[], quads: readonly SitePoint[][]) => Math.min(...list.flatMap((e) => quads.map((q) => distanceToEdge(q, e.a, e.b))));
  const out = Math.max(0, ...bodies.flatMap(({ quads }) => quads.map((q) => overhang(site.outline, q))));
  const to = (list: readonly SiteEdge[]) =>
    list.length === 0 ? null : round(Math.min(...bodies.map(({ quads }) => nearest(list, quads))));
  const boundaries = edges.filter((e) => !e.street);
  const taken = site.keepOut.map(({ label, outline }) => ({
    label,
    area: bodies.flatMap(({ quads }) => quads).reduce((sum, q) => sum + (distanceBetween(q, outline) > 0 ? 0 : regionsArea(overlap(q, { outer: outline, holes: [] }))), 0),
  })).filter((z) => z.area > 0.1);
  const gaps = bodies.flatMap((a, i) => bodies.slice(i + 1).map((b) => Math.min(...a.quads.flatMap((p) => b.quads.map((q) => distanceBetween(p, q))))));
  return {
    area: round(polygonArea(site.outline)),
    footprint: builtFootprint(layout),
    height: round(Math.max(0, ...layout.buildings.map((b) => heightOf(b.levels)))),
    overhang: round(out),
    trespass: { labels: taken.map((z) => z.label), area: round(taken.reduce((sum, z) => sum + z.area, 0)) },
    toStreet: to(edges.filter((e) => e.street)),
    toBoundary: to(boundaries),
    toBoundaryByHeight: boundaries.length === 0 ? null : round(Math.min(...bodies.map(({ building, quads }) => nearest(boundaries, quads) / heightOf(building.levels)))),
    gap: gaps.length === 0 ? null : round(Math.min(...gaps)),
  };
}
export type BuildingsMeasure = ReturnType<typeof measureBuildings>;

/** Places demandées par les consignes. Sans consigne sur le stationnement : aucune. */
export function spacesNeeded(program: Pick<Program, "requirements" | "units">): number {
  const perUnit = findRequirement(program.requirements, "parking_per_unit")?.min ?? 0;
  const absolute = findRequirement(program.requirements, "parking_spaces")?.min ?? 0;
  return Math.max(Math.ceil(perUnit * program.units.length - 1e-9), absolute);
}

type SiteProgram = Pick<Program, "requirements" | "units">;

/** `quick` : s'arrête à la première entrée de véhicules qui convient. Pour l'étude, qui mesure des dizaines de solutions. */
export function measureSite(program: SiteProgram, site: Site, layout: BuildingLayout, quick = false): SiteMeasure {
  const buildings = measureBuildings(site, layout);
  const needed = spacesNeeded(program);
  const edges = siteEdges(site);
  const street = mainStreet(edges);
  const grid = gridOver(site.outline);
  const bodies = buildingQuads(layout).flatMap((b) => b.quads);
  const covered = new Uint8Array(grid.cols * grid.rows);
  for (const quad of bodies) paint(grid, covered, quad);

  const entry = ({ edge, at }: Access) => pointOnEdge(edges[edge], at);
  /** Les carrés où l'on peut passer avec cette largeur, plus l'entrée, percée dans la limite. */
  const passable = (width: number, access: Access, obstacles: (mask: Uint8Array) => void) => {
    const mask = interiorMask(grid, site.outline, width / 2);
    obstacles(mask);
    const { inward } = edges[access.edge];
    const mouth = entry(access);
    // On entre droit, sur la largeur de la voie.
    for (let d = grid.cell / 2; d < width / 2 + grid.cell * 2; d += grid.cell / 2) {
      const index = cellAt(grid, add(mouth, inward, d));
      if (index >= 0 && !covered[index]) mask[index] = 1;
    }
    return { mask, start: cellAt(grid, add(mouth, inward, grid.cell)) };
  };

  // ───────────── Stationnement ─────────────
  let best = { bays: [] as ParkingBay[], lanes: [] as Ribbon[], spaces: 0, entry: null as SitePoint | null, reachable: needed === 0 };
  let undergroundLevels = 0;
  const vehicleOptions: Access[] = site.vehicleAccess
    ? [site.vehicleAccess]
    : [SITE_DRAWING.lane / street.length, 1 - SITE_DRAWING.lane / street.length, 0.5].map((at) => ({ edge: street.index, at: Math.max(0.02, Math.min(0.98, at)) }));

  if (needed > 0 && site.parking === "underground") {
    const perLevel = Math.floor(buildings.footprint / SITE_DRAWING.undergroundSpace);
    const spaces = Math.min(needed, perLevel * SITE_DRAWING.undergroundLevels);
    undergroundLevels = perLevel === 0 ? 0 : Math.ceil(spaces / perLevel);
    for (const access of vehicleOptions) {
      const { mask, start } = passable(SITE_DRAWING.lane, access, (m) => bodies.forEach((quad) => paint(grid, m, quad, 0, SITE_DRAWING.lane / 2 - 0.2)));
      const cost = flood(grid, mask, start);
      // La rampe part du point accessible le plus proche contre une façade.
      let ramp = -1;
      for (let i = 0; i < cost.length; i++) {
        if (!Number.isFinite(cost[i]) || (ramp >= 0 && cost[i] >= cost[ramp])) continue;
        const p = cellCenter(grid, i);
        if (bodies.some((quad) => quad.some((a, j) => distanceToSegment(p, a, quad[(j + 1) % 4]) < SITE_DRAWING.lane / 2 + grid.cell))) ramp = i;
      }
      if (ramp < 0) continue;
      const path = pathFrom(grid, mask, cost, ramp);
      if (best.reachable && cost[ramp] >= lengthOf(best.lanes)) continue;
      best = { bays: [], lanes: [{ points: [...path, entry(access)], width: SITE_DRAWING.lane }], spaces, entry: entry(access), reachable: true };
    }
    if (!best.reachable) best = { ...best, spaces: 0 };
  } else if (needed > 0) {
    for (const access of vehicleOptions) {
      const placed = placeParking(needed, access);
      if (placed.spaces > best.spaces || (placed.spaces === best.spaces && placed.spaces > 0 && lengthOf(placed.lanes) < lengthOf(best.lanes) - 1)) {
        best = { ...placed, entry: entry(access), reachable: true };
      }
      if (best.spaces >= needed && (quick || lengthOf(best.lanes) < 12)) break;
    }
  }

  /** Pose les places rangée par rangée, là où il en tient le plus et où une voiture peut entrer. */
  function placeParking(target: number, access: Access) {
    const { spaceLength, aisle, lane } = SITE_DRAWING;
    const bays: ParkingBay[] = [];
    const lanes: Ribbon[] = [];
    const taken = interiorMask(grid, site.outline, SITE_DRAWING.parkingToBoundary);
    bodies.forEach((quad) => paint(grid, taken, quad, 0, SITE_DRAWING.parkingToBuilding));
    site.keepOut.forEach((zone) => paint(grid, taken, zone.outline, 0));
    const { mask, start } = passable(lane, access, (m) => bodies.forEach((quad) => paint(grid, m, quad, 0, lane / 2)));
    let spaces = 0;
    while (spaces < target && bays.length < 6) {
      const cost = flood(grid, mask, start);
      const bay = bestBay(target - spaces, taken, cost);
      if (!bay) break;
      const { mouth, ...rest } = bay;
      bays.push(rest);
      spaces += rest.spaces;
      const path = pathFrom(grid, mask, cost, cellAt(grid, mouth));
      if (path.length > 1) lanes.push({ points: [aislePoint(rest, mouth), ...path, entry(access)], width: lane });
      const depth = rest.double ? 2 * spaceLength + aisle : spaceLength + aisle;
      const quad = quadAt(rest.center, rest.angle, rest.length, depth);
      // Les places ferment le passage ; l'allée reste ouverte.
      paint(grid, taken, quad, 0, 1);
      paint(grid, mask, quad, 0, 0.3);
      const middle = rest.double ? rest.center : add(rest.center, direction(rest.angle + 90), spaceLength / 2);
      paint(grid, mask, quadAt(middle, rest.angle, rest.length + 1.5, 2.2), 1);
      // La voie d'accès n'est plus disponible pour d'autres places.
      for (const { points } of lanes.slice(-1)) points.slice(1).forEach((p, i) => paint(grid, taken, ribbonQuad(points[i], p, lane), 0));
    }
    return { bays, lanes, spaces };
  }

  function bestBay(target: number, free: Uint8Array, cost: Float64Array): (ParkingBay & { mouth: SitePoint }) | null {
    const { spaceWidth, spaceLength, aisle } = SITE_DRAWING;
    const reach = Math.hypot(grid.cols, grid.rows) * grid.cell;
    const center = cellCenter(grid, Math.floor(grid.rows / 2) * grid.cols + Math.floor(grid.cols / 2));
    const step = Math.max(1, reach / 90);
    let found: { score: number; bay: ParkingBay & { mouth: SitePoint } } | null = null;
    const angles = [...new Set([street.angle, street.angle + 90, ...layout.buildings.map((b) => b.angle)].map((a) => ((a % 180) + 180) % 180))];
    for (const base of angles) {
      // Une rangée simple se retourne : les places d'un côté de l'allée, ou de l'autre.
      for (const [double, angle] of [[true, base], [false, base], [false, base + 180]] as const) {
        const [u, v] = [direction(angle), direction(angle + 90)];
        const depth = double ? 2 * spaceLength + aisle : spaceLength + aisle;
        const rows = double ? 2 : 1;
        for (let t = -reach / 2; t <= reach / 2; t += step) {
          let from: number | null = null;
          for (let s = -reach / 2; s <= reach / 2 + step; s += step) {
            const isFree = s <= reach / 2 && slabFree(center.x + u.x * s + v.x * t, center.y + u.y * s + v.y * t, v.x, v.y, depth, free);
            if (isFree && from === null) from = s;
            if (isFree || from === null) continue;
            const [start, end] = [from, s - step];
            from = null;
            const count = Math.min(Math.floor((end - start) / spaceWidth), Math.ceil(target / rows));
            if (count < 2 && target > 2) continue;
            if (count < 1) continue;
            const length = count * spaceWidth;
            // Contre l'une ou l'autre extrémité de la place libre : au plus près de l'entrée.
            for (const at of new Set([start + length / 2, end - length / 2])) {
              const bay = { center: add(add(center, u, at), v, t), angle, length, double, spaces: Math.min(count * rows, target) };
              for (const side of [-1, 1]) {
                const lineCenter = double ? bay.center : add(bay.center, v, spaceLength / 2);
                const mouth = add(lineCenter, u, side * (length / 2 + 1.5));
                const index = cellAt(grid, mouth);
                if (index < 0 || !Number.isFinite(cost[index])) continue;
                const score = bay.spaces * 10 - cost[index] * 0.35 - (double ? 0 : length * 0.1);
                if (!found || score > found.score + 1e-6) found = { score, bay: { ...bay, mouth } };
              }
            }
          }
        }
      }
    }
    return found?.bay ?? null;
  }
  /** Tranche d'un mètre de large, en travers : libre sur toute la profondeur ? Écrit sans objet intermédiaire, pour la vitesse. */
  function slabFree(x: number, y: number, dx: number, dy: number, depth: number, free: Uint8Array): boolean {
    const { x0, y0, cell, cols, rows } = grid;
    const samples = Math.ceil(depth / Math.max(1.2, cell));
    for (let i = 0; i <= samples; i++) {
      const d = (i / samples - 0.5) * depth;
      const [c, r] = [Math.floor((x + dx * d - x0) / cell), Math.floor((y + dy * d - y0) / cell)];
      if (c < 0 || r < 0 || c >= cols || r >= rows || free[r * cols + c] === 0) return false;
    }
    return true;
  }

  // ───────────── Allées piétonnes ─────────────
  const doors = layout.cages.map(({ building, core }) => {
    const owner = layout.buildings.find((b) => b.index === building)!;
    const { x, z } = toSite(owner, { x: core.x, z: core.z + core.depth / 2 + 1.2 });
    return { x, y: z };
  });
  // Sans indication, l'entrée des piétons est au milieu de la rue ; à l'écart des voitures si elles y passent déjà.
  const aside = SITE_DRAWING.lane * 1.3;
  const entrances = [0, 1, -1].map((way): Access => ({ edge: street.index, at: Math.max(0.05, Math.min(0.95, 0.5 + (way * aside) / street.length)) }));
  const isClear = (access: Access) => !best.entry || distance(entry(access), best.entry) > aside - 0.5;
  const toDoor = (access: Access) => Math.min(...doors.map((door) => distance(door, entry(access))));
  const pedestrian = site.pedestrianAccess ?? (isClear(entrances[0]) ? entrances[0] : (entrances.slice(1).filter(isClear).sort((a, b) => toDoor(a) - toDoor(b))[0] ?? entrances[0]));
  const walk = passable(SITE_DRAWING.path, pedestrian, (m) => {
    bodies.forEach((quad) => paint(grid, m, quad, 0, 0.6));
    for (const bay of best.bays) {
      // On traverse l'allée du parc de stationnement, pas les places.
      const depth = bay.double ? 2 * SITE_DRAWING.spaceLength + SITE_DRAWING.aisle : SITE_DRAWING.spaceLength + SITE_DRAWING.aisle;
      paint(grid, m, quadAt(bay.center, bay.angle, bay.length, depth), 0);
    }
  });
  const steps = flood(grid, walk.mask, walk.start);
  const paths = doors.flatMap((door): Ribbon[] => {
    const points = pathFrom(grid, walk.mask, steps, cellAt(grid, door));
    return points.length > 1 ? [{ points: [...points, entry(pedestrian)], width: SITE_DRAWING.path }] : [];
  });

  // ───────────── Ce qui reste vert ─────────────
  const mineral = new Uint8Array(grid.cols * grid.rows);
  bodies.forEach((quad) => paint(grid, mineral, quad));
  for (const { points, width } of [...best.lanes, ...paths]) points.slice(1).forEach((p, i) => paint(grid, mineral, ribbonQuad(points[i], p, width)));
  for (const bay of best.bays) paint(grid, mineral, bayQuad(bay));
  for (const unit of layout.units) {
    if (unit.floor !== 0) continue;
    const owner = layout.buildings.find((b) => b.index === unit.building)!;
    const { x, width } = livingBay(unit);
    const z = unit.z + (unit.side === "front" ? 1 : -1) * (unit.depth / 2 + SITE_DRAWING.terrace / 2);
    paint(grid, mineral, cornersOnSite(owner, { x, z, width, depth: SITE_DRAWING.terrace }).map((p) => ({ x: p.x, y: p.z })));
  }
  const inside = interiorMask(grid, site.outline, 0);
  let [soft, all] = [0, 0];
  inside.forEach((value, i) => {
    if (!value) return;
    all += 1;
    if (!mineral[i]) soft += 1;
  });

  return {
    ...buildings,
    spacesNeeded: needed,
    spaces: best.spaces,
    undergroundLevels,
    green: Math.round(all === 0 ? 0 : (soft / all) * buildings.area),
    bays: best.bays,
    lanes: best.lanes,
    paths,
    vehicleEntry: best.entry,
    pedestrianEntry: entry(pedestrian),
    reachable: best.reachable,
  };
}

const lengthOf = (ribbons: readonly Ribbon[]) => ribbons.reduce((sum, { points }) => sum + points.slice(1).reduce((n, p, i) => n + distance(points[i], p), 0), 0);
/** Le tronçon d'une voie, un peu prolongé pour que les angles se rejoignent. */
export function ribbonQuad(a: SitePoint, b: SitePoint, width: number): SitePoint[] {
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return quadAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, angle, distance(a, b) + width * 0.4, width);
}
export const bayQuad = ({ center, angle, length, double }: ParkingBay) =>
  quadAt(center, angle, length, double ? 2 * SITE_DRAWING.spaceLength + SITE_DRAWING.aisle : SITE_DRAWING.spaceLength + SITE_DRAWING.aisle);
/** L'entrée de l'allée, au bord de la rangée. */
function aislePoint(bay: ParkingBay, mouth: SitePoint): SitePoint {
  const along = direction(bay.angle);
  const side = (mouth.x - bay.center.x) * along.x + (mouth.y - bay.center.y) * along.y > 0 ? -1 : 1;
  return add(mouth, along, side * 1.6);
}
