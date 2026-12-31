import { difference, intersection, union, type Geom } from "polyclip-ts";
import { distance, distanceToSegment, insidePolygon, polygonArea } from "./geometry";
import { signedArea, type SitePoint } from "./schema";

type MultiPoly = ReturnType<typeof union>;

/** Réunir, croiser et découper des formes quelconques. Une forme peut être en plusieurs morceaux, et trouée. */
export interface Region {
  outer: SitePoint[];
  holes: SitePoint[][];
}

/** Au dixième de millimètre : deux formes voisines partagent alors exactement les mêmes points. */
const snap = (value: number) => Math.round(value * 10_000) / 10_000;
const toRing = (ring: readonly SitePoint[]): [number, number][] => ring.map(({ x, y }) => [snap(x), snap(y)]);
const toGeom = (region: Region): Geom => [toRing(region.outer), ...region.holes.map(toRing)];
const fromRing = (ring: readonly (readonly [number, number])[]): SitePoint[] => ring.slice(0, -1).map(([x, y]) => ({ x, y }));
const fromMulti = (multi: MultiPoly): Region[] => multi.map(([outer, ...holes]) => ({ outer: fromRing(outer), holes: holes.map(fromRing) }));
const plain = (outer: readonly SitePoint[]): Region => ({ outer: [...outer], holes: [] });

export const regionArea = ({ outer, holes }: Region) => polygonArea(outer) - holes.reduce((sum, h) => sum + polygonArea(h), 0);
export const regionsArea = (regions: readonly Region[]) => regions.reduce((sum, r) => sum + regionArea(r), 0);

/** Un morceau plus petit n'est qu'un reste de calcul. En m². */
const CRUMB = 0.05;
const clean = (multi: MultiPoly) => fromMulti(multi).filter((r) => regionArea(r) > CRUMB);

export function unite(shapes: readonly (readonly SitePoint[])[]): Region[] {
  const [first, ...rest] = shapes.map((s) => toGeom(plain(s)));
  return first ? clean(union(first, ...rest)) : [];
}
export function cutOut(shape: readonly SitePoint[], holes: readonly (readonly SitePoint[])[]): Region[] {
  return holes.length === 0 ? [plain(shape)] : clean(difference(toGeom(plain(shape)), ...holes.map((h) => toGeom(plain(h)))));
}
/** La partie d'une forme, trouée ou non, qui se trouve sur une autre. */
export const overlap = (shape: readonly SitePoint[], other: Region): Region[] => clean(intersection(toGeom(plain(shape)), toGeom(other)));

/** La partie d'une forme qui déborde de toutes les autres. */
export const outside = (shape: readonly SitePoint[], others: readonly Region[]): Region[] =>
  others.length === 0 ? [plain(shape)] : clean(difference(toGeom(plain(shape)), ...others.map(toGeom)));

/** Tout ce qui est à moins de `margin` d'un segment. */
export function around(a: SitePoint, b: SitePoint, margin: number, steps = 8): SitePoint[] {
  const start = Math.atan2(b.y - a.y, b.x - a.x);
  const cap = (at: SitePoint, from: number) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const angle = from + (Math.PI * i) / steps;
      return { x: at.x + Math.cos(angle) * margin, y: at.y + Math.sin(angle) * margin };
    });
  return [...cap(b, start - Math.PI / 2), ...cap(a, start + Math.PI / 2)];
}

/** Retire les sommets inutiles : ceux qui s'écartent de moins de `tolerance` du trait que l'on obtient sans eux. */
export function simplify(ring: readonly SitePoint[], tolerance: number): SitePoint[] {
  if (ring.length <= 3) return [...ring];
  // Les deux points les plus éloignés sont gardés : le contour est simplifié entre eux.
  const far = ring.reduce((best, p, i) => (distance(p, ring[0]) > distance(ring[best], ring[0]) ? i : best), 0);
  const reduce = (points: SitePoint[]): SitePoint[] => {
    const [a, b] = [points[0], points[points.length - 1]];
    let [index, most] = [-1, tolerance];
    for (let i = 1; i < points.length - 1; i++) {
      const away = distanceToSegment(points[i], a, b);
      if (away > most) [index, most] = [i, away];
    }
    return index < 0 ? [a, b] : [...reduce(points.slice(0, index + 1)).slice(0, -1), ...reduce(points.slice(index))];
  };
  const kept = [...reduce(ring.slice(0, far + 1)).slice(0, -1), ...reduce([...ring.slice(far), ring[0]]).slice(0, -1)];
  // Le point de départ n'est pas forcément un coin.
  const [before, after] = [kept[kept.length - 1], kept[1]];
  return kept.length > 3 && distanceToSegment(kept[0], before, after) <= tolerance ? kept.slice(1) : kept;
}

/** Un point franchement à l'intérieur : pour y écrire un nom. */
export function labelPoint(ring: readonly SitePoint[]): SitePoint {
  const area = signedArea(ring);
  const sum = ring.reduce(
    (total, p, i) => {
      const q = ring[(i + 1) % ring.length];
      const k = p.x * q.y - q.x * p.y;
      return { x: total.x + (p.x + q.x) * k, y: total.y + (p.y + q.y) * k };
    },
    { x: 0, y: 0 },
  );
  const center = { x: sum.x / (6 * area), y: sum.y / (6 * area) };
  if (insidePolygon(ring, center)) return center;
  // Une forme en L ou en U : on cherche, sur la ligne du milieu, le passage le plus large.
  const [ys, xs] = [ring.map((p) => p.y), ring.map((p) => p.x)];
  const y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-6;
  const cuts = ring.flatMap((a, i) => {
    const b = ring[(i + 1) % ring.length];
    return a.y > y !== b.y > y ? [a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)] : [];
  }).sort((a, b) => a - b);
  let best = { x: (Math.min(...xs) + Math.max(...xs)) / 2, width: 0 };
  for (let i = 0; i + 1 < cuts.length; i += 2) if (cuts[i + 1] - cuts[i] > best.width) best = { x: (cuts[i] + cuts[i + 1]) / 2, width: cuts[i + 1] - cuts[i] };
  return { x: best.x, y };
}
