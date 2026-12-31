import { around, entranceOf, itemArea, openingFront, placeDoors, solidWalls, type Area, type Interior, type Point, type Room, type Shell } from "../interior";
import type { Box } from "./scale";

const shared = (a: Area, b: Area) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** Ce qu'un texte ne devrait pas recouvrir : les meubles, les cloisons et le passage des portes. */
export function obstaclesOf(plan: Interior, shell: Shell): Area[] {
  const entrance = entranceOf(shell);
  return [
    ...plan.items.filter((i) => i.type !== "rug").map(itemArea),
    ...solidWalls(plan),
    ...placeDoors(plan)
      .filter((p) => p.door.kind === "hinged")
      .map(({ door, span, from, to }): Area => {
        const [a, b] = door.swing === 1 ? [span.line, span.line + door.width] : [span.line - door.width, span.line];
        return span.vertical ? { x0: a, x1: b, y0: from, y1: to } : { x0: from, x1: to, y0: a, y1: b };
      }),
    ...(entrance ? [openingFront(shell, entrance, entrance.width)] : []),
  ];
}

const STEP = 0.1;
/**
 * Où écrire le nom d'une pièce : l'endroit le plus dégagé où le texte tient en entier et, à égalité,
 * le plus proche du milieu. `null` si la pièce est trop petite pour lui.
 */
export function labelSpot({ cells, bounds, center }: Pick<Room, "cells" | "bounds" | "center">, obstacles: readonly Area[], { width, height }: Box): Point | null {
  const near = obstacles.filter((o) => shared(o, bounds) > 0);
  const size = width * height;
  let best: { at: Point; cost: number } | null = null;
  for (let y = bounds.y0 + height / 2; y <= bounds.y1 - height / 2 + 1e-6; y += STEP)
    for (let x = bounds.x0 + width / 2; x <= bounds.x1 - width / 2 + 1e-6; x += STEP) {
      const at = { x, y };
      const area = around(at, width, height);
      if (cells.reduce((sum, c) => sum + shared(area, c), 0) < size - 1e-4) continue;
      const covered = near.reduce((sum, o) => sum + shared(area, o), 0) / size;
      const cost = covered + Math.hypot(x - center.x, y - center.y) * 0.02;
      if (!best || cost < best.cost - 1e-9) best = { at, cost };
    }
  return best?.at ?? null;
}

/** La plus grande pièce : c'est là qu'un logement porte son nom, sur le plan d'un étage. */
export const largestRoom = (rooms: readonly Room[]): Room => rooms.reduce((best, r) => (r.area > best.area ? r : best));
