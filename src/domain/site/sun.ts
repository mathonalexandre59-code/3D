import { GEOMETRY, heightOf, toSite, type BuildingLayout, type PlacedBuilding, type PlacedUnit } from "../building";
import type { Site, SitePoint } from "./schema";

/**
 * La course du soleil, et les heures de soleil direct reçues par les logements.
 *
 * Calcul géométrique : terrain plat, ciel dégagé. L'ombre des bâtiments voisins n'est comptée que si
 * leur hauteur est connue (parcelle choisie sur la carte). C'est un moyen de COMPARER des
 * implantations, pas une étude d'ensoleillement.
 */
export interface SunPosition {
  /** Hauteur au-dessus de l'horizon, en degrés. Négative la nuit. */
  altitude: number;
  /** Direction, en degrés depuis le nord, dans le sens des aiguilles d'une montre. */
  azimuth: number;
}
const RAD = Math.PI / 180;

/** `day` : jour de l'année. `hour` : heure SOLAIRE (midi quand le soleil est au plus haut). */
export function sunPosition(latitude: number, day: number, hour: number): SunPosition {
  const declination = -23.44 * Math.cos((360 / 365) * (day + 10) * RAD) * RAD;
  const lat = latitude * RAD;
  const angle = (hour - 12) * 15 * RAD;
  const altitude = Math.asin(Math.sin(lat) * Math.sin(declination) + Math.cos(lat) * Math.cos(declination) * Math.cos(angle));
  const azimuth = Math.atan2(-Math.cos(declination) * Math.sin(angle), Math.sin(declination) * Math.cos(lat) - Math.cos(declination) * Math.sin(lat) * Math.cos(angle));
  return { altitude: altitude / RAD, azimuth: ((azimuth / RAD) + 360) % 360 };
}

/** Les journées de référence. */
export const SUN_DAYS = {
  winter: { day: 355, label: "21 décembre" },
  equinox: { day: 80, label: "21 mars" },
  summer: { day: 172, label: "21 juin" },
} as const;
export type SunDay = keyof typeof SUN_DAYS;
/** Latitude utilisée tant que la commune n'est pas choisie : le centre de la France. */
export const DEFAULT_LATITUDE = 46.6;

/** Vers le soleil, sur le plan du terrain. */
export function towardSun(north: number, azimuth: number): SitePoint {
  const angle = (north + azimuth) * RAD;
  return { x: Math.sin(angle), y: -Math.cos(angle) };
}

const STEP = 1 / 6;

export interface Sunlight {
  /** Moyenne par logement, en heures. */
  average: number;
  /** Logements qui n'en reçoivent pas du tout. */
  none: number;
  /** Heures de chaque logement, par identifiant. */
  byUnit: ReadonlyMap<string, number>;
}

/** Les façades d'un logement qui ont des fenêtres : le milieu de chacune, et sa direction, sur le terrain. */
function facadesOf(unit: PlacedUnit, building: PlacedBuilding, through: boolean) {
  const out = unit.side === "front" ? 1 : -1;
  const faces = [{ x: unit.x, z: unit.z + (out * unit.depth) / 2, nx: 0, nz: out }];
  if (through) faces.push({ x: unit.x, z: unit.z - (out * unit.depth) / 2, nx: 0, nz: -out });
  if (unit.gables.left) faces.push({ x: unit.x - unit.width / 2, z: unit.z, nx: -1, nz: 0 });
  if (unit.gables.right) faces.push({ x: unit.x + unit.width / 2, z: unit.z, nx: 1, nz: 0 });
  return faces.map(({ x, z, nx, nz }) => {
    const at = toSite(building, { x, z });
    const tip = toSite(building, { x: x + nx, z: z + nz });
    return { at, normal: { x: tip.x - at.x, y: tip.z - at.z } };
  });
}

