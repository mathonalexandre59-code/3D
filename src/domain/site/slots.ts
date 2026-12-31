import { GEOMETRY } from "../building";
import {
  add,
  cellAt,
  cellCenter,
  direction,
  distanceBetween,
  distanceToEdge,
  distanceToSegment,
  gridOver,
  interiorMask,
  mainStreet,
  overhang,
  paint,
  quadAt,
  siteEdges,
  type Quad,
  type SiteEdge,
} from "./geometry";
import type { LayoutKind, Placement, Site, SitePoint } from "./schema";

/**
 * Cherche où un bâtiment peut tenir sur le terrain, retraits et distances respectés.
 *
 * Un emplacement (« slot ») est une bande libre : une direction, une position en travers, et une
 * longueur disponible. Le programme décide ensuite de la longueur réellement construite.
 */
export interface Slot {
  /** Milieu de la longueur disponible, à l'origine du repère du bâtiment. */
  center: SitePoint;
  angle: number;
  length: number;
}

/** Les distances à respecter, en mètres. */
export interface Clearances {
  street: number;
  boundary: number;
  gap: number;
}

/** Encombrement d'un bâtiment en travers, depuis son origine. Une cage sur deux est décalée vers l'arrière. */
const FRONT = GEOMETRY.unitDepth + GEOMETRY.corridorWidth / 2;
const BACK = FRONT + GEOMETRY.cageOffset;
export const BUILDING_DEPTH = 2 * FRONT;
/** Une seule cage n'a pas de décalage : au-delà de cette longueur, il en faut deux. */
const ONE_CAGE = 42;
const STEP = 1;
/** Plus court, ce n'est plus un immeuble. */
const MIN_LENGTH = 12;

/** Ce qu'il faut savoir du terrain pour y chercher une place. */
export type Plot = Pick<Site, "outline" | "streets"> & Partial<Pick<Site, "keepOut">>;

