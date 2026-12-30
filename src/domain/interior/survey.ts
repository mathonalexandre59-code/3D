import { roundTo2 } from "../program/area";
import type { Typology } from "../program/typology";
import { TOUCH, clamp, cm, fixtureArea, freeId, lengthOf, placeDoors, spanOf, wallArea, wallOf, type Area, type Point, type Span } from "./geometry";
import { clearArea, edgesOf, isAcross, outlineCells, type Edge, type Outline, type Side } from "./outline";
import { MIN_OPENING, MIN_VOID, type Fixture, type Interior, type Survey, type SurveyOpening, type Wall } from "./schema";
import { openingLine, type Shell } from "./shell";

/*
 * Redessiner un logement par-dessus un plan importé.
 *
 * L'application ne lit rien sur le plan. L'utilisateur donne l'échelle (deux points et leur
 * distance réelle), puis trace le contour et les ouvertures ; toutes les dimensions en découlent.
 *
 * Trois repères se suivent : la page affichée, la page redressée (`angle`), et le logement, en
 * mètres, dont le coin haut gauche est `origin`.
 */

/** Ce qui relie la page importée aux mètres. */
export type SurveyFrame = Pick<Survey, "document" | "page" | "rotation" | "scale" | "angle">;
/** Un plan redessiné : son enveloppe est la sienne. */
export type Surveyed = Interior & { survey: Survey };
export const isSurveyed = (plan: Interior): plan is Surveyed => plan.survey !== undefined;

/** Dimensions possibles d'un logement relevé, en mètres. */
export const SURVEY_LIMITS = { min: 1.5, max: 60, minArea: 5, maxArea: 1000 } as const;
/** Un tracé plus proche du bord que cela s'y cale. */
const SNAP = 0.1;
/** Un plan montre l'épaisseur des murs : on peut cliquer jusque-là pour désigner le contour. */
const REACH = 0.6;

// ─────────────────────────── Échelle et repères ───────────────────────────

const spread = ({ a, b }: Survey["scale"]) => Math.hypot(b.x - a.x, b.y - a.y);
/** Combien de mètres mesure une unité de la page. */
export const metersPerUnit = (scale: Survey["scale"]) => scale.meters / Math.max(spread(scale), 1e-9);

