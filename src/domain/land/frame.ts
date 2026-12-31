import type { SitePoint } from "../site/schema";

/** Un point de la carte : longitude, puis latitude, en degrés. */
export type LonLat = readonly [number, number];
export interface Anchor {
  lon: number;
  lat: number;
}

/** L'ellipsoïde GRS 80, celle des coordonnées officielles françaises. */
const [A, E2] = [6_378_137, 0.006_694_380_022_9];
const RAD = Math.PI / 180;

/**
 * Passe de la carte au plan, en mètres, autour d'un point. Le nord est en haut du plan.
 * À l'échelle d'un terrain, la Terre est plate : l'erreur reste sous le centimètre à 200 m.
 */
export function frameAt({ lon, lat }: Anchor) {
  const flat = 1 - E2 * Math.sin(lat * RAD) ** 2;
  const perLon = (A / Math.sqrt(flat)) * Math.cos(lat * RAD) * RAD;
  const perLat = ((A * (1 - E2)) / flat ** 1.5) * RAD;
  return {
    toPlan: ([x, y]: LonLat): SitePoint => ({ x: (x - lon) * perLon, y: (lat - y) * perLat }),
    toMap: ({ x, y }: SitePoint): LonLat => [lon + x / perLon, lat - y / perLat],
  };
}

/** Le rectangle de la carte qui entoure ces points, élargi de `margin` mètres : ouest, sud, est, nord. */
export type Bounds = readonly [number, number, number, number];
export function boundsOf(points: readonly LonLat[], margin = 0): Bounds {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  const [west, south, east, north] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const { toMap } = frameAt({ lon: (west + east) / 2, lat: (south + north) / 2 });
  const [origin, corner] = [toMap({ x: 0, y: 0 }), toMap({ x: margin, y: -margin })];
  const [dx, dy] = [corner[0] - origin[0], corner[1] - origin[1]];
  return [west - dx, south - dy, east + dx, north + dy];
}