export function slotFinder(site: Plot, clearances: Clearances) {
  const edges = siteEdges(site);
  const street = mainStreet(edges);
  const { outline } = site;
  const closed = (site.keepOut ?? []).map((z) => z.outline);
  const reach = Math.max(...outline.flatMap((a) => outline.map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
  const needed = (e: SiteEdge) => (e.street ? clearances.street : clearances.boundary);

  // Balayer le terrain demande des milliers d'essais : ils se font sur une grille. Seules les
  // positions retenues sont ensuite vérifiées exactement.
  const grid = gridOver(outline);
  const open = interiorMask(grid, outline, 0);
  for (let i = 0; i < open.length; i++) {
    if (open[i] && edges.some((e) => distanceToSegment(cellCenter(grid, i), e.a, e.b) < needed(e) - grid.cell / 2)) open[i] = 0;
  }
  for (const zone of closed) paint(grid, open, zone, 0);
  const openAround = (others: readonly Quad[]) => {
    if (others.length === 0) return open;
    const mask = open.slice();
    others.forEach((quad) => paint(grid, mask, quad, 0, clearances.gap - grid.cell / 2));
    return mask;
  };
  /** Longueur de la plus longue bande libre à cette position, à un mètre près. */
  function roughLength(mask: Uint8Array, angle: number, at: SitePoint): number {
    const [u, v] = [direction(angle), direction(angle + 90)];
    const samples = Math.ceil((2 * FRONT) / 1.2);
    let [run, longest] = [0, 0];
    for (let s = -reach; s <= reach; s += STEP) {
      let ok = true;
      for (let i = 0; ok && i <= samples; i++) {
        const index = cellAt(grid, add(add(at, u, s), v, (i / samples - 0.5) * 2 * (FRONT - 0.3)));
        ok = index >= 0 && mask[index] === 1;
      }
      run = ok ? run + STEP : 0;
      longest = Math.max(longest, run);
    }
    return longest;
  }

  const isFree = (quad: Quad, others: readonly Quad[]) =>
    overhang(outline, quad) < 1e-6 &&
    edges.every((e) => distanceToEdge(quad, e.a, e.b) >= needed(e) - 1e-6) &&
    closed.every((zone) => distanceBetween(quad, zone) > 0) &&
    others.every((o) => distanceBetween(quad, o) >= clearances.gap - 1e-6);

  /** La plus longue bande libre à cette position. `at` : l'origine du bâtiment, en travers. */
  function runs(angle: number, at: SitePoint, others: readonly Quad[], deep: boolean): Slot[] {
    const [u, v] = [direction(angle), direction(angle + 90)];
    const back = deep ? BACK : FRONT;
    const found: Slot[] = [];
    let from: number | null = null;
    const limit = Math.ceil(reach / STEP) * STEP;
    for (let s = -limit; s <= limit + STEP; s += STEP) {
      const middle = add(add(at, u, s + STEP / 2), v, (FRONT - back) / 2);
      const ok = s <= limit && isFree(quadAt(middle, angle, STEP, FRONT + back), others);
      if (ok && from === null) from = s;
      if (ok || from === null) continue;
      found.push({ center: add(at, u, (from + s) / 2), angle, length: s - from });
      from = null;
    }
    return found;
  }
  /** Au plus long des deux tracés : une cage, ou plusieurs avec leur décalage. */
  const best = (angle: number, at: SitePoint, others: readonly Quad[]) => {
    const pick = (list: Slot[]) => list.reduce<Slot | null>((a, b) => (a && a.length >= b.length ? a : b), null);
    const deep = pick(runs(angle, at, others, true));
    const flat = pick(runs(angle, at, others, false));
    if (!flat) return deep;
    return deep && deep.length > Math.min(flat.length, ONE_CAGE) ? deep : { ...flat, length: Math.min(flat.length, ONE_CAGE) };
  };
  const quadOf = ({ center, angle, length }: Slot): Quad => {
    const back = length > ONE_CAGE ? BACK : FRONT;
    return quadAt(add(center, direction(angle + 90), (FRONT - back) / 2), angle, length, FRONT + back);
  };

  /** Balaie le terrain en travers et garde la bande préférée. */
  function sweep(angle: number, others: readonly Quad[], prefer: (slot: Slot) => number): Slot | null {
    const v = direction(angle + 90);
    const start = pointAt(street, 0.5);
    const mask = openAround(others);
    const rough: { score: number; at: SitePoint }[] = [];
    for (let t = -reach; t <= reach; t += STEP / 2) {
      const at = add(start, v, t);
      const length = roughLength(mask, angle, at);
      if (length >= MIN_LENGTH) rough.push({ score: prefer({ center: at, angle, length }), at });
    }
    rough.sort((a, b) => b.score - a.score);
    let found: { score: number; slot: Slot } | null = null;
    for (const { at } of rough.slice(0, 8)) {
      const slot = best(angle, at, others);
      if (!slot || slot.length < MIN_LENGTH) continue;
      const score = prefer(slot);
      if (!found || score > found.score + 1e-9) found = { score, slot };
    }
    return found?.slot ?? null;
  }
  const pointAt = ({ a, b }: SiteEdge, at: number): SitePoint => ({ x: a.x + (b.x - a.x) * at, y: a.y + (b.y - a.y) * at });
  /** Face à la rue, au plus près d'elle ; reculé peu à peu si le terrain est trop étroit à cet endroit. */
  const onStreet = (others: readonly Quad[] = []): Slot | null => {
    for (let extra = 0; extra <= 12; extra += 1) {
      const slot = best(street.angle, add(pointAt(street, 0.5), street.inward, needed(street) + FRONT + extra), others);
      if (slot && slot.length >= MIN_LENGTH) return slot;
    }
    return null;
  };
  /** Distance à la rue, comptée vers l'intérieur. */
  const depthOf = ({ center }: Slot) => (center.x - street.a.x) * street.inward.x + (center.y - street.a.y) * street.inward.y;

  /** Des immeubles courts, rangée par rangée depuis la rue. */
  function blocks(length: number): Slot[] {
    const placed: Slot[] = [];
    const u = direction(street.angle);
    for (let extra = 0; extra < reach && placed.length < 6; extra += 1) {
      const at = add(pointAt(street, 0.5), street.inward, needed(street) + FRONT + extra);
      for (const run of runs(street.angle, at, placed.map(quadOf), false)) {
        const count = Math.min(6 - placed.length, Math.floor((run.length + clearances.gap) / (length + clearances.gap)));
        if (count < 1) continue;
        // Répartis sur toute la largeur : les passages sont égaux.
        const free = (run.length - count * length) / (count + 1);
        const spare = Math.max(0, count > 1 ? (run.length - count * length) / (count - 1) : free);
        const offset = count > 1 ? 0 : free;
        for (let i = 0; i < count; i++) {
          placed.push({ center: add(run.center, u, -run.length / 2 + offset + length / 2 + i * (length + spare)), angle: street.angle, length });
        }
      }
    }
    return placed;
  }

  return {
    isFree,
    /** Les emplacements d'un parti, ou `null` s'il ne convient pas au terrain. */
    slots(kind: Exclude<LayoutKind, "custom">): Slot[] | null {
      switch (kind) {
        case "street": {
          const slot = onStreet();
          return slot && [slot];
        }
        case "back": {
          const [front, slot] = [onStreet(), sweep(street.angle, [], (s) => Math.min(s.length, 60) * 2 + depthOf(s))];
          // Même place que le long de la rue : ce n'est pas une autre solution.
          return slot && (!front || depthOf(slot) - depthOf(front) > 6) ? [slot] : null;
        }
        case "perpendicular": {
          const slot = sweep(street.angle + 90, [], (s) => s.length);
          return slot && [slot];
        }
        case "parallel": {
          const first = onStreet();
          const second = first && sweep(street.angle, [quadOf(first)], (s) => Math.min(s.length, first.length) * 2 + depthOf(s));
          return first && second ? [first, second] : null;
        }
        case "corner": {
          const first = onStreet();
          if (!first) return null;
          const along = direction(street.angle);
          const side = (s: Slot) => (s.center.x - first.center.x) * along.x + (s.center.y - first.center.y) * along.y;
          // En retour d'un côté ou de l'autre, entrées tournées vers le cœur du terrain.
          const options = ([[1, 90], [-1, -90]] as const).flatMap(([way, turn]) => {
            const slot = sweep(street.angle + turn, [quadOf(first)], (s) => s.length * 2 + side(s) * way);
            return slot ? [slot] : [];
          });
          const second = options.reduce<Slot | null>((a, b) => (a && a.length >= b.length ? a : b), null);
          return second ? [first, second] : null;
        }
        case "blocks": {
          const list = blocks(BLOCK_LENGTH);
          return list.length >= 2 ? list : null;
        }
      }
    },
  };
}
/** Longueur d'un petit immeuble : une cage, quatre logements par palier environ. */
export const BLOCK_LENGTH = 22;

/** Une place par défaut sur le terrain, avant toute étude : face à la rue, ou au milieu. */
export function defaultPlacement(site: Plot, clearances: Clearances): Placement[] {
  const [slot] = slotFinder(site, clearances).slots("street") ?? [];
  if (slot) return [{ ...roundPoint(slot.center), angle: slot.angle, share: 1 }];
  const xs = site.outline.map((p) => p.x);
  const ys = site.outline.map((p) => p.y);
  return [{ ...roundPoint({ x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }), angle: mainStreet(siteEdges(site)).angle, share: 1 }];
}
export const roundPoint = ({ x, y }: SitePoint): SitePoint => ({ x: Math.round(x * 100) / 100 + 0, y: Math.round(y * 100) / 100 + 0 });
