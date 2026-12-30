import {
  FURNITURE,
  fixtureArea,
  inspectPlan,
  isBearing,
  isProject,
  itemArea,
  onOutline,
  overlaps,
  placeDoors,
  roomsBeside,
  roomsOf,
  spanOf,
  thicknessOf,
  TOUCH,
  voidsOf,
  windowsOf,
  doorFront,
  type Area,
  type Interior,
  type PlanIssue,
  type Room,
  type RoomKind,
  type Shell,
} from "../interior";
import { formatEuros, formatNumber, plural } from "../program/format";
import { RULES, ruleFor, type RuleId, type Source, type Theme } from "./rules";
import type { DesignSettings, Level } from "./settings";
import { costOf, hasWorks, worksBetween } from "./works";

/** Une remarque du moteur de contraintes. */
export interface Finding {
  /** Identique d'un plan à l'autre pour une même remarque : sert à reconnaître celles qui sont nouvelles. */
  key: string;
  rule: RuleId | "layout";
  theme: Theme;
  level: Level;
  message: string;
  target: PlanIssue["target"];
  source: Source | null;
}
/** Un logement et son plan. */
export interface Dwelling {
  shell: Shell;
  plan: Interior;
}

const WET: readonly RoomKind[] = ["kitchen", "bathroom", "toilet", "laundry"];
const has = (room: Room, ...kinds: RoomKind[]) => room.labels.some((l) => kinds.includes(l.kind));
export const isMainRoom = (room: Room) => has(room, "living", "bedroom");
export const isWet = (room: Room) => has(room, ...WET);
const measure = (value: number, unit: string) => `${formatNumber(Math.round(value * 100) / 100)} ${unit}`;
/** Surface arrondie au dixième, comme elle est affichée. */
export const shown = (area: number) => Math.round(area * 10) / 10;
const quoted = (rooms: readonly Room[]) => rooms.map((r) => `« ${r.name} »`).join(", ");

/** Largeur libre la plus étroite d'une pièce, entre les murs, sans les recoins. */
export function narrowest(room: Room, plan: Interior, shell: Pick<Shell, "width" | "depth" | "voids">): number {
  const spans = plan.walls.map((w) => ({ ...spanOf(w), half: thicknessOf(w) / 2 }));
  const half = (vertical: boolean, line: number, middle: number) => {
    if (onOutline(shell, vertical, line, middle)) return 0;
    return spans.find((s) => s.vertical === vertical && Math.abs(s.line - line) <= TOUCH && s.from < middle && s.to > middle)?.half ?? 0;
  };
  /** La bande de la pièce qui passe par cette case, dans un sens ou dans l'autre. */
  const reach = (cell: Area, vertical: boolean) => {
    const middle = vertical ? (cell.y0 + cell.y1) / 2 : (cell.x0 + cell.x1) / 2;
    let [low, high] = vertical ? [cell.x0, cell.x1] : [cell.y0, cell.y1];
    for (let grew = true; grew; ) {
      grew = false;
      for (const c of room.cells) {
        const [a, b, from, to] = vertical ? [c.x0, c.x1, c.y0, c.y1] : [c.y0, c.y1, c.x0, c.x1];
        if (middle < from || middle > to) continue;
        if (Math.abs(b - low) < TOUCH && a < low) [low, grew] = [a, true];
        if (Math.abs(a - high) < TOUCH && b > high) [high, grew] = [b, true];
      }
    }
    return high - low - half(vertical, low, middle) - half(vertical, high, middle);
  };
  const cells = room.cells.filter((c) => (c.x1 - c.x0) * (c.y1 - c.y0) > 0.15);
  return Math.min(...(cells.length > 0 ? cells : room.cells).map((c) => Math.min(reach(c, true), reach(c, false))));
}

