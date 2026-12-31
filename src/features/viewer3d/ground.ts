import { BALCONY_DEPTH, livingBay, toSite, type BuildingLayout } from "@/domain/building";
import {
  SITE_DRAWING,
  add,
  bayQuad,
  buildingQuads,
  direction,
  distance,
  distanceToSegment,
  insidePolygon,
  overlap,
  mainStreet,
  ribbonQuad,
  siteEdges,
  signedArea,
  unite,
  type Region,
  type Ribbon,
  type Site,
  type SiteMeasure,
  type SitePoint,
} from "@/domain/site";
import { varies, type Box, type Tree } from "./geometry";

/**
 * Le terrain du projet, prêt à dessiner. Parcelle, rues, places, voies et allées viennent des mesures
 * du moteur ; seuls les arbres, les voitures et les passants sont un décor.
 */
export interface Ground {
  /** Le socle de la maquette : la parcelle et ses abords. */
  plate: { x: number; z: number; width: number; depth: number };
  lawn: SitePoint[];
  limits: Box[];
  roads: Box[];
  sidewalks: Box[];
  dashes: Box[];
  lanes: Box[];
  paths: Box[];
  marks: Box[];
  cars: Box[];
  cabins: Box[];
  /** Entrée du stationnement en sous-sol. */
  ramps: Box[];
  terraces: Box[];
  trees: Tree[];
  people: { x: number; z: number }[];
  /** Terrain choisi sur la carte : les parcelles voisines, coupées au bord du socle. Entre elles, la rue. */
  plots: Region[];
  neighbours: Neighbour[];
  /** Où poser la flèche du nord sur le socle : au premier plan, à côté des rues. */
  compass: { x: number; z: number };
}

/** Un bâtiment voisin, tel que relevé par l'IGN : un volume simple, sans façade inventée. */
export interface Neighbour {
  region: Region;
  /** `null` : hauteur inconnue. Il est alors dessiné à plat. */
  height: number | null;
  center: SitePoint;
  /** Distance du centre au coin le plus loin. */
  radius: number;
}

/** Distance d'un point à une forme ; zéro s'il est dedans. */
const toShape = (p: SitePoint, shape: readonly SitePoint[]) =>
  insidePolygon(shape, p) ? 0 : Math.min(...shape.map((a, i) => distanceToSegment(p, a, shape[(i + 1) % shape.length])));

const ABOUT = 15;
/** Avec les vrais voisins, il en faut assez pour comprendre où l'on est. */
export const ABOUT_WITH_NEIGHBOURS = 32;
const SIDEWALK = 2;
const ROAD = 6;

/** Un tronçon au sol, entre deux points. */
function strip(a: SitePoint, b: SitePoint, width: number, top: number, extra = 0): Box {
  return {
    position: [(a.x + b.x) / 2, top / 2, (a.y + b.y) / 2],
    size: [distance(a, b) + extra, top, width],
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
  };
}
const strips = (ribbons: readonly Ribbon[], top: number) =>
  ribbons.flatMap(({ points, width }) => points.slice(1).map((b, i) => strip(points[i], b, width, top, width * 0.4)));

