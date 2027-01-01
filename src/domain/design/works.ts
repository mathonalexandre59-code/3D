import { cm, lengthOf, placeDoors, roomsOf, spanOf, type Interior, type PlacedDoor, type Shell, type Span } from "../interior";
import type { UnitPrices } from "./settings";

/** Ce qu'il faut construire et déposer pour passer d'un plan à l'autre. */
export interface Works {
  /** En mètres de cloison. */
  built: number;
  removed: number;
  /** En nombre de portes. */
  doorsAdded: number;
  doorsRemoved: number;
  /** Les cloisons déposées dont la nature n'a pas été confirmée. */
  unconfirmed: number;
}

const SAME = 0.03;
/** Ce qui reste d'un tracé une fois retiré ce que les autres recouvrent. */
function uncovered(span: Span, others: readonly Span[]): Span[] {
  let parts: [number, number][] = [[span.from, span.to]];
  for (const o of others) {
    if (o.vertical !== span.vertical || Math.abs(o.line - span.line) > SAME) continue;
    parts = parts.flatMap(([a, b]): [number, number][] => {
      if (o.to <= a || o.from >= b) return [[a, b]];
      return [[a, Math.min(b, o.from)], [Math.max(a, o.to), b]].filter(([p, q]) => q - p > SAME) as [number, number][];
    });
  }
  return parts.filter(([a, b]) => b - a > SAME).map(([from, to]) => ({ ...span, from, to }));
}
const lengthOfAll = (spans: readonly Span[]) => spans.reduce((sum, s) => sum + lengthOf(s), 0);

/** Les morceaux de cloison qui disparaissent : ils se dessinent en pointillé sur le nouveau plan. */
export const removedSpans = (before: Pick<Interior, "walls">, after: Pick<Interior, "walls">): Span[] => {
  const next = after.walls.map(spanOf);
  return before.walls.flatMap((wall) => uncovered(spanOf(wall), next));
};

const sameDoor = (a: PlacedDoor, b: PlacedDoor) =>
  a.span.vertical === b.span.vertical && Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y) < 0.1 && Math.abs(a.door.width - b.door.width) < 0.02;

/** Ce qui vient de changer sur un plan, pour le montrer. Les identifiants sont ceux du nouveau plan. */
export interface PlanChanges {
  walls: Span[];
  doorIds: string[];
  itemIds: string[];
  /** Les pièces dont la surface change. */
  resized: { id: string | null; label: string; before: number | null; after: number | null }[];
  /** Les pièces dont l'usage, le sol ou la couleur change. */
  refinishedIds: string[];
}
/** Au-delà, les meubles ne se montrent plus un par un : tout le mobilier a changé. */
const MAX_MARKED = 6;

export function planChanges(before: { plan: Interior; shell: Shell }, after: { plan: Interior; shell: Shell }): PlanChanges {
  const old = before.plan.walls.map(spanOf);
  const walls = after.plan.walls.flatMap((wall) => uncovered(spanOf(wall), old));
  const wasDoors = placeDoors(before.plan);
  const doorIds = placeDoors(after.plan).filter((d) => !wasDoors.some((o) => sameDoor(o, d))).map((d) => d.door.id);
  // Une cloison déplacée pousse les meubles : seuls les nouveaux méritent alors d'être montrés.
  const builds = walls.length > 0 || doorIds.length > 0;
  const items = after.plan.items.filter((i) => {
    const was = before.plan.items.find((o) => o.id === i.id);
    return !was || was.type !== i.type || (!builds && (was.x !== i.x || was.y !== i.y || was.rotation !== i.rotation));
  });
  const [were, are] = [roomsOf(before.plan, before.shell), roomsOf(after.plan, after.shell)];
  const shown = (area: number) => Math.round(area * 10) / 10;
  const rooms = are.map((room) => ({ room, was: were.find((r) => r.id === room.id) }));
  return {
    walls,
    doorIds,
    itemIds: items.length > MAX_MARKED ? [] : items.map((i) => i.id),
    resized: [
      ...rooms
        .filter(({ room, was }) => !was || shown(was.area) !== shown(room.area))
        .map(({ room, was }) => ({ id: room.id, label: room.name, before: was ? shown(was.area) : null, after: shown(room.area) })),
      ...were.filter((r) => !are.some((a) => a.id === r.id)).map((r) => ({ id: null, label: r.name, before: shown(r.area), after: null })),
    ],
    refinishedIds: rooms.filter(({ room, was }) => was && (was.kind !== room.kind || was.floor !== room.floor || was.paint !== room.paint)).map(({ room }) => room.id),
  };
}

/** Compare deux plans du même logement, cloison par cloison. Le mobilier et les couleurs ne comptent pas. */
export function worksBetween(before: Interior, after: Interior): Works {
  const [old, next] = [before.walls.map(spanOf), after.walls.map(spanOf)];
  const removals = before.walls.map((wall) => ({ wall, length: lengthOfAll(uncovered(spanOf(wall), next)) }));
  const doorsOf = (plan: Interior) => placeDoors(plan).filter((d) => d.door.kind !== "opening");
  const [was, are] = [doorsOf(before), doorsOf(after)];
  return {
    built: cm(next.reduce((sum, s) => sum + lengthOfAll(uncovered(s, old)), 0)),
    removed: cm(removals.reduce((sum, r) => sum + r.length, 0)),
    doorsAdded: are.filter((d) => !was.some((o) => sameDoor(o, d))).length,
    doorsRemoved: was.filter((d) => !are.some((o) => sameDoor(o, d))).length,
    unconfirmed: removals.filter((r) => r.length > 0.1 && r.wall.certainty !== "confirmed").length,
  };
}
export const hasWorks = (w: Works) => w.built + w.removed > 0.1 || w.doorsAdded + w.doorsRemoved > 0;

/** Le coût avec les prix de l'utilisateur. `null` tant qu'il manque un prix nécessaire. */
export function costOf(works: Works, prices: UnitPrices): number | null {
  const lines: [number, number | null][] = [
    [works.built, prices.partition],
    [works.removed, prices.removal],
    [works.doorsAdded, prices.door],
  ];
  if (lines.some(([quantity, price]) => quantity > 0 && price === null)) return null;
  return Math.round(lines.reduce((sum, [quantity, price]) => sum + quantity * (price ?? 0), 0));
}