/** Vrai si un cercle de ce diamètre tient dans la pièce, entre les murs et les meubles. */
export function fitsCircle(room: Room, plan: Interior, diameter: number): boolean {
  const radius = diameter / 2;
  const { x0, x1, y0, y1 } = room.bounds;
  const walls = plan.walls.map((w) => {
    const s = spanOf(w);
    const h = thicknessOf(w) / 2;
    return s.vertical ? { x0: s.line - h, x1: s.line + h, y0: s.from, y1: s.to } : { x0: s.from, x1: s.to, y0: s.line - h, y1: s.line + h };
  });
  const solid = [...walls, ...voidsOf(plan), ...plan.fixtures.map(fixtureArea), ...plan.items.filter((i) => !FURNITURE[i.type].flat).map(itemArea)].filter((a) =>
    overlaps(a, { x0: x0 - 0.1, x1: x1 + 0.1, y0: y0 - 0.1, y1: y1 + 0.1 }),
  );
  for (let x = x0 + radius; x <= x1 - radius + 1e-6; x += 0.05) {
    for (let y = y0 + radius; y <= y1 - radius + 1e-6; y += 0.05) {
      const free = solid.every((a) => Math.hypot(x - Math.max(a.x0, Math.min(x, a.x1)), y - Math.max(a.y0, Math.min(y, a.y1))) >= radius - 0.005);
      if (free && room.cells.some((c) => x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1)) return true;
    }
  }
  return false;
}

/** Habitants que permet la surface : 14 m² pour chacun des quatre premiers, 10 m² pour les suivants. */
export const occupantsFor = (area: number) => (area < 56 ? Math.floor(area / 14) : 4 + Math.floor((area - 56) / 10));

/** `softer` : au plus un avertissement, quelle que soit la règle. */
type Add = (id: RuleId, subject: string, message: string, target?: Finding["target"], softer?: boolean) => void;

const LAYOUT_THEMES: Record<PlanIssue["code"], Theme> = {
  access: "circulation",
  passage: "circulation",
  furniture: "layout",
  window: "light",
  "window-wall": "light",
  bedrooms: "size",
  equipment: "layout",
};

/**
 * Le moteur de contraintes : tout ce que l'application sait vérifier sur un plan, avec les règles
 * du projet. `reference` est le plan enregistré : les conséquences d'une modification se mesurent
 * par rapport à lui. Il ne compte pas tant que l'on relève l'existant sur un plan importé.
 *
 * Le résultat porte sur un dessin simplifié. Il ne vaut JAMAIS conformité à une réglementation.
 *
 * `quick` laisse de côté les contrôles liés aux meubles, plus longs : c'est ce qu'il faut pour
 * vérifier un enregistrement ou parcourir tous les logements d'un programme.
 */