/** Les voisins dont la hauteur est connue : les seuls dont l'ombre peut être calculée. */
export const shadingNeighbours = (site: { land?: Site["land"] }) => (site.land?.around.buildings ?? []).filter((b): b is { outline: SitePoint[]; height: number } => b.height !== null && b.height > 0);

/** `null` si l'orientation du terrain n'est pas connue. */
export function sunlightOf(site: Pick<Site, "north" | "latitude"> & Partial<Pick<Site, "land">>, layout: BuildingLayout, when: SunDay = "winter"): Sunlight | null {
  if (site.north === null) return null;
  const positions = Array.from({ length: Math.round(24 / STEP) }, (_, i) => sunPosition(site.latitude ?? DEFAULT_LATITUDE, SUN_DAYS[when].day, (i + 0.5) * STEP))
    .filter((p) => p.altitude > 0)
    .map(({ altitude, azimuth }) => ({ to: towardSun(site.north!, azimuth), rise: Math.tan(altitude * RAD) }));

  const neighbours = shadingNeighbours(site);
  /** Un voisin passe-t-il entre ce point et le soleil ? Le rayon est suivi jusqu'au premier mur croisé. */
  const isBehind = (from: SitePoint, height: number, to: SitePoint, rise: number) =>
    neighbours.some(({ outline, height: top }) => {
      if (top <= height) return false;
      const most = (top - height) / rise;
      return outline.some((a, i) => {
        const b = outline[(i + 1) % outline.length];
        const [ex, ey] = [b.x - a.x, b.y - a.y];
        const across = to.x * ey - to.y * ex;
        if (Math.abs(across) < 1e-9) return false;
        const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / across;
        const s = ((a.x - from.x) * to.y - (a.y - from.y) * to.x) / across;
        return t > 0 && t < most && s >= 0 && s <= 1;
      });
    });

  /** Un autre bâtiment passe-t-il entre ce point et le soleil ? */
  const isShaded = (from: { x: number; z: number }, height: number, own: number, to: SitePoint, rise: number) =>
    layout.buildings.some((b) => {
      if (b.index === own) return false;
      const back = { x: 0, z: 0, angle: -b.angle };
      const p = toSite(back, { x: from.x - b.x, z: from.z - b.z });
      const d = toSite(back, { x: to.x, z: to.y });
      return layout.cages.some(({ building, footprint, levels }) => {
        if (building !== b.index) return false;
        let [near, far] = [0, Infinity];
        for (const [at, along, center, size] of [[p.x, d.x, footprint.x, footprint.width], [p.z, d.z, footprint.z, footprint.depth]]) {
          const [low, high] = [center - size / 2 - at, center + size / 2 - at];
          if (Math.abs(along) < 1e-9) {
            if (low > 0 || high < 0) return false;
          } else {
            near = Math.max(near, Math.min(low / along, high / along));
            far = Math.min(far, Math.max(low / along, high / along));
          }
        }
        return near < far && height + near * rise < heightOf(levels);
      });
    });

  const byUnit = new Map<string, number>();
  for (const unit of layout.units) {
    const building = layout.buildings.find((b) => b.index === unit.building)!;
    const through = layout.cages.find((c) => c.name === unit.cage)!.footprint.depth === unit.depth;
    const faces = facadesOf(unit, building, through);
    const height = (unit.floor + 0.5) * GEOMETRY.floorHeight;
    const lit = positions.filter(({ to, rise }) =>
      faces.some(({ at, normal }) => normal.x * to.x + normal.y * to.y > 0.02 && !isShaded(at, height, unit.building, to, rise) && !isBehind({ x: at.x, y: at.z }, height, to, rise)),
    );
    byUnit.set(unit.unitId, lit.length * STEP);
  }
  const hours = [...byUnit.values()];
  return {
    average: Math.round((hours.reduce((a, b) => a + b, 0) / Math.max(1, hours.length)) * 10) / 10,
    none: hours.filter((h) => h === 0).length,
    byUnit,
  };
}
