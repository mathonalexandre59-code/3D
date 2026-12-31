import { polygonArea } from "./geometry";
import { MAX_SIZE } from "./point";
import { outlineProblem, signedArea, type SitePoint } from "./schema";

/*
 * Un terrain retracé par-dessus un plan importé (plan de masse, plan de géomètre). L'application ne lit
 * rien sur le plan : l'échelle vient d'une longueur donnée par l'utilisateur, la forme de ses clics.
 */
export interface TraceScale {
  a: SitePoint;
  b: SitePoint;
  /** Longueur réelle entre ces deux points. */
  meters: number;
}
export const traceRatio = ({ a, b, meters }: TraceScale) => meters / Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1e-9);

export interface TracedPlot {
  outline: SitePoint[];
  streets: number[];
  area: number;
  /** Pourquoi ce contour ne peut pas servir, ou `null`. */
  problem: string | null;
}
const cm = (n: number) => Math.round(n * 100) / 100;

/** Des clics sur la page au contour en mètres, dans le sens et l'origine de tous les terrains de l'application. */
export function tracedPlot(points: readonly SitePoint[], streets: readonly number[], scale: TraceScale): TracedPlot {
  const ratio = traceRatio(scale);
  const [x0, y0] = [Math.min(...points.map((p) => p.x)), Math.min(...points.map((p) => p.y))];
  const drawn = points.map((p) => ({ x: cm((p.x - x0) * ratio), y: cm((p.y - y0) * ratio) }));
  const isReversed = signedArea(drawn) < 0;
  const n = drawn.length;
  const outline = isReversed ? [...drawn].reverse() : drawn;
  return {
    outline,
    // À l'envers, le côté `i` se retrouve entre les points `n - 2 - i` et `n - 1 - i`.
    streets: (isReversed ? streets.map((i) => (2 * n - 2 - i) % n) : [...streets]).sort((a, b) => a - b),
    area: polygonArea(outline),
    problem: drawn.some((p) => p.x > MAX_SIZE || p.y > MAX_SIZE) ? `Le terrain dépasse ${MAX_SIZE} m : vérifiez l'échelle.` : outlineProblem(outline),
  };
}
