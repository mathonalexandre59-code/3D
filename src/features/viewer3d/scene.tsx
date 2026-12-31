"use client";

import { GEOMETRY, cornersOnSite, type BuildingLayout } from "@/domain/building";
import type { Envelope } from "@/domain/changes";
import { mainStreet, siteEdges, type Site, type SiteMeasure } from "@/domain/site";
import { BuildingModel, type BuildingModelProps } from "./building-model";
import { EnvelopeVolume } from "./envelope-volume";
import { fitFrame } from "./geometry";
import { ABOUT_WITH_NEIGHBOURS } from "./ground";
import { SiteGround } from "./site-ground";
import { Surroundings } from "./surroundings";

/** Le terrain à dessiner sous les bâtiments, et ses mesures. */
export interface ShownSite {
  site: Site;
  measure: SiteMeasure;
}
/** Vers le soleil (vecteur de longueur 1), ou la nuit. */
export type SunDirection = [number, number, number] | "night";

export type CameraView = "perspective" | "facade" | "top";

/** Direction depuis laquelle on regarde le bâtiment (vecteurs de longueur 1). */
const DIRECTIONS: Record<CameraView, [number, number, number]> = {
  perspective: normalize([1.12, 0.52, 1]),
  facade: normalize([0, 0.06, 1]),
  top: normalize([0, 1, 0.02]),
};

/** Entouré de ses voisins, le projet se regarde de plus haut. */
const OVER_NEIGHBOURS = normalize([0.8, 0.92, 1]);
/** Plus plongeante, pour lire le plan de l'étage étudié. */
const FLOOR_DIRECTION = normalize([0.5, 1.15, 1]);

function normalize([x, y, z]: [number, number, number]): [number, number, number] {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/** Tourne une direction de regard pour faire face à un bâtiment. */
function facing([x, y, z]: [number, number, number], angle: number): [number, number, number] {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return [x * cos - z * sin, y, x * sin + z * cos];
}

/** Ce que la caméra cadre : tout le terrain, ou seulement les bâtiments quand on étudie un étage. */
function frameOf(layout: BuildingLayout, activeFloor: number | null) {
  if (activeFloor === null) return { x: 0, z: 0, width: layout.size.width, depth: layout.size.depth };
  const corners = layout.buildings.flatMap((b) => layout.cages.filter((c) => c.building === b.index).flatMap((c) => cornersOnSite(b, c.footprint)));
  const [xs, zs] = [corners.map((c) => c.x), corners.map((c) => c.z)];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  return { x: (x0 + x1) / 2 - layout.center.x, z: (z0 + z1) / 2 - layout.center.z, width: x1 - x0, depth: z1 - z0 };
}

/** L'orientation de la rue principale, d'où l'on regarde le projet. */
export const streetAngleOf = (shownSite: ShownSite | null) => shownSite && mainStreet(siteEdges(shownSite.site)).angle;

type Triple = [number, number, number];
/** D'où regarder, et vers où, pour que tout tienne dans l'image. */
export function viewpointOf(
  layout: BuildingLayout,
  { view, activeFloor, streetAngle, hasNeighbours }: {
    view: CameraView;
    activeFloor: number | null;
    /** Avec un terrain, on le regarde toujours depuis sa rue : les implantations se comparent d'un coup d'œil. */
    streetAngle: number | null;
    hasNeighbours: boolean;
  },
  fov: number,
  aspect: number,
): { position: Triple; target: Triple } {
  const frame = frameOf(layout, activeFloor);
  const front = layout.buildings[0]?.angle ?? 0;
  const visibleHeight = activeFloor === null ? layout.size.height : (activeFloor + 1) * GEOMETRY.floorHeight;
  const local = view !== "perspective" ? DIRECTIONS[view] : activeFloor !== null ? FLOOR_DIRECTION : hasNeighbours ? OVER_NEIGHBOURS : DIRECTIONS.perspective;
  // Vu de dessus, le terrain reste dans le même sens que sur son plan.
  const direction = view === "top" ? local : facing(local, view === "perspective" ? (streetAngle ?? front) : front);
  const half: Triple = [frame.width / 2 + 4, visibleHeight / 2 + 1, frame.depth / 2 + 4];
  const fit = fitFrame(half, direction, fov, aspect);
  const distance = fit.distance * 1.06;
  const target: Triple = [frame.x + fit.offset[0], visibleHeight / 2 + fit.offset[1], frame.z + fit.offset[2]];
  return { target, position: [target[0] + direction[0] * distance, target[1] + direction[1] * distance, target[2] + direction[2] * distance] };
}

/** Sans heure choisie : une lumière d'atelier, douce et toujours du même côté. */
const STUDIO: [number, number, number] = normalize([-0.55, 1.15, 0.9]);

/** La lumière, le sol et les bâtiments : les mêmes à l'écran et dans un document. */
export function Scene({ shownSite, sun, envelope, ...model }: BuildingModelProps & {
  shownSite: ShownSite | null;
  sun: SunDirection | null;
  /** Le gabarit permis par les consignes, à superposer à la maquette. */
  envelope: Envelope | null;
  hoveredUnitId: string | null;
  onHoverUnit: (unitId: string | null) => void;
}) {
  const { layout } = model;
  const { width, depth, height } = layout.size;
  const hasNeighbours = shownSite?.site.land != null;
  const reach = Math.hypot(width, depth, height) / 2 + (hasNeighbours ? ABOUT_WITH_NEIGHBOURS : 14);
  const isNight = sun === "night";
  const light = sun === null || isNight ? STUDIO : sun;
  const far = reach * 1.6;
  return (
    <>
      <hemisphereLight args={["#fbfdff", "#ccd6d6", isNight ? 1.1 : 1.75]} />
      <directionalLight
        position={[light[0] * far, light[1] * far, light[2] * far]}
        color="#fff7ea"
        intensity={isNight ? 0 : 2.15}
        castShadow={!isNight}
        shadow-mapSize={hasNeighbours ? [4096, 4096] : [2048, 2048]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-far={reach * 4}
        shadow-bias={-0.0004}
        shadow-normalBias={0.06}
      />
      <group position={[-layout.center.x, 0, -layout.center.z]}>
        {shownSite ? <SiteGround {...shownSite} layout={layout} /> : <Surroundings layout={layout} />}
        {envelope && <EnvelopeVolume envelope={envelope} />}
        <BuildingModel {...model} />
      </group>
    </>
  );
}
