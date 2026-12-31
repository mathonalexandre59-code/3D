import { add, insidePolygon, polygonArea, siteEdges, type SiteEdge } from "../site/geometry";
import { outlineProblem, SITE_LIMITS, type SitePoint } from "../site/schema";
import { simplify, unite, type Region } from "../site/polygons";
import { distance, distanceToSegment } from "../site/geometry";

/**
 * Des parcelles du cadastre au terrain du projet : un seul contour, et les côtés qui donnent sur la
 * rue. Rien n'est redressé : seuls les points inutiles sont retirés.
 */
export type PlotResult =
  | { ok: true; outline: SitePoint[]; /** De combien le contour a été simplifié, en mètres. */ simplified: number; hasHoles: boolean }
  | { ok: false; message: string };

/** Deux parcelles qui se touchent au cadastre n'ont pas toujours exactement les mêmes points. En mètres. */
const SEAM = 0.35;

/** Recale les points d'une parcelle sur ceux, ou sur les côtés, des parcelles déjà posées. */
function sew(rings: readonly (readonly SitePoint[])[]): SitePoint[][] {
  const done: SitePoint[][] = [];
  for (const ring of rings) {
    const placed = ring.map((p): SitePoint => {
      let best = { point: p, away: SEAM };
      for (const other of done) for (const q of other) if (distance(p, q) < best.away) best = { point: q, away: distance(p, q) };
      return best.point;
    });
    const next = placed.filter((p, i) => distance(p, placed[(i + 1) % placed.length]) > 1e-6);
    // Un coin au milieu d'un côté voisin : ce côté passe désormais par ce point, et réciproquement.
    for (const other of done) {
      thread(other, next);
      thread(next, other);
    }
    done.push(next);
  }
  return done;
}
/** Fait passer les côtés d'une forme par les points d'une autre qui les touchent presque. */
function thread(ring: SitePoint[], through: readonly SitePoint[]) {
  for (const p of through) {
    if (ring.some((q) => distance(p, q) < 1e-6)) continue;
    const index = ring.findIndex((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return distance(p, a) > SEAM && distance(p, b) > SEAM && distanceToSegment(p, a, b) < SEAM;
    });
    if (index >= 0) ring.splice(index + 1, 0, p);
  }
}

const TOLERANCES = [0.05, 0.1, 0.2, 0.3, 0.5, 0.8, 1.2, 2];

/** Réunit des parcelles voisines en un seul terrain. */
export function mergeParcels(rings: readonly (readonly SitePoint[])[]): PlotResult {
  if (rings.length === 0) return { ok: false, message: "Choisissez au moins une parcelle." };
  const parts: Region[] = unite(sew(rings));
  if (parts.length === 0) return { ok: false, message: "Le contour de cette parcelle n'est pas utilisable. Dessinez le terrain à la main." };
  if (parts.length > 1) return { ok: false, message: "Ces parcelles ne se touchent pas. Choisissez des parcelles voisines, ou étudiez-les dans des projets séparés." };
  const [{ outer, holes }] = parts;
  for (const tolerance of TOLERANCES) {
    const outline = withoutShortSides(simplify(outer, tolerance)).map(({ x, y }) => ({ x: Math.round(x * 100) / 100 + 0, y: Math.round(y * 100) / 100 + 0 }));
    if (outline.length > SITE_LIMITS.maxPoints) continue;
    const problem = outlineProblem(outline);
    if (!problem) return { ok: true, outline, simplified: tolerance, hasHoles: holes.some((h) => polygonArea(h) > 1) };
    if (outline.length <= 4) return { ok: false, message: problem };
  }
  return { ok: false, message: "Le contour de cette parcelle est trop complexe. Dessinez le terrain à la main." };
}

/** Un côté de moins d'un mètre n'est pas utilisable : ses deux bouts n'en font plus qu'un. */
function withoutShortSides(ring: SitePoint[]): SitePoint[] {
  const kept = [...ring];
  for (let i = 0; i < kept.length && kept.length > 3; ) {
    const j = (i + 1) % kept.length;
    if (distance(kept[i], kept[j]) >= 1.02) {
      i += 1;
      continue;
    }
    const middle = { x: (kept[i].x + kept[j].x) / 2, y: (kept[i].y + kept[j].y) / 2 };
    kept[i] = middle;
    kept.splice(j, 1);
    i = 0;
  }
  return kept;
}

/**
 * Les côtés qui donnent sur le domaine public : juste au-delà, il n'y a pas de parcelle. C'est le plus
 * souvent une rue, parfois une place ou un cours d'eau : l'utilisateur vérifie.
 */
export function publicSides(outline: readonly SitePoint[], neighbours: readonly (readonly SitePoint[])[]): number[] {
  const isOpen = ({ a, b, inward, length }: SiteEdge) => {
    const samples = Math.max(3, Math.min(9, Math.round(length / 4)));
    let open = 0;
    for (let i = 0; i < samples; i++) {
      const t = 0.12 + (0.76 * i) / (samples - 1);
      const p = add({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, inward, -1.5);
      if (!neighbours.some((ring) => insidePolygon(ring, p))) open += 1;
    }
    return open / samples > 0.6;
  };
  return siteEdges({ outline: [...outline], streets: [] }).filter(isOpen).map((e) => e.index);
}
