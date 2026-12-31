import type { SitePoint } from "../site/schema";
import { frameAt, type Anchor } from "./frame";

/** Une image de la carte, et sa place sur le plan du terrain, en mètres. */
export interface Tile {
  z: number;
  x: number;
  y: number;
  at: SitePoint;
  width: number;
  height: number;
}
const RAD = Math.PI / 180;
/** Au-delà, l'IGN n'a pas de photo plus précise. */
const FINEST = 19;
const MOST = 40;

/** Les images à demander pour couvrir une partie du plan, aussi fines que possible sans en demander trop. */
export function tilesOver(anchor: Anchor, frame: { x: number; y: number; width: number; height: number }): Tile[] {
  const { toPlan, toMap } = frameAt(anchor);
  const [west, north] = toMap({ x: frame.x, y: frame.y });
  const [east, south] = toMap({ x: frame.x + frame.width, y: frame.y + frame.height });
  for (let z = FINEST; z > 10; z--) {
    const n = 2 ** z;
    const col = (lon: number) => ((lon + 180) / 360) * n;
    const row = (lat: number) => ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * n;
    const [x0, x1, y0, y1] = [Math.floor(col(west)), Math.floor(col(east)), Math.floor(row(north)), Math.floor(row(south))];
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MOST) continue;
    const corner = (x: number, y: number) => toPlan([(x / n) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) / RAD]);
    return Array.from({ length: y1 - y0 + 1 }, (_, j) => Array.from({ length: x1 - x0 + 1 }, (_, i): Tile => {
      const [x, y] = [x0 + i, y0 + j];
      const [at, end] = [corner(x, y), corner(x + 1, y + 1)];
      return { z, x, y, at, width: end.x - at.x, height: end.y - at.y };
    })).flat();
  }
  return [];
}
