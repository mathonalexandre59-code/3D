import { distanceToSegment, insidePolygon, polygonArea } from "../site/geometry";
import { plotFrom, type MapParcel } from "./facts";
import { frameAt, type Anchor } from "./frame";
import type { MapShape } from "./service";

/** Ce que l'on montre pendant le choix : la surface réunie, ou ce qui empêche de réunir. */
export function gatherShapes(shapes: readonly MapShape[]): { area: number; problem: string | null } {
  const reading = plotFrom(shapes.map((s): MapParcel => ({ ...s, commune: { code: s.id.slice(0, 5), name: "" } })));
  if (reading.ok) return { area: polygonArea(reading.plot.outline), problem: null };
  return { area: shapes.reduce((sum, s) => sum + (s.area ?? 0), 0), problem: reading.message };
}

/**
 * La parcelle où se trouve un point. Une adresse est souvent posée sur le trottoir : on prend alors la
 * parcelle la plus proche, à moins de `reach` mètres.
 */
export function parcelAt(shapes: readonly MapShape[], at: Anchor, reach = 15): MapShape | null {
  const { toPlan } = frameAt(at);
  const origin = { x: 0, y: 0 };
  let best: { shape: MapShape; away: number } | null = null;
  for (const shape of shapes) {
    for (const ring of shape.rings) {
      const placed = ring.map(toPlan);
      if (insidePolygon(placed, origin)) return shape;
      const away = Math.min(...placed.map((a, i) => distanceToSegment(origin, a, placed[(i + 1) % placed.length])));
      if (away <= reach && (!best || away < best.away)) best = { shape, away };
    }
  }
  return best?.shape ?? null;
}

/** Le cadastre découpe Paris, Lyon et Marseille en arrondissements ; le projet, lui, est dans la commune. */
export function communeOfParcel(code: string): string {
  if (/^751\d\d$/.test(code)) return "75056";
  if (/^6938\d$/.test(code)) return "69123";
  if (/^132[01]\d$/.test(code)) return "13055";
  return code;
}