export function analyse(dwelling: Dwelling, settings: DesignSettings, compared: Dwelling | null = null, quick = false): Finding[] {
  const { shell, plan } = dwelling;
  const reference = compared && isProject(compared.shell, shell) ? compared : null;
  const findings: Finding[] = [];
  const add: Add = (id, subject, message, target = null, softer = false) => {
    const { level, theme, source } = ruleFor(settings, id);
    if (level === "off") return;
    findings.push({ key: `${id}:${subject}`, rule: id, theme, level: softer && level === "blocking" ? "warning" : level, message, target, source });
  };
  const limit = (id: RuleId) => ruleFor(settings, id).threshold;
  const room = (r: Room): Finding["target"] => ({ type: "room", id: r.id });

  const rooms = roomsOf(plan, shell);
  const doors = placeDoors(plan);
  const main = rooms.filter(isMainRoom);

  // ── Structure et gaines ──
  if (reference) compareStructure(reference.plan, plan, add);
  for (const d of doors) {
    if (isBearing(d.wall)) add("bearing-opening", d.door.id, "Une porte est ouverte dans un mur porteur : une étude de structure est nécessaire.", { type: "door", id: d.door.id });
    const passage = [doorFront(d, 1, 0.3), doorFront(d, -1, 0.3)];
    const inTheWay = plan.fixtures.find((f) => passage.some((p) => overlaps(p, fixtureArea(f), 0.02)));
    if (inTheWay) {
      const what = inTheWay.kind === "column" ? "Un poteau" : "Une gaine";
      add(inTheWay.kind, `door-${d.door.id}`, `${what} barre le passage d'une porte.`, { type: "door", id: d.door.id });
    }
  }
  const shafts = plan.fixtures.filter((f) => f.kind === "shaft").map(fixtureArea);
  if (shafts.length > 0) {
    for (const r of rooms.filter(isWet)) {
      const away = Math.min(...shafts.flatMap((s) => r.cells.map((c) => Math.hypot(Math.max(0, c.x0 - s.x1, s.x0 - c.x1), Math.max(0, c.y0 - s.y1, s.y0 - c.y1)))));
      if (away > limit("wet-distance") + 0.01)
        add("wet-distance", r.id, `« ${r.name} » est à ${measure(away, "m")} de la gaine la plus proche : évacuations et ventilation à étudier.`, room(r));
    }
  }

  // ── Dimensions ──
  const largest = main.reduce<Room | null>((a, b) => (a && a.area >= b.area ? a : b), null);
  if (!largest || shown(largest.area) < limit("main-room"))
    add("main-room", "plan", `Aucune pièce de vie n'atteint ${measure(limit("main-room"), "m²")}.`, largest && room(largest));
  for (const r of main) {
    const living = has(r, "living");
    const id = living ? "living" : "bedroom";
    if (shown(r.area) < limit(id)) add(id, r.id, `« ${r.name} » mesure ${measure(shown(r.area), "m²")}, moins que les ${measure(limit(id), "m²")} fixés pour ce projet.`, room(r));
  }
  const people = occupantsFor(shell.area);
  add("occupancy", "plan", people === 0 ? "La surface du logement est inférieure à 14 m², le minimum prévu pour un habitant." : `Surface prévue pour ${plural(people, "habitant")} au plus.`);

  // ── Accessibilité et circulations ──
  for (const d of doors) {
    if (d.door.width >= limit("door-width") - 0.001) continue;
    const beside = roomsBeside(rooms, d).filter((r) => r !== undefined);
    add("door-width", d.door.id, `${d.door.kind === "opening" ? "Passage" : "Porte"} entre ${quoted(beside).replace(", ", " et ")} : ${measure(d.door.width, "m")}, moins que ${measure(limit("door-width"), "m")}.`, { type: "door", id: d.door.id });
  }
  for (const r of rooms.filter((r) => r.kind === "entrance")) {
    const width = narrowest(r, plan, shell);
    if (width < limit("circulation-width") - 0.005) add("circulation-width", r.id, `« ${r.name} » : ${measure(width, "m")} de large par endroits, moins que ${measure(limit("circulation-width"), "m")}.`, room(r));
  }
  if (!quick) {
    for (const r of rooms.filter((r) => has(r, "bathroom"))) {
      if (!fitsCircle(r, plan, limit("turning-space"))) add("turning-space", r.id, `« ${r.name} » : pas de cercle libre de ${measure(limit("turning-space"), "m")} pour faire demi-tour en fauteuil.`, room(r));
    }
  }

  // ── Fenêtres et ventilation ──
  for (const r of main) {
    if (!r.openings.some((o) => o.kind !== "entrance")) add("natural-light", r.id, `« ${r.name} » n'a pas de fenêtre.`, room(r));
  }
  const glazing = windowsOf(shell).reduce((sum, o) => sum + o.width * o.height, 0);
  const ratio = (100 * glazing) / shell.area;
  if (ratio < limit("window-ratio") - 0.05)
    add("window-ratio", "plan", `Fenêtres dessinées : ${measure(shown(glazing), "m²")}, soit ${measure(shown(ratio), "%")} de la surface habitable. Repère : ${measure(limit("window-ratio"), "%")}.${shell.survey?.openings.some((o) => o.kind !== "entrance" && !o.heightGiven) ? " Certaines hauteurs de fenêtres sont supposées." : ""}`);
  const wet = rooms.filter(isWet);
  if (wet.length > 0) {
    const dry = main.filter((r) => !wet.includes(r));
    const inlets = [...main.filter((r) => wet.includes(r)), ...dry];
    add("ventilation", "plan", `À prévoir : une entrée d'air dans ${quoted(inlets)} ; une sortie d'air dans ${quoted(wet)}.`);
  }

  // ── Par rapport au plan enregistré ──
  if (reference) {
    const old = roomsOf(reference.plan, reference.shell).filter(isWet);
    for (const r of wet) {
      const wasWet = old.some((o) => o.cells.some((a) => r.cells.some((b) => overlaps(a, b, 0.3))));
      if (!wasWet) add("wet-moved", r.id, `« ${r.name} » est prévu là où il n'y avait pas d'eau : arrivées et évacuations à étudier.`, room(r));
    }
    if (reference.shell.envelope !== shell.envelope)
      add("facade", "plan", `La façade et la porte palière sont redessinées pour un ${shell.envelope} : à étudier avec les logements situés au-dessus et au-dessous.`);
    const works = worksBetween(reference.plan, plan);
    if (hasWorks(works)) {
      const cost = costOf(works, settings.prices);
      const parts = [
        works.built > 0 && `${measure(works.built, "m")} de cloison à créer`,
        works.removed > 0 && `${measure(works.removed, "m")} à déposer`,
        works.doorsAdded > 0 && `${plural(works.doorsAdded, "porte")} à poser`,
        works.doorsRemoved > 0 && `${plural(works.doorsRemoved, "porte")} à retirer`,
      ].filter(Boolean);
      add("works", "plan", `${parts.join(", ")}. ${cost === null ? "Donnez vos prix dans « Règles du projet » pour obtenir un coût." : `Soit ${formatEuros(cost)} avec vos prix unitaires.`}`);
      if (works.unconfirmed > 0)
        add("wall-nature", "plan", `${plural(works.unconfirmed, "cloison déplacée ou supprimée", "cloisons déplacées ou supprimées")} : vérifiez qu'elle${works.unconfirmed > 1 ? "s ne portent" : " ne porte"} rien avant tous travaux.`);
    }
  }

  if (!quick) {
    for (const issue of inspectPlan(plan, shell)) {
      // Les fenêtres des pièces de vie sont déjà vérifiées par leur propre règle.
      if (issue.code === "window" && main.some((r) => issue.target?.id === r.id)) continue;
      findings.push({ key: `layout:${issue.message}`, rule: "layout", theme: LAYOUT_THEMES[issue.code], level: issue.level, message: issue.message, target: issue.target, source: null });
    }
  }
  const order: Level[] = ["blocking", "warning", "info"];
  return findings.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
}

