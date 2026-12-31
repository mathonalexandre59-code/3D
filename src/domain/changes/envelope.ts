import { GEOMETRY, heightOf, levelsUnder } from "../building";
import { LIMITS } from "../program";
import type { Requirement } from "../requirements";
import { around, cutOut, polygonArea, regionsArea, siteEdges, type Clearances, type Region, type Site } from "../site";
import { clearancesFor, value } from "./placing";

/**
 * La zone constructible et le gabarit : où les règles permettent de poser un bâtiment, et jusqu'à
 * quelle hauteur. C'est une lecture géométrique des consignes saisies, pas un droit à construire :
 * le stationnement, les espaces verts et la forme des logements réduisent encore ce maximum.
 */
export interface EnvelopeLevel {
  /** Pour un bâtiment de ce nombre de niveaux. */
  floors: number;
  height: number;
  /** Où il peut se trouver, façades comprises. */
  regions: Region[];
  area: number;
}
export interface Envelope {
  /** Du rez-de-chaussée au plus haut permis. Un seul niveau quand aucune hauteur n'est fixée. */
  levels: EnvelopeLevel[];
  /** Vrai si une consigne limite la hauteur ou le nombre de niveaux. */
  hasHeight: boolean;
  /** Le nombre de niveaux le plus élevé que les règles laissent, ou `null` sans règle de hauteur. */
  maxFloors: number | null;
  /** Emprise la plus grande permise par les consignes, en m². `null` : aucune. */
  footprintLimit: number | null;
  /** Le plus grand volume théorique : une emprise multipliée par un nombre de niveaux. `null` sans règle de hauteur. */
  most: { floors: number; footprint: number; floorArea: number } | null;
}

/** Où un bâtiment peut être posé, retraits et zones réservées déduits. */
export function buildableRegions(site: Pick<Site, "outline" | "streets" | "keepOut">, clearances: Pick<Clearances, "street" | "boundary">): Region[] {
  const bands = siteEdges(site).flatMap((e) => {
    const margin = e.street ? clearances.street : clearances.boundary;
    return margin > 0 ? [around(e.a, e.b, margin)] : [];
  });
  return cutOut(site.outline, [...bands, ...site.keepOut.map((z) => z.outline)]);
}

export function envelopeOf(site: Pick<Site, "outline" | "streets" | "keepOut">, requirements: readonly Requirement[]): Envelope {
  const maxHeight = value(requirements, "height", "max");
  const maxFloors = value(requirements, "floors", "max");
  const hasHeight = maxHeight !== null || maxFloors !== null;
  const top = hasHeight ? Math.min(maxFloors ?? LIMITS.maxFloors, maxHeight === null ? LIMITS.maxFloors : levelsUnder(maxHeight)) : 1;
  const share = value(requirements, "footprint_share", "max");
  const footprint = value(requirements, "footprint_area", "max");
  const limits = [share === null ? null : (share / 100) * polygonArea(site.outline), footprint].filter((n) => n !== null);
  const footprintLimit = limits.length > 0 ? Math.min(...limits) : null;

  // Sans règle liée à la hauteur, la zone est la même à tous les niveaux.
  const known = new Map<number, EnvelopeLevel["regions"]>();
  const levels = Array.from({ length: Math.max(0, top) }, (_, i): EnvelopeLevel => {
    const height = heightOf(i + 1);
    const clearances = clearancesFor(requirements, height);
    if (!known.has(clearances.boundary)) known.set(clearances.boundary, buildableRegions(site, clearances));
    const regions = known.get(clearances.boundary)!;
    return { floors: i + 1, height, regions, area: regionsArea(regions) };
  });
  const most = hasHeight
    ? levels.reduce<Envelope["most"]>((best, { floors, area }) => {
        const own = Math.min(area, footprintLimit ?? Infinity);
        return own > 0 && (!best || own * floors > best.floorArea) ? { floors, footprint: own, floorArea: own * floors } : best;
      }, null)
    : null;
  return { levels, hasHeight, maxFloors: hasHeight ? top : null, footprintLimit, most };
}

/** Le niveau du gabarit qui s'applique à un bâtiment : au-delà de la hauteur permise, celui du plus haut permis. */
export const levelFor = ({ levels }: Envelope, floors: number): EnvelopeLevel | null => levels[Math.min(Math.max(1, floors), levels.length) - 1] ?? null;

/** Du sol au plancher haut du dernier niveau, sans l'acrotère : pour dessiner le gabarit étage par étage. */
export const bottomOf = (floors: number) => (floors - 1) * GEOMETRY.floorHeight;
