import { TOUCH, overlaps, type Area, type Point } from "./geometry";

/** front : la façade · back : le palier (ou la façade arrière) · left et right : les côtés. */
export type Side = "front" | "back" | "left" | "right";
export const SIDES = ["front", "back", "left", "right"] as const;
/** Vrai pour un mur parallèle à la façade. */
export const isAcross = (side: Side) => side === "front" || side === "back";

/** Le contour d'un logement : un rectangle, moins les parties qui n'en font pas partie. */
export interface Outline {
  width: number;
  depth: number;
  voids: readonly Area[];
}

/** Un pan du contour, vu de l'intérieur. `line` est sa face intérieure. */
export interface Edge {
  side: Side;
  line: number;
  from: number;
  to: number;
  /** Vrai si le mur tourne à cette extrémité en s'éloignant du logement : l'angle est alors à remplir. */
  corners: { from: boolean; to: boolean };
  /** Ce qu'il y a derrière avant de retrouver le logement, en mètres. */
  behind: number;
}

export const inVoid = (voids: readonly Area[], { x, y }: Point) => voids.some((v) => x > v.x0 && x < v.x1 && y > v.y0 && y < v.y1);

/** Valeurs triées, en confondant celles qui se touchent. */
export function cuts(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.filter((v, i) => i === 0 || v - sorted[i - 1] > TOUCH);
}
/** Les lignes d'un quadrillage qui va de 0 à `max`. */
export const gridLines = (values: number[], max: number) => [0, ...cuts(values.filter((v) => v > TOUCH && v < max - TOUCH)), max];

/** Le logement découpé en rectangles, sans les parties retirées. */
export function outlineCells({ width, depth, voids }: Outline): Area[] {
  const xs = gridLines(voids.flatMap((v) => [v.x0, v.x1]), width);
  const ys = gridLines(voids.flatMap((v) => [v.y0, v.y1]), depth);
  return ys.slice(1).flatMap((y1, j) =>
    xs.slice(1).flatMap((x1, i) => {
      const cell = { x0: xs[i], x1, y0: ys[j], y1 };
      return inVoid(voids, { x: (cell.x0 + x1) / 2, y: (cell.y0 + y1) / 2 }) ? [] : [cell];
    }),
  );
}

/** Les pans du contour, réunis quand ils se suivent. */
export function edgesOf(outline: Outline): Edge[] {
  const { width, depth, voids } = outline;
  if (voids.length === 0) {
    const corners = { from: true, to: true };
    return SIDES.map((side) => ({
      side, from: 0, to: isAcross(side) ? width : depth, line: side === "back" ? depth : side === "right" ? width : 0, corners, behind: Infinity,
    }));
  }
  const cells = outlineCells(outline);
  const has = (x: number, y: number) => cells.some((c) => x > c.x0 && x < c.x1 && y > c.y0 && y < c.y1);
  const found = cells.flatMap((c) =>
    SIDES.flatMap((side): Edge[] => {
      const across = isAcross(side);
      const outward = side === "front" || side === "left" ? -1 : 1;
      const line = { front: c.y0, back: c.y1, left: c.x0, right: c.x1 }[side];
      const [from, to] = across ? [c.x0, c.x1] : [c.y0, c.y1];
      const middle = (from + to) / 2;
      const at = (along: number, away: number) => (across ? has(along, line + away) : has(line + away, along));
      if (at(middle, 0.001 * outward)) return [];
      // Le logement peut se retrouver plus loin, de l'autre côté d'une partie retirée.
      const beyond = cells
        .filter((o) => (across ? middle > o.x0 && middle < o.x1 : middle > o.y0 && middle < o.y1))
        .map((o) => (outward > 0 ? (across ? o.y0 : o.x0) - line : line - (across ? o.y1 : o.x1)))
        .filter((d) => d > TOUCH);
      return [{ side, line, from, to, corners: { from: !at(from - 0.001, -0.001 * outward), to: !at(to + 0.001, -0.001 * outward) }, behind: Math.min(Infinity, ...beyond) }];
    }),
  );
  const merged: Edge[] = [];
  for (const edge of found.sort((a, b) => SIDES.indexOf(a.side) - SIDES.indexOf(b.side) || a.line - b.line || a.from - b.from)) {
    const last = merged.at(-1);
    if (last && last.side === edge.side && Math.abs(last.line - edge.line) < TOUCH && Math.abs(edge.from - last.to) < TOUCH) {
      Object.assign(last, { to: edge.to, corners: { from: last.corners.from, to: edge.corners.to }, behind: Math.min(last.behind, edge.behind) });
    } else merged.push({ ...edge });
  }
  return merged;
}

/** L'emprise d'un mur du contour, vers l'extérieur. Les murs horizontaux remplissent les angles. */
export function edgeArea({ side, line, from, to, corners, behind }: Edge, thickness: number): Area {
  const thick = Math.min(thickness, behind);
  if (isAcross(side)) {
    const [x0, x1] = [corners.from ? from - thick : from, corners.to ? to + thick : to];
    return side === "front" ? { x0, x1, y0: line - thick, y1: line } : { x0, x1, y0: line, y1: line + thick };
  }
  return side === "left" ? { x0: line - thick, x1: line, y0: from, y1: to } : { x0: line, x1: line + thick, y0: from, y1: to };
}

/** Vrai si cette ligne est, à cet endroit, la face intérieure d'un mur du contour. */
export function onOutline({ width, depth, voids }: Outline, vertical: boolean, line: number, middle: number): boolean {
  if (line < TOUCH || line > (vertical ? width : depth) - TOUCH) return true;
  return voids.some((v) => {
    const [a, b, from, to] = vertical ? [v.x0, v.x1, v.y0, v.y1] : [v.y0, v.y1, v.x0, v.x1];
    return (Math.abs(a - line) <= TOUCH || Math.abs(b - line) <= TOUCH) && middle > from && middle < to;
  });
}

/** Surface d'un rectangle, moins ce que recouvrent des obstacles qui peuvent se chevaucher. */
export function clearArea(cell: Area, solids: readonly Area[]): number {
  const inside = solids.filter((s) => overlaps(s, cell));
  const whole = (cell.x1 - cell.x0) * (cell.y1 - cell.y0);
  if (inside.length === 0) return whole;
  const within = (low: number, high: number) => (v: number) => v > low && v < high;
  const line = (values: number[], low: number, high: number) => [low, ...[...new Set(values.filter(within(low, high)))].sort((a, b) => a - b), high];
  const xs = line(inside.flatMap((s) => [s.x0, s.x1]), cell.x0, cell.x1);
  const ys = line(inside.flatMap((s) => [s.y0, s.y1]), cell.y0, cell.y1);
  let covered = 0;
  for (let i = 1; i < xs.length; i++)
    for (let j = 1; j < ys.length; j++) {
      const [x, y] = [(xs[i - 1] + xs[i]) / 2, (ys[j - 1] + ys[j]) / 2];
      if (inside.some((s) => x > s.x0 && x < s.x1 && y > s.y0 && y < s.y1)) covered += (xs[i] - xs[i - 1]) * (ys[j] - ys[j - 1]);
    }
  return whole - covered;
}
