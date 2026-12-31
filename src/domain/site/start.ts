import { findRequirement, type Requirement } from "../requirements/schema";
import { mainStreet, polygonArea, siteEdges } from "./geometry";
import type { Site, SitePoint } from "./schema";
import { defaultPlacement, type Clearances } from "./slots";

/** Un terrain rectangulaire, la rue en bas du plan. */
export const rectangle = (width: number, depth: number): SitePoint[] => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: depth },
  { x: 0, y: depth },
];
/** Le côté du bas, dans `rectangle`. */
export const RECTANGLE_STREET = 2;

/** Forme SUPPOSÉE quand seule la surface est connue : un rectangle un peu plus profond que large. */
export function assumedOutline(area: number): SitePoint[] {
  const width = Math.round(Math.sqrt(area / 1.25) * 2) / 2;
  return rectangle(width, Math.round((area / width) * 1000) / 1000);
}

/** Les distances minimales connues avant toute étude, pour poser le bâtiment au bon endroit. */
export const startClearances = (requirements: readonly Requirement[]): Clearances => ({
  street: findRequirement(requirements, "street_setback")?.min ?? 0,
  boundary: findRequirement(requirements, "boundary_setback")?.min ?? 0,
  gap: 3,
});

const placed = (site: Omit<Site, "buildings" | "kind">, requirements: readonly Requirement[]): Site => ({
  ...site,
  kind: "custom",
  buildings: defaultPlacement(site, startClearances(requirements)),
});

export function newSite(
  facts: Pick<Site, "outline" | "assumedShape"> & Partial<Site>,
  requirements: readonly Requirement[] = [],
): Site {
  return placed(
    { streets: [RECTANGLE_STREET], north: null, latitude: null, vehicleAccess: null, pedestrianAccess: null, parking: "surface", reference: "", land: null, keepOut: [], ...facts },
    requirements,
  );
}

/** Une autre forme de terrain : ce qui en dépend (accès, bâtiments, relevé de la parcelle) est refait ou oublié. */
export const reshape = (site: Site, outline: SitePoint[], assumedShape: boolean, requirements: readonly Requirement[] = []): Site =>
  placed({ ...site, outline, assumedShape, north: site.land ? null : site.north, streets: [RECTANGLE_STREET], vehicleAccess: null, pedestrianAccess: null, land: null, keepOut: [] }, requirements);

/** Le nord, quand on sait de quel côté se trouve la rue principale (0 = nord, 90 = est, 180 = sud). */
export function northFromStreet(site: Pick<Site, "outline" | "streets">, azimuth: number): number {
  const { inward } = mainStreet(siteEdges(site));
  const outward = (Math.atan2(-inward.x, inward.y) * 180) / Math.PI;
  return Math.round((((outward - azimuth) % 360) + 360) % 360);
}

export const sameArea = (site: Pick<Site, "outline">, area: number) => Math.abs(polygonArea(site.outline) - area) < 1;
