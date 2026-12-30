import { layoutBuilding, type BuildingLayout } from "../building";
import type { Program } from "../program";
import { FURNITURE } from "./catalogue";
import { TOUCH, clamp, cm, itemArea, lengthOf, overlaps, solidsOf, spanOf } from "./geometry";
import { furnish } from "./furnish";
import type { Interior, Item, SavedPlan } from "./schema";
import { hasSideEntrance, unitShell, type Shell } from "./shell";
import { isSurveyed, shellFor, surveyProblem } from "./survey";
import { mirrored, templatePlan } from "./template";

/** Le plan de départ d'un logement, sans meubles. */
export function emptyPlan(shell: Shell): Interior {
  const plan = templatePlan(shell.envelope, shell.width, shell.depth, hasSideEntrance(shell));
  return shell.flipped ? mirrored(plan) : plan;
}
/** Le plan de départ, meublé. Il n'est pas enregistré : il se recalcule à l'identique. */
export const defaultPlan = (shell: Shell): Interior => furnish(emptyPlan(shell), shell);

/** Écarte les meubles que le changement de dimensions a fait entrer dans un mur. */
function pushOut(items: Item[], plan: Interior, shell: Pick<Shell, "width" | "depth">): Item[] {
  const walls = solidsOf(plan);
  return items.map((item) => {
    let { x, y } = item;
    for (let pass = 0; pass < 3; pass++) {
      const a = itemArea({ ...item, x, y });
      x += Math.max(0, -a.x0) - Math.max(0, a.x1 - shell.width);
      y += Math.max(0, -a.y0) - Math.max(0, a.y1 - shell.depth);
      for (const w of walls) {
        const area = itemArea({ ...item, x, y });
        if (!overlaps(area, w, 0.005)) continue;
        const moves = [
          { x: w.x0 - area.x1, y: 0 },
          { x: w.x1 - area.x0, y: 0 },
          { x: 0, y: w.y0 - area.y1 },
          { x: 0, y: w.y1 - area.y0 },
        ];
        const move = moves.reduce((m, n) => (Math.abs(n.x) + Math.abs(n.y) < Math.abs(m.x) + Math.abs(m.y) ? n : m));
        // Un meuble traversé par une cloison en son milieu reste en place : le contrôle le signale.
        if (Math.abs(move.x) + Math.abs(move.y) > FURNITURE[item.type].depth * 0.6) continue;
        x += move.x;
        y += move.y;
      }
    }
    return { ...item, x: cm(x), y: cm(y) };
  });
}

/**
 * Adapte un plan enregistré aux dimensions actuelles du logement : elles changent quand on
 * modifie les surfaces ou la répartition des logements dans le bâtiment.
 */
export function fitPlan(saved: Interior, shell: Pick<Shell, "width" | "depth" | "flipped">): Interior {
  const plan = saved.flipped === shell.flipped ? saved : mirrored(saved);
  const [sx, sy] = [shell.width / plan.width, shell.depth / plan.depth];
  if (Math.abs(shell.width - plan.width) < 0.005 && Math.abs(shell.depth - plan.depth) < 0.005) return plan;
  const edge = (value: number, max: number) => (value > max - TOUCH ? max : cm(value));
  const walls = plan.walls.map((w) => ({
    ...w,
    x1: edge(w.x1 * sx, shell.width),
    x2: edge(w.x2 * sx, shell.width),
    y1: edge(w.y1 * sy, shell.depth),
    y2: edge(w.y2 * sy, shell.depth),
  }));
  const spans = new Map(walls.map((w) => [w.id, spanOf(w)]));
  const next: Interior = {
    ...plan,
    width: shell.width,
    depth: shell.depth,
    walls,
    doors: plan.doors.flatMap((door) => {
      const span = spans.get(door.wallId);
      if (!span) return [];
      const length = span.to - span.from;
      const width = Math.min(door.width, length - 0.06);
      if (width < 0.6) return [];
      const at = door.at * (span.vertical ? sy : sx);
      return [{ ...door, width: cm(width), at: cm(Math.max(width / 2 + 0.03, Math.min(at, length - width / 2 - 0.03))) }];
    }),
    rooms: plan.rooms.map((r) => ({ ...r, x: cm(r.x * sx), y: cm(r.y * sy) })),
    items: [],
    // Un poteau ou une gaine garde ses dimensions : seule sa place suit le logement.
    fixtures: plan.fixtures.map((f) => ({
      ...f,
      x: cm(clamp(f.x * sx, f.width / 2, Math.max(f.width / 2, shell.width - f.width / 2))),
      y: cm(clamp(f.y * sy, f.depth / 2, Math.max(f.depth / 2, shell.depth - f.depth / 2))),
    })),
  };
  return { ...next, items: pushOut(plan.items.map((i) => ({ ...i, x: i.x * sx, y: i.y * sy })), next, shell) };
}

export const savedPlanOf = (plans: readonly SavedPlan[], unitId: string): Interior | null =>
  plans.find((p) => p.unitIds.includes(unitId))?.plan ?? null;

/** Refuse un plan incohérent, d'où qu'il vienne. `null` si tout va bien. */
export function planProblem(plan: Interior): string | null {
  const INVALID = "Ce plan n'est pas cohérent : il n'a pas été enregistré.";
  const inside = (x: number, y: number) => x >= -TOUCH && y >= -TOUCH && x <= plan.width + TOUCH && y <= plan.depth + TOUCH;
  const lists = [plan.walls, plan.doors, plan.rooms, plan.items, plan.fixtures];
  if (lists.some((list) => new Set(list.map((e) => e.id)).size !== list.length)) return INVALID;
  if (!plan.walls.every((w) => inside(w.x1, w.y1) && inside(w.x2, w.y2))) return INVALID;
  if (![...plan.rooms, ...plan.items, ...plan.fixtures].every((e) => inside(e.x, e.y))) return INVALID;
  const lengths = new Map(plan.walls.map((w) => [w.id, lengthOf(spanOf(w))]));
  const fits = plan.doors.every(({ wallId, at, width }) => {
    const length = lengths.get(wallId);
    return length !== undefined && at - width / 2 >= -TOUCH && at + width / 2 <= length + TOUCH;
  });
  if (!fits) return INVALID;
  return isSurveyed(plan) ? surveyProblem(plan) : null;
}

/** L'intérieur d'un logement du programme : son plan enregistré s'il en a un, sinon celui de départ. */
export function interiorOf(program: Program, unitId: string, layout: BuildingLayout = layoutBuilding(program)) {
  const unit = layout.units.find((u) => u.unitId === unitId);
  if (!unit) return null;
  const saved = savedPlanOf(program.plans, unitId);
  const shell = shellFor(unitShell(layout, unit), saved);
  return { shell, plan: saved ? fitPlan(saved, shell) : defaultPlan(shell), customised: saved !== null };
}

/** Un logement, son enveloppe et son plan. */
export type UnitInterior = NonNullable<ReturnType<typeof interiorOf>>;
