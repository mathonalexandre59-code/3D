import type { Operation } from "../changes";
import { TYPOLOGIES, byTypology, computeMetrics, formatNumber, type Program } from "../program";
import { mergeRequirements, type Requirement } from "../requirements/schema";
import { assumedOutline, newSite, northFromStreet, rectangle, reshape, sameArea, siteArea, type Site } from "../site";
import { mixTotal, type Found } from "./read";

/** Le terrain après lecture des faits, ou celui de départ s'ils n'en disent rien. */
export function siteFrom(found: readonly Found[], current: Site | null, requirements: readonly Requirement[], latitude: number | null = null): { site: Site | null; notes: string[] } {
  const notes: string[] = [];
  const last = <K extends Found["kind"]>(kind: K) => found.findLast((f): f is Extract<Found, { kind: K }> => f.kind === kind);
  const size = last("site_size");
  const area = last("site_area")?.area;
  let site = current;
  // La parcelle a été choisie au cadastre : sa vraie forme vaut mieux qu'une surface écrite dans un texte.
  if (site?.land && (size || (area !== undefined && !sameArea(site, area)))) {
    notes.push(`La forme du terrain vient du cadastre (${formatNumber(Math.round(siteArea(site)))} m²) : elle est gardée. Pour en changer, ouvrez « Terrain ».`);
  } else if (size) {
    const outline = rectangle(size.width, size.depth);
    site = site ? reshape(site, outline, false, requirements) : newSite({ outline, assumedShape: false, latitude }, requirements);
    if (area !== undefined && Math.abs(area - size.width * size.depth) > 1) notes.push("Les dimensions et la surface du terrain ne correspondent pas : ce sont les dimensions qui comptent.");
  } else if (area !== undefined && !(site && sameArea(site, area))) {
    if (site && !site.assumedShape) notes.push("La forme dessinée ne correspond plus à cette surface : elle est remplacée par un rectangle.");
    site = site ? reshape(site, assumedOutline(area), true, requirements) : newSite({ outline: assumedOutline(area), assumedShape: true, latitude }, requirements);
  }
  const street = last("street_side");
  const mode = last("parking_mode");
  if (site && street) site = { ...site, north: northFromStreet(site, street.azimuth) };
  if (site && mode) site = { ...site, parking: mode.mode };
  if (!site && (street || mode)) notes.push("Donnez la surface ou les dimensions du terrain : l'orientation et le stationnement s'y rapportent.");
  return { site, notes };
}

export const requirementsIn = (found: readonly Found[]): Requirement[] => found.flatMap((f) => (f.kind === "requirement" ? [f.requirement] : []));

/**
 * Traduit ce qui a été lu en opérations sur un programme existant. Rien n'est appliqué : c'est une
 * proposition, vérifiée et recalculée comme toutes les autres.
 */
export function operationsFrom(found: readonly Found[], program: Program, latitude: number | null = null, createId: () => string = () => crypto.randomUUID()): { operations: Operation[]; notes: string[] } {
  const operations: Operation[] = [];
  const added = requirementsIn(found);
  // « En R+3 », sans dire « maximum » : c'est un souhait de hauteur, pas une limite.
  const floors = found.findLast((f) => f.kind === "floors");
  if (floors && !added.some((r) => r.subject === "floors")) {
    added.push({ id: createId(), subject: "floors", typology: null, min: null, max: floors.count, text: "", level: "wish", source: { kind: "chat", label: "", quote: "", page: null, date: null } });
  }
  const dropped = new Set(found.flatMap((f) => (f.kind === "drop" ? f.subjects : [])));
  const kept = program.requirements.filter((r) => !dropped.has(r.subject));
  const requirements = mergeRequirements(kept, added);
  const { site, notes } = siteFrom(found, program.site, requirements, latitude);
  if (dropped.size > 0 && kept.length === program.requirements.length) notes.push("Aucune consigne de ce type n'est enregistrée.");
  if (site && site !== program.site) operations.push({ action: "set_site", site });
  if (added.length > 0 || kept.length < program.requirements.length) operations.push({ action: "set_requirements", requirements });

  const mix = found.findLast((f) => f.kind === "mix")?.mix;
  if (mix && mixTotal(mix) > 0) {
    const { byTypology: now } = computeMetrics(program);
    const changes = byTypology((t) => (mix[t] ?? 0) - now[t].count);
    if (TYPOLOGIES.some((t) => changes[t] !== 0)) operations.push({ action: "update_typology_distribution", changes });
  }
  for (const f of found) {
    if (f.kind === "unit_area" && program.units.some((u) => u.typology === f.typology)) operations.push({ action: "set_typology_area", typology: f.typology, area: f.area });
    if (f.kind === "price" || f.kind === "budget") operations.push({ action: "set_project_figure", figure: f.kind === "price" ? "price_per_sqm" : "budget", value: f.value });
  }
  return { operations, notes };
}
