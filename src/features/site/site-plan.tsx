import { useMemo, type ReactNode } from "react";
import type { BuildingLayout } from "@/domain/building";
import { floorLabel, formatNumber, plural, type Program } from "@/domain/program";
import { measureProgram } from "@/domain/requirements";
import {
  LAND_LIMITS,
  SITE_DRAWING,
  add,
  buildingQuads,
  direction,
  siteArea,
  siteEdges,
  type Land,
  type ParkingBay,
  type Region,
  type Site,
  type SiteEdge,
  type SiteMeasure,
  type SitePoint,
} from "@/domain/site";

export const SITE_COLORS = {
  lawn: "#dcebd6",
  limit: "#5f7f63",
  street: "#cbd3dd",
  lane: "#bcc6d1",
  path: "#efe6d3",
  building: "#1f4d8f",
  active: "#0c2142",
  out: "#b3261e",
  ground: "#e2e7ed",
  neighbour: "#f8fafb",
  built: "#c9d1db",
  reserved: "#8a5a12",
} as const;

export const toPath = (points: readonly SitePoint[], closed = true) =>
  points.map(({ x, y }, i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ") + (closed ? "Z" : "");

/** Des surfaces, trous compris. À remplir avec `fillRule="evenodd"`. */
export const regionPath = (regions: readonly Region[]) => regions.map(({ outer, holes }) => [outer, ...holes].map((ring) => toPath(ring)).join(" ")).join(" ");

/** Le cadre du dessin : tout le terrain et une marge pour ses rues, en mètres. */
export function planFrame(outline: readonly SitePoint[], margin: number) {
  const [xs, ys] = [outline.map((p) => p.x), outline.map((p) => p.y)];
  const [x, y] = [Math.min(...xs) - margin, Math.min(...ys) - margin];
  return { x, y, width: Math.max(...xs) + margin - x, height: Math.max(...ys) + margin - y };
}

/** Les parcelles et les bâtiments voisins, tels que relevés. Ce qui reste entre les parcelles, c'est la rue. */
export function Neighbours({ site, land }: { site: Site; land: Land }) {
  const { x, y, width, height } = planFrame(site.outline, LAND_LIMITS.reach);
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill={SITE_COLORS.ground} />
      <path d={land.around.parcels.map((p) => toPath(p)).join(" ")} fill={SITE_COLORS.neighbour} stroke="#d3dae3" strokeWidth={0.25} />
      <path d={land.around.buildings.map((b) => toPath(b.outline)).join(" ")} fill={SITE_COLORS.built} stroke="#aeb9c6" strokeWidth={0.2} />
    </g>
  );
}

const STREET_WIDTH = 7;
/** La rue, dessinée au-delà de la limite et prolongée de part et d'autre. */
function StreetBand({ edge: { a, b, inward, length } }: { edge: SiteEdge }) {
  const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const [from, to] = [add(a, along, -200), add(b, along, 200)];
  const shift = (p: SitePoint, by: number) => add(p, inward, -by);
  const line = (by: number) => toPath([shift(from, by), shift(to, by)], false);
  return (
    <g>
      <path d={line(STREET_WIDTH / 2 + 1.5)} stroke={SITE_COLORS.street} strokeWidth={STREET_WIDTH + 3} />
      <path d={line(0.75)} stroke="#eef1f5" strokeWidth={1.5} />
      <path d={line(STREET_WIDTH / 2 + 1.5)} stroke="#fff" strokeWidth={0.25} strokeDasharray="3 4" />
    </g>
  );
}

function Bay({ bay }: { bay: ParkingBay }) {
  const { spaceWidth, spaceLength, aisle } = SITE_DRAWING;
  const [along, across] = [direction(bay.angle), direction(bay.angle + 90)];
  const perRow = Math.round(bay.length / spaceWidth);
  const half = bay.double ? spaceLength + aisle / 2 : (spaceLength + aisle) / 2;
  // Une seule rangée : les places sont d'un côté, l'allée de l'autre.
  const rows = bay.double ? [[-half, -half + spaceLength], [half - spaceLength, half]] : [[-half, -half + spaceLength]];
  const at = (i: number, y: number) => add(add(bay.center, along, i * spaceWidth - bay.length / 2), across, y);
  return (
    <g>
      <path d={toPath([at(0, -half), at(perRow, -half), at(perRow, half), at(0, half)])} fill={SITE_COLORS.lane} />
      <path
        d={rows.flatMap(([y0, y1]) => Array.from({ length: perRow + 1 }, (_, i) => toPath([at(i, y0), at(i, y1)], false))).join(" ")}
        stroke="#fff"
        strokeWidth={0.18}
      />
    </g>
  );
}

const Surroundings = ({ site }: { site: Site }) =>
  site.land ? <Neighbours site={site} land={site.land} /> : siteEdges(site).filter((e) => e.street).map((edge) => <StreetBand key={edge.index} edge={edge} />);

/** Le terrain vu de dessus : mêmes données que la maquette 3D. Se place dans un `<svg>` en mètres. */
export function SitePlan({ site, layout, measure, activeBuilding = null, faded = false, quiet = false, background, children }: {
  site: Site;
  layout: BuildingLayout;
  measure: SiteMeasure;
  activeBuilding?: number | null;
  /** Pendant un déplacement, les places et les voies ne sont plus à jour. */
  faded?: boolean;
  /** On regarde la parcelle : les bâtiments du projet s'effacent. */
  quiet?: boolean;
  /** Ce qui remplace les abords dessinés : une photo. */
  background?: ReactNode;
  /** Entre le sol et les bâtiments : retraits, zones réservées. */
  children?: ReactNode;
}) {
  return (
    <g strokeLinecap="butt" fill="none">
      {background ?? <Surroundings site={site} />}
      <path d={toPath(site.outline)} fill={SITE_COLORS.lawn} fillOpacity={background ? 0.35 : 1} />
      {children}
      <g opacity={faded ? 0.35 : 1}>
        {measure.lanes.map(({ points, width }, i) => (
          <path key={i} d={toPath(points, false)} stroke={SITE_COLORS.lane} strokeWidth={width} strokeLinejoin="round" />
        ))}
        {measure.bays.map((bay, i) => <Bay key={i} bay={bay} />)}
        {measure.paths.map(({ points, width }, i) => (
          <path key={i} d={toPath(points, false)} stroke={SITE_COLORS.path} strokeWidth={width} strokeLinejoin="round" strokeLinecap="round" />
        ))}
      </g>
      {buildingQuads(layout).map(({ building, quads }) => (
        <g key={building.index} opacity={quiet ? 0.18 : 1} fill={building.index === activeBuilding ? SITE_COLORS.active : SITE_COLORS.building}>
          {quads.map((quad, i) => <path key={i} d={toPath(quad)} stroke="#fff" strokeWidth={0.2} />)}
        </g>
      ))}
      <path d={toPath(site.outline)} stroke={SITE_COLORS.limit} strokeWidth={0.5} strokeLinejoin="round" />
    </g>
  );
}

/** La parcelle seule, avant toute implantation. */
export function PlotPreview({ site, height }: { site: Site; height: number }) {
  const frame = planFrame(site.outline, 7);
  return (
    <svg viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`} style={{ height }} className="block w-full" role="img" aria-label={`Terrain de ${formatNumber(siteArea(site))} m²`}>
      <Surroundings site={site} />
      <path d={toPath(site.outline)} fill={SITE_COLORS.lawn} stroke={SITE_COLORS.limit} strokeWidth={0.5} strokeLinejoin="round" />
    </svg>
  );
}

/** Le plan en petit : pour comparer des implantations. */
export function SiteThumbnail({ program, height, className }: { program: Program; height: number; className?: string }) {
  const { site, layout } = useMemo(() => measureProgram(program), [program]);
  if (!program.site || !site) return null;
  const frame = planFrame(program.site.outline, 7);
  const levels = Math.max(...layout.buildings.map((b) => b.levels));
  return (
    <svg
      viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
      style={{ height }}
      className={className ?? "block w-full rounded-lg bg-[#f4f6f9]"}
      role="img"
      aria-label={`Plan du terrain : ${siteArea(program.site)} m², ${plural(layout.buildings.length, "bâtiment")}, ${floorLabel(levels - 1)}, ${plural(site.spaces, "place")} de stationnement`}
    >
      <SitePlan site={program.site} layout={layout} measure={site} />
    </svg>
  );
}