export function groundOf(site: Site, layout: BuildingLayout, measure: SiteMeasure): Ground {
  const xs = site.outline.map((p) => p.x);
  const ys = site.outline.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const about = site.land ? ABOUT_WITH_NEIGHBOURS : ABOUT;
  const plate = { x: (x0 + x1) / 2, z: (y0 + y1) / 2, width: x1 - x0 + 2 * about, depth: y1 - y0 + 2 * about };
  const edges = siteEdges(site);

  // ───────────── Rues et limites ─────────────
  const roads: Box[] = [];
  const sidewalks: Box[] = [];
  const dashes: Box[] = [];
  const limits: Box[] = [];
  /** Jusqu'où une rue se prolonge au-delà de la parcelle : au bord du socle, sans jamais rentrer sur le terrain. */
  const run = (from: SitePoint, along: SitePoint): number => {
    const reach = (at: number, way: number, middle: number, half: number) => (Math.abs(way) < 1e-6 ? Infinity : (middle + Math.sign(way) * half - at) / way);
    const most = Math.max(0, Math.min(reach(from.x, along.x, plate.x, plate.width / 2), reach(from.y, along.y, plate.z, plate.depth / 2)) - (Math.abs(along.x * along.y) > 1e-3 ? ROAD / 2 : 0));
    for (let t = 1; t <= most; t++) if (insidePolygon(site.outline, add(from, along, t))) return Math.max(0, t - ROAD);
    return most;
  };
  for (const { index, a, b, inward, street, length: side } of edges) {
    if (!street) {
      limits.push({ ...strip(a, b, 0.14, 0.9), position: [(a.x + b.x) / 2, 0.45, (a.y + b.y) / 2] });
      continue;
    }
    // La vraie rue est l'espace laissé libre entre les parcelles : rien à dessiner.
    if (site.land) continue;
    const shift = (p: SitePoint, by: number) => add(p, inward, -by);
    const along = { x: (b.x - a.x) / side, y: (b.y - a.y) / side };
    // Deux rues qui se suivent se rejoignent au coin.
    const next = edges[(index + 1) % edges.length].street;
    const previous = edges[(index - 1 + edges.length) % edges.length].street;
    const ends = (by: number) => [
      add(shift(a, by), along, -(previous ? by + ROAD / 2 : run(shift(a, by), { x: -along.x, y: -along.y }))),
      add(shift(b, by), along, next ? by + ROAD / 2 : run(shift(b, by), along)),
    ] as const;
    sidewalks.push(strip(...ends(SIDEWALK / 2), SIDEWALK, 0.1));
    const middle = ends(SIDEWALK + ROAD / 2);
    roads.push(strip(...middle, ROAD, 0.03));
    const length = distance(...middle);
    for (let at = 1.5; at < length - 2; at += 5) dashes.push(strip(add(middle[0], along, at), add(middle[0], along, at + 2.2), 0.16, 0.05));
  }

  // ───────────── Stationnement ─────────────
  const lanes = strips(measure.lanes, 0.05);
  const marks: Box[] = [];
  const cars: Box[] = [];
  const cabins: Box[] = [];
  for (const bay of measure.bays) {
    const along = direction(bay.angle);
    const across = direction(bay.angle + 90);
    const { spaceWidth, spaceLength, aisle } = SITE_DRAWING;
    lanes.push({ position: [bay.center.x, 0.025, bay.center.y], size: [bay.length, 0.05, bay.double ? 2 * spaceLength + aisle : spaceLength + aisle], angle: bay.angle });
    const rows = bay.double ? [-(aisle + spaceLength) / 2, (aisle + spaceLength) / 2] : [-aisle / 2];
    const perRow = Math.round(bay.length / spaceWidth);
    let left = bay.spaces;
    for (const row of rows) {
      for (let i = 0; i <= perRow; i++) {
        const p = add(add(bay.center, along, i * spaceWidth - bay.length / 2), across, row);
        marks.push({ position: [p.x, 0.06, p.y], size: [0.12, 0.02, spaceLength], angle: bay.angle });
        if (i === perRow || left-- <= 0) continue;
        // Une partie des places reste vide : on voit qu'elles sont dessinées une par une.
        const c = add(p, along, spaceWidth / 2);
        if (varies(c.x, c.y) > 0.62) continue;
        cars.push({ position: [c.x, 0.55, c.y], size: [1.75, 0.75, 4.1], angle: bay.angle });
        cabins.push({ position: [c.x, 1.15, c.y], size: [1.5, 0.55, 2.1], angle: bay.angle });
      }
    }
  }
  const ramps: Box[] = [];
  if (site.parking === "underground" && measure.undergroundLevels > 0) {
    for (const { points, width } of measure.lanes) {
      const [before, end] = points.slice(-2);
      if (end) ramps.push({ ...strip(before, end, width, 0.08), position: [end.x, 0.06, end.y], size: [3.2, 0.08, width - 0.4] });
    }
  }

  // ───────────── Terrasses du rez-de-chaussée ─────────────
  const terraces = layout.units
    .filter((u) => u.floor === 0)
    .map((unit): Box => {
      const building = layout.buildings.find((b) => b.index === unit.building)!;
      const side = unit.side === "front" ? 1 : -1;
      const bay = livingBay(unit);
      const p = toSite(building, { x: bay.x, z: unit.z + side * (unit.depth / 2 + SITE_DRAWING.terrace / 2) });
      return { position: [p.x, 0.04, p.z], size: [bay.width, 0.08, SITE_DRAWING.terrace], angle: building.angle };
    });

  // ───────────── Arbres : seulement dans les espaces verts mesurés ─────────────
  const quads = buildingQuads(layout).flatMap(({ quads }) => quads);
  const paved = [
    ...measure.bays.map(bayQuad),
    ...[...measure.lanes, ...measure.paths].flatMap(({ points, width }) => points.slice(1).map((b, i) => ribbonQuad(points[i], b, width))),
  ];
  const trees: Tree[] = [];
  const spacing = Math.max(7.5, Math.sqrt(measure.area) / 9);
  for (let y = y0 + 3; y < y1 - 1; y += spacing) {
    for (let x = x0 + 3; x < x1 - 1; x += spacing) {
      const p = { x: x + (varies(x, y) - 0.5) * 4, y: y + (varies(y, x) - 0.5) * 4 };
      if (!insidePolygon(site.outline, p) || edges.some(({ a, b }) => distanceToSegment(p, a, b) < 2.6)) continue;
      if (quads.some((q) => toShape(p, q) < 2.8 + BALCONY_DEPTH) || paved.some((q) => toShape(p, q) < 1.6)) continue;
      trees.push({ x: p.x, z: p.y, scale: 0.75 + varies(p.x, p.y) * 0.35, variety: varies(p.y, p.x) });
    }
  }
  const people = [
    ...measure.paths.flatMap(({ points }) => points.slice(-1).map((p) => ({ x: p.x + 0.4, z: p.y }))),
    { x: measure.pedestrianEntry.x + 1.4, z: measure.pedestrianEntry.y },
  ];

  const { plots, neighbours } = surroundingsOf(site, plate);

  const street = mainStreet(edges);
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: plate.x + sx * (plate.width / 2 - 4), y: plate.z + sy * (plate.depth / 2 - 4) })));
  const seen = (p: SitePoint) => {
    const isOnRoad = roads.some(({ position: [x, , z], size: [length], angle = 0 }) => distanceToSegment(p, add({ x, y: z }, direction(angle), -length / 2), add({ x, y: z }, direction(angle), length / 2)) < ROAD / 2 + 2.2);
    const isCovered = neighbours.some(({ region }) => toShape(p, region.outer) < 3);
    return -(p.x * street.inward.x + p.y * street.inward.y) - (isOnRoad || isCovered ? 10_000 : 0);
  };
  const compass = corners.reduce((best, p) => (seen(p) > seen(best) + 0.01 ? p : best));

  return {
    plate,
    compass: { x: compass.x, z: compass.y },
    // Dans le sens attendu par le dessin : vu de dessus, le contour doit tourner dans le bon sens.
    lawn: signedArea(site.outline) > 0 ? site.outline : [...site.outline].reverse(),
    limits, roads, sidewalks, dashes, lanes, plots, neighbours,
    paths: strips(measure.paths, 0.07),
    marks, cars, cabins, ramps, terraces, trees, people,
  };
}