/** Les éléments porteurs et les gaines du plan enregistré doivent se retrouver à leur place. */
function compareStructure(before: Interior, after: Interior, add: Add) {
  for (const wall of before.walls.filter(isBearing)) {
    const same = after.walls.find((w) => w.id === wall.id);
    // Changer la nature d'un mur est un choix explicite de l'utilisateur : ce n'est pas un déplacement.
    if (same && !isBearing(same)) {
      add("wall-nature", wall.id, "Un mur porteur est maintenant indiqué comme une simple cloison : à faire confirmer par un professionnel.", { type: "wall", id: wall.id });
      continue;
    }
    const [a, b] = [spanOf(wall), same && spanOf(same)];
    const kept = b && a.vertical === b.vertical && Math.abs(a.line - b.line) < 0.03 && b.from <= a.from + 0.03 && b.to >= a.to - 0.03;
    if (!kept) add("bearing-wall", wall.id, same ? "Un mur porteur a été déplacé ou raccourci." : "Un mur porteur a été supprimé.", same ? { type: "wall", id: wall.id } : null);
  }
  for (const old of before.fixtures) {
    const now = after.fixtures.find((f) => f.id === old.id);
    const what = old.kind === "column" ? "Un poteau" : "Une gaine technique";
    const e = old.kind === "column" ? "" : "e";
    const moved = now && Math.hypot(now.x - old.x, now.y - old.y) > 0.03;
    if (now && !moved) continue;
    const done = now ? `déplacé${e}` : `supprimé${e}`;
    const target = now ? ({ type: "fixture", id: old.id } as const) : null;
    // Tant que la position n'est pas confirmée, la changer revient à corriger une saisie.
    if (old.certainty === "confirmed") add(old.kind, old.id, `${what} dont la position est confirmée a été ${done}.`, target);
    else add(old.kind, old.id, `${what} a été ${done} : gardez ce changement seulement s'il corrige une erreur de saisie.`, target, true);
  }
}

/**
 * Les remarques bloquantes qui n'existaient pas dans le plan enregistré. Elles empêchent d'enregistrer.
 * Relever un logement existant n'est jamais bloqué : c'est un constat, pas un projet.
 */
export function newBlocking(before: Dwelling, after: Dwelling, settings: DesignSettings): Finding[] {
  if (after.shell.survey && !isProject(before.shell, after.shell)) return [];
  const known = new Set(analyse(before, settings, null, true).filter((f) => f.level === "blocking").map((f) => f.key));
  return analyse(after, settings, before, true).filter((f) => f.level === "blocking" && !known.has(f.key));
}

export const ruleTitle = (rule: Finding["rule"]) => (rule === "layout" ? "Plan et mobilier" : RULES[rule].title);
