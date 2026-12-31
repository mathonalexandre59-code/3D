import { distance, mainStreet, polygonArea, siteEdges } from "./geometry";
import { SITE_LIMITS, outlineProblem, type Access, type Placement, type Site, type SitePoint } from "./schema";
import { MAX_KEEP_OUTS, type KeepOut } from "./land";
import { roundPoint, slotFinder, type Clearances } from "./slots";
import { labelPoint } from "./polygons";

/*
 * Les gestes de l'écran « Terrain ». Chacun rend un nouveau terrain, ou `null` s'il le rendrait
 * inutilisable (côtés qui se croisent, surface nulle…) : l'écran garde alors le précédent.
 */
const checked = (site: Site): Site | null => (outlineProblem(site.outline) ? null : site);
const withOutline = (site: Site, outline: SitePoint[]) => checked({ ...site, outline, assumedShape: false });

export const moveVertex = (site: Site, index: number, to: SitePoint) =>
  withOutline(site, site.outline.map((p, i) => (i === index ? roundPoint(to) : p)));

/** Coupe un côté en deux. Les deux moitiés longent la même rue ; un accès garde sa place. */
export function insertVertex(site: Site, edge: number, at = 0.5): Site | null {
  const { outline } = site;
  if (outline.length >= SITE_LIMITS.maxPoints) return null;
  const [a, b] = [outline[edge], outline[(edge + 1) % outline.length]];
  const point = roundPoint({ x: a.x + (b.x - a.x) * at, y: a.y + (b.y - a.y) * at });
  const after = (e: number) => (e > edge ? e + 1 : e);
  const access = (value: Access | null): Access | null => {
    if (!value || value.edge !== edge) return value && { ...value, edge: after(value.edge) };
    return value.at <= at ? { edge, at: value.at / at } : { edge: edge + 1, at: (value.at - at) / (1 - at) };
  };
  return withOutline(
    {
      ...site,
      streets: site.streets.flatMap((e) => (e === edge ? [e, e + 1] : [after(e)])),
      vehicleAccess: access(site.vehicleAccess),
      pedestrianAccess: access(site.pedestrianAccess),
    },
    [...outline.slice(0, edge + 1), point, ...outline.slice(edge + 1)],
  );
}

/** Retire un sommet : ses deux côtés n'en font plus qu'un, sur rue si l'un des deux l'était. */
export function removeVertex(site: Site, index: number): Site | null {
  const n = site.outline.length;
  if (n <= 3) return null;
  const previous = (index - 1 + n) % n;
  const joined = previous > index ? previous - 1 : previous;
  const map = (e: number) => (e === index || e === previous ? joined : e > index ? e - 1 : e);
  const access = (value: Access | null) => (!value || value.edge === index || value.edge === previous ? null : { ...value, edge: map(value.edge) });
  return withOutline(
    {
      ...site,
      streets: [...new Set(site.streets.map(map))],
      vehicleAccess: access(site.vehicleAccess),
      pedestrianAccess: access(site.pedestrianAccess),
    },
    site.outline.filter((_, i) => i !== index),
  );
}

/** Largeur et profondeur d'un terrain rectangulaire, sinon `null`. */
export function rectangleSize(outline: readonly SitePoint[]): { width: number; depth: number } | null {
  if (outline.length !== 4) return null;
  const [a, b, c, d] = outline;
  const isRight = (o: SitePoint, p: SitePoint, q: SitePoint) => Math.abs((p.x - o.x) * (q.x - o.x) + (p.y - o.y) * (q.y - o.y)) < 0.02 * distance(o, p) * distance(o, q);
  return isRight(a, b, d) && isRight(b, a, c) && isRight(c, b, d) ? { width: distance(a, b), depth: distance(b, c) } : null;
}

/** Donne à un côté sa longueur exacte. Un rectangle reste un rectangle ; sinon, seul le bout du côté bouge. */
export function setEdgeLength(site: Site, edge: number, length: number): Site | null {
  const { outline } = site;
  const n = outline.length;
  const [a, b] = [outline[edge], outline[(edge + 1) % n]];
  const now = distance(a, b);
  if (length < 1 || now === 0) return null;
  const by = { x: ((b.x - a.x) / now) * (length - now), y: ((b.y - a.y) / now) * (length - now) };
  const moved = rectangleSize(outline) ? [(edge + 1) % n, (edge + 2) % n] : [(edge + 1) % n];
  return withOutline(site, outline.map((p, i) => (moved.includes(i) ? roundPoint({ x: p.x + by.x, y: p.y + by.y }) : p)));
}

export const toggleStreet = (site: Site, edge: number): Site => ({
  ...site,
  streets: site.streets.includes(edge) ? site.streets.filter((e) => e !== edge) : [...site.streets, edge].sort((a, b) => a - b),
});

/** Le point du contour le plus proche : c'est là que se pose un accès que l'on fait glisser. */
export function nearestOnOutline({ outline, streets }: Pick<Site, "outline" | "streets">, p: SitePoint): Access {
  let best: Access & { away: number } = { edge: 0, at: 0.5, away: Infinity };
  for (const { index, a, b, length } of siteEdges({ outline, streets })) {
    const at = Math.min(1, Math.max(0, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2));
    const away = Math.hypot(a.x + (b.x - a.x) * at - p.x, a.y + (b.y - a.y) * at - p.y);
    if (away < best.away) best = { edge: index, at: Math.round(at * 1000) / 1000, away };
  }
  return { edge: best.edge, at: best.at };
}