/** Les voisins relevés, coupés au contour arrondi du socle. */
function surroundingsOf({ land }: Site, { x, z, width, depth }: Ground["plate"]): Pick<Ground, "plots" | "neighbours"> {
  if (!land) return { plots: [], neighbours: [] };
  const radius = 3;
  const [w, d] = [width / 2 - 0.02, depth / 2 - 0.02];
  const frame = [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([sx, sy], corner) =>
    [0, 22.5, 45, 67.5, 90].map((step) => {
      const { x: cos, y: sin } = direction(corner * 90 + step);
      return { x: x + sx * (w - radius) + cos * radius, y: z + sy * (d - radius) + sin * radius };
    }),
  );
  const cut = (shape: readonly SitePoint[]) => overlap(shape, { outer: frame, holes: [] });
  const neighbours = land.around.buildings.flatMap(({ outline, height }) =>
    cut(outline).map((region): Neighbour => {
      const { outer } = region;
      const center = { x: outer.reduce((sum, p) => sum + p.x, 0) / outer.length, y: outer.reduce((sum, p) => sum + p.y, 0) / outer.length };
      return { region, height, center, radius: Math.max(...outer.map((p) => distance(p, center))) };
    }),
  );
  return { plots: unite(land.around.parcels).flatMap(({ outer }) => cut(outer)), neighbours };
}