function rotate({ x, y }: Point, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** L'inclinaison d'un mur entre deux points de la page, par rapport à l'horizontale ou la verticale. */
export function tiltOf(a: Point, b: Point): number {
  const degrees = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  const tilt = degrees - 90 * Math.round(degrees / 90);
  return Math.round(tilt * 100) / 100;
}

type Placed = Pick<Survey, "scale" | "angle" | "origin">;
/** D'un point de la page au logement, en mètres. */
export function toDwelling({ scale, angle, origin }: Placed, point: Point): Point {
  const straight = rotate(point, -angle);
  const size = metersPerUnit(scale);
  return { x: (straight.x - origin.x) * size, y: (straight.y - origin.y) * size };
}
/** D'un point du logement à la page. */
export function toPage({ scale, angle, origin }: Placed, { x, y }: Point): Point {
  const size = metersPerUnit(scale);
  return rotate({ x: x / size + origin.x, y: y / size + origin.y }, angle);
}

// ─────────────────────────── Contour ───────────────────────────

const outlineOf = (plan: Surveyed): Outline => ({ width: plan.width, depth: plan.depth, voids: plan.survey.voids });
export const surveyEdges = (plan: Surveyed): Edge[] => edgesOf(outlineOf(plan));
const insetOf = ({ width, depth }: Outline, { side, line }: Pick<Edge, "side" | "line">) =>
  cm(side === "back" ? depth - line : side === "right" ? width - line : line);

const between = (a: Point, b: Point): Area => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
const fits = (value: number) => value >= SURVEY_LIMITS.min && value <= SURVEY_LIMITS.max;

/** Commence un relevé : deux coins opposés du logement, cliqués sur la page. */
export function startSurvey(frame: SurveyFrame, first: Point, second: Point): Surveyed | null {
  const size = metersPerUnit(frame.scale);
  const area = between(rotate(first, -frame.angle), rotate(second, -frame.angle));
  const [width, depth] = [cm((area.x1 - area.x0) * size), cm((area.y1 - area.y0) * size)];
  if (!fits(width) || !fits(depth)) return null;
  return {
    width, depth, flipped: false, walls: [], doors: [], rooms: [], items: [], fixtures: [],
    survey: { ...frame, origin: { x: area.x0, y: area.y0 }, voids: [], openings: [], finished: false },
  };
}

/** Change le contour. `area` : le nouveau rectangle, dans le repère actuel. Ce qui est tracé reste à sa place sur la page. */
export function setOutline(plan: Surveyed, area: Area): Surveyed | null {
  const [width, depth] = [cm(area.x1 - area.x0), cm(area.y1 - area.y0)];
  if (!fits(width) || !fits(depth)) return null;
  const size = metersPerUnit(plan.survey.scale);
  const { origin } = plan.survey;
  const survey = { ...plan.survey, origin: { x: origin.x + area.x0 / size, y: origin.y + area.y0 / size } };
  return remap(plan, survey, { width, depth }, ({ x, y }) => ({ x: x - area.x0, y: y - area.y0 }), 1);
}

/** Corrige l'échelle ou l'inclinaison : tout ce qui est tracé garde sa place sur la page. */
export function reframe(plan: Surveyed, frame: SurveyFrame): Surveyed | null {
  const { survey } = plan;
  const factor = metersPerUnit(frame.scale) / metersPerUnit(survey.scale);
  const [width, depth] = [cm(plan.width * factor), cm(plan.depth * factor)];
  if (!fits(width) || !fits(depth)) return null;
  // Le contour garde son centre quand on le redresse.
  const center = rotate(toPage(survey, { x: plan.width / 2, y: plan.depth / 2 }), -frame.angle);
  const size = metersPerUnit(frame.scale);
  const next = { ...survey, ...frame, origin: { x: center.x - width / 2 / size, y: center.y - depth / 2 / size } };
  return remap(plan, next, { width, depth }, ({ x, y }) => ({ x: x * factor, y: y * factor }), factor);
}

/** Reporte tout ce qui est tracé dans un nouveau contour. Ce qui en sort est retiré. */
function remap(plan: Surveyed, survey: Survey, size: { width: number; depth: number }, map: (p: Point) => Point, factor: number): Surveyed {
  const { width, depth } = size;
  /** Ce qui touchait le bord le touche encore. */
  const place = (value: number, old: number, was: number, max: number) =>
    old < TOUCH ? 0 : old > was - TOUCH ? max : cm(clamp(Math.abs(value) < SNAP ? 0 : Math.abs(value - max) < SNAP ? max : value, 0, max));

  const spans = new Map<string, { before: Span; after: Span }>();
  const walls = plan.walls.flatMap((wall): Wall[] => {
    const before = spanOf(wall);
    const [start, end] = [map({ x: wall.x1, y: wall.y1 }), map({ x: wall.x2, y: wall.y2 })];
    const limit = before.vertical ? width : depth;
    const line = cm(before.vertical ? start.x : start.y);
    if (line < SNAP || line > limit - SNAP) return [];
    const [reach, was] = before.vertical ? [depth, plan.depth] : [width, plan.width];
    const ends = before.vertical ? [start.y, end.y] : [start.x, end.x];
    const after = { vertical: before.vertical, line, from: place(Math.min(...ends), before.from, was, reach), to: place(Math.max(...ends), before.to, was, reach) };
    if (lengthOf(after) < 0.1) return [];
    spans.set(wall.id, { before, after });
    return [{ ...wall, ...wallOf(wall.id, after) }];
  });
  const doors = placeDoors(plan).flatMap(({ door, center }) => {
    const moved = spans.get(door.wallId);
    if (!moved) return [];
    const at = map(center);
    const { after } = moved;
    const doorWidth = cm(clamp(door.width * factor, 0.6, 4));
    const middle = (after.vertical ? at.y : at.x) - after.from;
    if (doorWidth > lengthOf(after) || middle < 0 || middle > lengthOf(after)) return [];
    return [{ ...door, width: doorWidth, at: cm(clamp(middle, doorWidth / 2, lengthOf(after) - doorWidth / 2)) }];
  });
  const inside = ({ x, y }: Point) => x > 0 && y > 0 && x < width && y < depth;
  const moved = <T extends Point>(list: readonly T[]): T[] =>
    list.flatMap((e) => {
      const at = map(e);
      return inside(at) ? [{ ...e, x: cm(at.x), y: cm(at.y) }] : [];
    });
  const voids = survey.voids.flatMap((v) => {
    const [a, b] = [map({ x: v.x0, y: v.y0 }), map({ x: v.x1, y: v.y1 })];
    const across = (value: number, old: number) => place(value, old, plan.width, width);
    const along = (value: number, old: number) => place(value, old, plan.depth, depth);
    return tidyVoid({ x0: across(a.x, v.x0), x1: across(b.x, v.x1), y0: along(a.y, v.y0), y1: along(b.y, v.y1) }, size) ?? [];
  });
  // Les ouvertures suivent le mur qui les porte.
  const old = outlineOf(plan);
  const openings = survey.openings.map((o): SurveyOpening => {
    const line = openingLine(old, o);
    const at = map(isAcross(o.side) ? { x: o.at, y: line } : { x: line, y: o.at });
    const inset = o.inset < TOUCH ? 0 : insetOf({ ...size, voids }, { side: o.side, line: isAcross(o.side) ? at.y : at.x });
    return { ...o, inset, at: cm(isAcross(o.side) ? at.x : at.y), width: cm(Math.max(MIN_OPENING, o.width * factor)) };
  });
  return settle({
    ...plan, ...size, walls, doors,
    rooms: moved(plan.rooms),
    items: moved(plan.items),
    fixtures: moved(plan.fixtures).map((f): Fixture => ({ ...f, width: cm(clamp(f.width * factor, 0.1, 3)), depth: cm(clamp(f.depth * factor, 0.1, 3)) })),
    survey: { ...survey, voids, openings, finished: false },
  });
}

/** Une partie retirée, calée sur les bords du contour. `null` si elle n'enlève rien. */
function tidyVoid(area: Area, { width, depth }: { width: number; depth: number }): Area | null {
  const snap = (v: number, max: number) => cm(v < SNAP ? 0 : v > max - SNAP ? max : v);
  const v = { x0: snap(area.x0, width), x1: snap(area.x1, width), y0: snap(area.y0, depth), y1: snap(area.y1, depth) };
  return v.x1 - v.x0 >= MIN_VOID - 1e-9 && v.y1 - v.y0 >= MIN_VOID - 1e-9 ? v : null;
}

const surfaceOf = (outline: Outline) => outlineCells(outline).reduce((sum, c) => sum + (c.x1 - c.x0) * (c.y1 - c.y0), 0);

/** Retire du contour une partie qui n'est pas dans le logement. */
export function addVoid(plan: Surveyed, a: Point, b: Point): Surveyed | null {
  const area = tidyVoid(between(a, b), plan);
  if (!area || plan.survey.voids.length >= 8) return null;
  const voids = [...plan.survey.voids, area];
  if (surfaceOf({ ...outlineOf(plan), voids }) < SURVEY_LIMITS.minArea) return null;
  return settle({ ...plan, survey: { ...plan.survey, voids, finished: false } });
}
export const removeVoid = (plan: Surveyed, index: number): Surveyed =>
  settle({ ...plan, survey: { ...plan.survey, voids: plan.survey.voids.filter((_, i) => i !== index), finished: false } });

// ─────────────────────────── Portes et fenêtres du contour ───────────────────────────

/** Hauteurs supposées. Un plan vu de dessus ne les donne pas : l'utilisateur les corrige. */
const HEIGHTS: Record<SurveyOpening["kind"], { bottom: number; height: number }> = {
  window: { bottom: 0.95, height: 1.25 },
  french: { bottom: 0, height: 2.15 },
  entrance: { bottom: 0, height: 2.1 },
};
const MAX_WIDTH: Record<SurveyOpening["kind"], number> = { window: 20, french: 20, entrance: 2 };

const ends = ({ at, width }: Pick<SurveyOpening, "at" | "width">): [number, number] => [at - width / 2, at + width / 2];
const sameWall = (outline: Outline, o: Pick<SurveyOpening, "side" | "inset">, edge: Edge) =>
  o.side === edge.side && Math.abs(openingLine(outline, o) - edge.line) < TOUCH;

/** Remet chaque ouverture sur le contour. Celles dont le mur a disparu sont retirées. */
function settle(plan: Surveyed): Surveyed {
  const outline = outlineOf(plan);
  const edges = edgesOf(outline);
  const openings = plan.survey.openings.flatMap((o): SurveyOpening[] => {
    const line = openingLine(outline, o);
    const near = edges
      .filter((e) => e.side === o.side && Math.abs(e.line - line) < 0.3 && o.at > e.from - TOUCH && o.at < e.to + TOUCH)
      .sort((a, b) => Math.abs(a.line - line) - Math.abs(b.line - line))[0];
    if (!near || near.to - near.from < MIN_OPENING) return [];
    const width = cm(Math.min(o.width, near.to - near.from));
    return [{ ...o, inset: insetOf(outline, near), width, at: cm(clamp(o.at, near.from + width / 2, near.to - width / 2)) }];
  });
  return { ...plan, survey: { ...plan.survey, openings } };
}

/** Le pan de contour que désignent deux points cliqués, et la partie qu'ils délimitent. */
function edgeBetween(plan: Surveyed, a: Point, b: Point): { edge: Edge; from: number; to: number } | null {
  const across = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const [p, q] = across ? [a.x, b.x] : [a.y, b.y];
  const line = across ? (a.y + b.y) / 2 : (a.x + b.x) / 2;
  const [low, high] = [Math.min(p, q), Math.max(p, q)];
  const found = surveyEdges(plan)
    .filter((e) => isAcross(e.side) === across)
    .map((edge) => ({ edge, from: Math.max(low, edge.from), to: Math.min(high, edge.to), away: Math.abs(edge.line - line) }))
    // On clique dans l'épaisseur du mur plus souvent que dans la pièce.
    .filter((f) => f.away <= REACH && f.to - f.from >= MIN_OPENING - 1e-6)
    .sort((x, y) => x.away - y.away);
  return found[0] ?? null;
}

export type OpeningResult = { ok: true; plan: Surveyed; id: string } | { ok: false; message: string };

/** Place une ouverture entre deux points cliqués le long du contour : ses deux bords. */
export function placeOpening(plan: Surveyed, kind: SurveyOpening["kind"], a: Point, b: Point): OpeningResult {
  const refuse = (message: string): OpeningResult => ({ ok: false, message });
  const found = edgeBetween(plan, a, b);
  if (!found) return refuse("Cliquez sur les deux bords de l'ouverture, le long du contour bleu.");
  const width = cm(found.to - found.from);
  if (width > MAX_WIDTH[kind]) return refuse("Cette porte d'entrée serait trop large : cliquez sur ses deux bords, l'un après l'autre.");
  const outline = outlineOf(plan);
  // Un logement n'a qu'une porte d'entrée : la nouvelle remplace l'ancienne.
  const others = plan.survey.openings.filter((o) => !(kind === "entrance" && o.kind === "entrance"));
  if (others.length >= 40) return refuse("Ce logement a déjà beaucoup d'ouvertures.");
  const taken = others.some((o) => sameWall(outline, o, found.edge) && ends(o)[0] < found.to - TOUCH && ends(o)[1] > found.from + TOUCH);
  if (taken) return refuse("Il y a déjà une ouverture à cet endroit : choisissez-la pour la modifier.");
  const id = freeId("o", plan.survey.openings);
  const opening: SurveyOpening = {
    id, kind, side: found.edge.side, inset: insetOf(outline, found.edge), at: cm((found.from + found.to) / 2), width, ...HEIGHTS[kind], heightGiven: false,
  };
  return { ok: true, id, plan: { ...plan, survey: { ...plan.survey, openings: [...others, opening], finished: false } } };
}

/** La place dont dispose une ouverture sur son mur, entre ses voisines. */
export function openingRange(plan: Surveyed, id: string): [number, number] | null {
  const own = plan.survey.openings.find((o) => o.id === id);
  const outline = outlineOf(plan);
  const edge = own && edgesOf(outline).find((e) => sameWall(outline, own, e) && own.at > e.from && own.at < e.to);
  if (!edge) return null;
  let [low, high] = [edge.from, edge.to];
  for (const o of plan.survey.openings) {
    if (o.id === id || !sameWall(outline, o, edge)) continue;
    if (o.at < own.at) low = Math.max(low, ends(o)[1]);
    else high = Math.min(high, ends(o)[0]);
  }
  return [low, high];
}

/** Déplace un bord d'une ouverture, ou toute l'ouverture (`at`). */
export function stretchOpening(plan: Surveyed, id: string, part: "from" | "to" | "at", along: number): Surveyed {
  const range = openingRange(plan, id);
  const own = plan.survey.openings.find((o) => o.id === id);
  if (!range || !own) return plan;
  let [from, to] = ends(own);
  if (part === "at") {
    const middle = clamp(along, range[0] + own.width / 2, range[1] - own.width / 2);
    [from, to] = [middle - own.width / 2, middle + own.width / 2];
  } else if (part === "from") from = clamp(along, Math.max(range[0], to - MAX_WIDTH[own.kind]), to - MIN_OPENING);
  else to = clamp(along, from + MIN_OPENING, Math.min(range[1], from + MAX_WIDTH[own.kind]));
  return changeOpening(plan, id, { at: cm((from + to) / 2), width: cm(to - from) });
}

const changeOpening = (plan: Surveyed, id: string, change: Partial<SurveyOpening>): Surveyed => ({
  ...plan,
  survey: { ...plan.survey, openings: plan.survey.openings.map((o) => (o.id === id ? { ...o, ...change } : o)), finished: false },
});

/** Une fenêtre devient porte-fenêtre, ou l'inverse. Les hauteurs redeviennent supposées. */
export const setOpeningKind = (plan: Surveyed, id: string, kind: "window" | "french"): Surveyed =>
  changeOpening(plan, id, { kind, ...HEIGHTS[kind], heightGiven: false });
/** Les hauteurs mesurées par l'utilisateur. */
export const setOpeningHeights = (plan: Surveyed, id: string, bottom: number, height: number): Surveyed =>
  changeOpening(plan, id, { bottom: cm(clamp(bottom, 0, 3)), height: cm(clamp(height, MIN_OPENING, 4)), heightGiven: true });
export const removeOpening = (plan: Surveyed, id: string): Surveyed => ({
  ...plan,
  survey: { ...plan.survey, openings: plan.survey.openings.filter((o) => o.id !== id), finished: false },
});

// ─────────────────────────── Le logement qui en résulte ───────────────────────────

/** Surface mesurée sur le tracé : le contour, moins les cloisons, les murs, les poteaux et les gaines. */
export function measuredArea(plan: Surveyed): number {
  const solids = [...plan.walls.map(wallArea), ...plan.fixtures.map(fixtureArea)];
  return roundTo2(outlineCells(outlineOf(plan)).reduce((sum, c) => sum + clearArea(c, solids), 0));
}

/** Refuse un relevé incohérent, d'où qu'il vienne. `null` si tout va bien. */
export function surveyProblem(plan: Surveyed): string | null {
  const INVALID = "Ce relevé n'est pas cohérent : il n'a pas été enregistré.";
  const { survey, width, depth } = plan;
  const { openings, voids } = survey;
  if (!fits(width) || !fits(depth) || plan.flipped || spread(survey.scale) < 1) return INVALID;
  const inside = (v: Area) => v.x0 >= 0 && v.y0 >= 0 && v.x1 <= width + 1e-6 && v.y1 <= depth + 1e-6 && v.x1 - v.x0 > TOUCH && v.y1 - v.y0 > TOUCH;
  if (!voids.every(inside)) return INVALID;
  if (surfaceOf(outlineOf(plan)) < SURVEY_LIMITS.minArea) return "Ce logement est trop petit : vérifiez l'échelle du plan.";
  if (new Set(openings.map((o) => o.id)).size !== openings.length) return INVALID;
  if (openings.filter((o) => o.kind === "entrance").length !== 1) return "Indiquez la porte d'entrée du logement sur le plan.";
  for (const o of openings) {
    const range = openingRange(plan, o.id);
    const [from, to] = ends(o);
    if (!range || from < range[0] - TOUCH || to > range[1] + TOUCH) return INVALID;
  }
  return null;
}

/** Le logement tel qu'il a été redessiné : son enveloppe ne vient plus de la maquette du bâtiment. */
function surveyedShell(base: Shell, plan: Surveyed): Shell {
  const { survey, width, depth } = plan;
  const lit = (side: Side) => survey.openings.some((o) => o.side === side && o.kind !== "entrance");
  const shell: Shell = {
    ...base,
    area: measuredArea(plan),
    width,
    depth,
    flipped: plan.flipped,
    openings: survey.openings,
    voids: survey.voids,
    survey,
    exterior: { front: lit("front"), back: lit("back"), left: lit("left"), right: lit("right") },
    outdoor: { kind: "none", at: width / 2, width: 0 },
    as: (typology: Typology, envelope = typology) => ({ ...shell, typology, envelope }),
  };
  return shell;
}
/** L'enveloppe d'un logement pour ce plan : celle du relevé s'il y en a un, sinon celle du bâtiment. */
export const shellFor = (base: Shell, plan: Interior | null): Shell => (plan && isSurveyed(plan) ? surveyedShell(base, plan) : base);

/** Vrai tant que l'on relève l'existant : un changement corrige alors le relevé, ce n'est pas un projet. */
export const isTracing = ({ survey }: Pick<Shell, "survey">) => survey !== null && !survey.finished;

/**
 * Peut-on mesurer un projet entre ces deux états ? Oui si l'enveloppe est la même et si, pour un
 * logement redessiné, l'état existant était entièrement relevé.
 */
export function isProject(before: Shell, after: Shell): boolean {
  if (!before.survey && !after.survey) return true;
  if (!before.survey?.finished || !after.survey?.finished) return false;
  const signature = ({ width, depth, survey }: Shell) => JSON.stringify([width, depth, survey!.voids, survey!.openings]);
  return signature(before) === signature(after);
}