/** Entre -180 et 180 degrés. */
export const normalAngle = (angle: number) => Math.round((((angle % 360) + 540) % 360 - 180) * 100) / 100;

export const moveBuilding = (site: Site, index: number, change: Partial<Placement>): Site => ({
  ...site,
  kind: "custom",
  buildings: site.buildings.map((b, i) => {
    if (i !== index) return b;
    const next = { ...b, ...change };
    return { ...next, ...roundPoint(next), angle: normalAngle(next.angle) };
  }),
});

/** Ajoute un bâtiment là où il reste de la place, sinon au milieu : l'utilisateur le déplace ensuite. */
export function addBuilding(site: Site, clearances: Clearances): Site | null {
  const n = site.buildings.length;
  if (n >= SITE_LIMITS.maxBuildings) return null;
  const taken = (p: SitePoint) => Math.min(...site.buildings.map((b) => distance(b, p)));
  const finder = slotFinder(site, clearances);
  const free = (["parallel", "corner", "blocks", "back"] as const).flatMap((kind) => finder.slots(kind) ?? []).sort((a, b) => taken(b.center) - taken(a.center))[0];
  const center = free?.center ?? { x: site.buildings[0].x + 10, y: site.buildings[0].y + 10 };
  const share = 1 / (n + 1);
  return {
    ...site,
    kind: "custom",
    buildings: [...site.buildings.map((b) => ({ ...b, share: b.share * (1 - share) })), { ...roundPoint(center), angle: normalAngle(free?.angle ?? mainStreet(siteEdges(site)).angle), share }],
  };
}

export function removeBuilding(site: Site, index: number): Site | null {
  const kept = site.buildings.filter((_, i) => i !== index);
  if (kept.length === 0) return null;
  const whole = kept.reduce((sum, b) => sum + b.share, 0);
  return { ...site, kind: "custom", buildings: kept.map((b) => ({ ...b, share: b.share / whole })) };
}

/** Change la part d'un bâtiment ; les autres se partagent le reste, dans les mêmes proportions. */
export function setShare(site: Site, index: number, share: number): Site {
  const others = site.buildings.reduce((sum, b, i) => (i === index ? sum : sum + b.share), 0);
  const least = 0.05 * (site.buildings.length - 1);
  const next = Math.min(1 - least, Math.max(0.05, share));
  return { ...site, buildings: site.buildings.map((b, i) => ({ ...b, share: i === index ? next : Math.max(0.02, (b.share / others) * (1 - next)) })) };
}

/** « 2 500 m² », sans surprise d'arrondi : la surface d'un contour tapé au centimètre. */
export const siteArea = (site: Pick<Site, "outline">) => Math.round(polygonArea(site.outline) * 10) / 10;

// ─────────────────────────── Zones à ne pas construire ───────────────────────────

const withZone = (site: Site, index: number, outline: SitePoint[]): Site | null =>
  outlineIsClean(outline) ? { ...site, keepOut: site.keepOut.map((z, i) => (i === index ? { ...z, outline } : z)) } : null;
/** Une zone peut être plus petite qu'un terrain, mais ses côtés ne se croisent pas non plus. */
const outlineIsClean = (outline: readonly SitePoint[]) => {
  const problem = outlineProblem(outline);
  return polygonArea(outline) > 1 && (problem === null || problem.startsWith("Le terrain doit faire"));
};

export const addKeepOut = (site: Site, zone: KeepOut): Site | null =>
  site.keepOut.length >= MAX_KEEP_OUTS || site.keepOut.some((z) => z.id === zone.id) ? null : { ...site, keepOut: [...site.keepOut, zone] };
/** Une zone carrée au milieu du terrain, à déplacer et à déformer ensuite. */
export function newKeepOut(site: Site, id: string): KeepOut {
  const { x, y } = labelPoint(site.outline);
  const half = Math.max(2, Math.min(8, Math.round(Math.sqrt(polygonArea(site.outline)) / 10)));
  return { id, label: "Zone à préserver", outline: [[-half, -half], [half, -half], [half, half], [-half, half]].map(([dx, dy]) => roundPoint({ x: x + dx, y: y + dy })) };
}
export const removeKeepOut = (site: Site, index: number): Site => ({ ...site, keepOut: site.keepOut.filter((_, i) => i !== index) });
export const renameKeepOut = (site: Site, index: number, label: string): Site => ({ ...site, keepOut: site.keepOut.map((z, i) => (i === index ? { ...z, label } : z)) });
export const moveKeepOut = (site: Site, index: number, by: SitePoint) =>
  withZone(site, index, site.keepOut[index].outline.map((p) => roundPoint({ x: p.x + by.x, y: p.y + by.y })));
export const moveKeepOutCorner = (site: Site, index: number, corner: number, to: SitePoint) =>
  withZone(site, index, site.keepOut[index].outline.map((p, i) => (i === corner ? roundPoint(to) : p)));
