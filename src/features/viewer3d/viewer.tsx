"use client";

import { CameraControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from "react";
import type { PerspectiveCamera } from "three";
import { TYPOLOGY_COLORS } from "@/components/typology-colors";
import { GEOMETRY, cornersOnSite, toSite, type BuildingLayout } from "@/domain/building";
import { formatArea } from "@/domain/program";
import { BuildingModel, type BuildingModelProps } from "./building-model";
import { SLAB, WALL_HEIGHT, fitFrame, floorBase } from "./geometry";
import { LabelLayer, LabelProjector, type Label } from "./labels";
import { mainStreet, siteEdges, type Site, type SiteMeasure } from "@/domain/site";
import type { Envelope } from "@/domain/changes";
import { EnvelopeVolume } from "./envelope-volume";
import { ABOUT_WITH_NEIGHBOURS } from "./ground";
import { SiteGround } from "./site-ground";
import { Surroundings } from "./surroundings";
import { pixelRatio } from "./use-webgl";

/** Le terrain à dessiner sous les bâtiments, et ses mesures. */
export interface ShownSite {
  site: Site;
  measure: SiteMeasure;
}
/** Vers le soleil (vecteur de longueur 1), ou la nuit. */
export type SunDirection = [number, number, number] | "night";

export type CameraView = "perspective" | "facade" | "top";

export interface ViewerHandle {
  show: (view: CameraView) => void;
  zoom: (direction: "in" | "out") => void;
}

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

function CameraRig({
  layout,
  activeFloor,
  streetAngle,
  hasNeighbours,
  ref,
}: Pick<BuildingModelProps, "layout" | "activeFloor"> & {
  hasNeighbours: boolean;
  /** Avec un terrain, on le regarde toujours depuis sa rue : les implantations se comparent d'un coup d'œil. */
  streetAngle: number | null;
  ref?: Ref<ViewerHandle>;
}) {
  const controls = useRef<CameraControls>(null);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const invalidate = useThree((s) => s.invalidate);
  const aspect = useThree((s) => s.size.width / Math.max(s.size.height, 1));
  const view = useRef<CameraView>("perspective");
  const isFirst = useRef(true);
  /** Vrai dès que l'utilisateur a choisi son propre point de vue. */
  const moved = useRef(false);
  const framedFloor = useRef(activeFloor);
  const { width, depth, height } = layout.size;
  const frame = useMemo(() => frameOf(layout, activeFloor), [layout, activeFloor]);
  const front = layout.buildings[0]?.angle ?? 0;

  const show = useCallback(
    (next: CameraView) => {
      view.current = next;
      moved.current = false;
      const visibleHeight =
        activeFloor === null ? height : (activeFloor + 1) * GEOMETRY.floorHeight;
      const local = next !== "perspective" ? DIRECTIONS[next] : activeFloor !== null ? FLOOR_DIRECTION : hasNeighbours ? OVER_NEIGHBOURS : DIRECTIONS.perspective;
      // Vu de dessus, le terrain reste dans le même sens que sur son plan.
      const direction = next === "top" ? local : facing(local, next === "perspective" ? (streetAngle ?? front) : front);
      const half: [number, number, number] = [frame.width / 2 + 4, visibleHeight / 2 + 1, frame.depth / 2 + 4];
      const fit = fitFrame(half, direction, camera.fov, aspect);
      const distance = fit.distance * 1.06;
      const target = [frame.x + fit.offset[0], visibleHeight / 2 + fit.offset[1], frame.z + fit.offset[2]] as const;
      const smooth =
        !isFirst.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      isFirst.current = false;
      void controls.current?.setLookAt(
        target[0] + direction[0] * distance,
        target[1] + direction[1] * distance,
        target[2] + direction[2] * distance,
        ...target,
        smooth,
      );
      // Sans animation, rien d'autre ne demande une nouvelle image.
      invalidate();
    },
    [activeFloor, front, hasNeighbours, streetAngle, aspect, camera, frame, height, invalidate],
  );

  // Recadre au démarrage, quand l'étage étudié change, et quand le bâtiment ou l'écran change
  // de taille ; dans ce dernier cas, sauf si l'utilisateur a choisi son point de vue.
  useEffect(() => {
    const sameFloor = framedFloor.current === activeFloor;
    framedFloor.current = activeFloor;
    if (!(moved.current && sameFloor)) show(view.current);
  }, [show, activeFloor]);

  useImperativeHandle(
    ref,
    () => ({
      show,
      zoom: (direction) => {
        const c = controls.current;
        moved.current = true;
        if (c) void c.dolly(c.distance * (direction === "in" ? 0.22 : -0.28), true);
      },
    }),
    [show],
  );

  return (
    <CameraControls
      ref={controls}
      makeDefault
      onControl={() => {
        moved.current = true;
      }}
      minDistance={8}
      maxDistance={Math.max(width, depth, height) * 5 + 40}
      maxPolarAngle={Math.PI / 2 - 0.02}
      smoothTime={0.35}
    />
  );
}

/** Étiquettes de l'étage étudié, et bulle du logement survolé. */
function buildingLabels(
  layout: BuildingLayout,
  activeFloor: number | null,
  bubbleUnitId: string | null,
  highlightedUnitIds: ReadonlySet<string> | null,
  isOpen: boolean,
): Label[] {
  // La scène est centrée sur le terrain ; chaque logement est décrit dans le repère de son bâtiment.
  const over = (unit: BuildingLayout["units"][number], y: number): [number, number, number] => {
    const { x, z } = toSite(layout.buildings.find((b) => b.index === unit.building)!, unit);
    return [x - layout.center.x, y, z - layout.center.z];
  };
  const top = (floor: number) => floorBase(floor) + SLAB + (isOpen ? 0.6 : WALL_HEIGHT);
  const labels = layout.units
    .filter((unit) => unit.floor === activeFloor)
    .map((unit): Label => ({
      id: unit.unitId,
      position: over(unit, top(unit.floor)),
      content: (
        <span
          className={clsx(
            "block text-center text-[11px] leading-tight font-semibold whitespace-nowrap select-none",
            isOpen && "rounded-md px-1.5 py-0.5 shadow-sm",
          )}
          // Sur un logement éclairci, seul un texte foncé reste lisible. Sur des meubles, il faut un fond.
          style={
            !highlightedUnitIds || highlightedUnitIds.has(unit.unitId)
              ? { color: TYPOLOGY_COLORS[unit.typology].text, background: isOpen ? TYPOLOGY_COLORS[unit.typology].fill : undefined }
              : { color: "#42526a", background: isOpen ? "#ffffff" : undefined }
          }
        >
          {unit.typology}
          {/* La surface laisse la place aux meubles. Elle reste affichée au survol. */}
          {!isOpen && <span className="block text-[10px] font-normal">{formatArea(unit.area)}</span>}
        </span>
      ),
    }));
  const hovered = layout.units.find((unit) => unit.unitId === bubbleUnitId);
  if (hovered) {
    labels.push({
      id: "hovered",
      position: over(hovered, top(hovered.floor) + 1.6),
      content: (
        <span className="block rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-white shadow-lg">
          {hovered.label} · {hovered.typology} · {formatArea(hovered.area)}
        </span>
      ),
    });
  }
  return labels;
}

/** Sans heure choisie : une lumière d'atelier, douce et toujours du même côté. */
const STUDIO: [number, number, number] = normalize([-0.55, 1.15, 0.9]);

export default function Viewer({
  ref,
  onClearSelection,
  shownSite,
  sun,
  envelope,
  ...model
}: BuildingModelProps & {
  /** Le gabarit permis par les consignes, à superposer à la maquette. */
  envelope: Envelope | null;
  ref?: Ref<ViewerHandle>; onClearSelection: () => void; shownSite: ShownSite | null; sun: SunDirection | null }) {
  const { layout, activeFloor, highlightedUnitIds } = model;
  const isOpen = model.interiors !== null;
  const { width, depth, height } = layout.size;
  const hasNeighbours = shownSite?.site.land != null;
  const reach = Math.hypot(width, depth, height) / 2 + (hasNeighbours ? ABOUT_WITH_NEIGHBOURS : 14);
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const labelElements = useRef(new Map<string, HTMLElement>());
  // Le logement sélectionné a déjà sa fiche : pas de bulle en double.
  const bubbleUnitId = hoveredUnitId === model.selectedUnitId ? null : hoveredUnitId;
  const streetAngle = useMemo(() => shownSite && mainStreet(siteEdges(shownSite.site)).angle, [shownSite]);
  const labels = useMemo(
    () => buildingLabels(layout, activeFloor, bubbleUnitId, highlightedUnitIds, isOpen),
    [layout, activeFloor, bubbleUnitId, highlightedUnitIds, isOpen],
  );
  const isNight = sun === "night";
  const light = sun === null || isNight ? STUDIO : sun;
  const far = reach * 1.6;

  return (
    <div className="relative h-full" style={{ cursor: hoveredUnitId ? "pointer" : "grab" }}>
      <Canvas
        // `flat` : pas de correction de teinte, les couleurs restent celles de la légende.
        flat
        shadows="percentage"
        // N'affiche une image que si quelque chose change : économise la batterie.
        frameloop="demand"
        dpr={pixelRatio(2)}
        camera={{ fov: 32, near: 1, far: 2500, position: [40, 30, 60] }}
        onPointerMissed={(event) => event.type === "click" && onClearSelection()}
        role="img"
        aria-label="Maquette 3D du bâtiment. Le tableau « Logements » donne accès aux mêmes informations au clavier."
      >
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
          <BuildingModel {...model} hoveredUnitId={hoveredUnitId} onHoverUnit={setHoveredUnitId} />
        </group>
        <CameraRig ref={ref} layout={layout} activeFloor={activeFloor} streetAngle={streetAngle} hasNeighbours={hasNeighbours} />
        <LabelProjector labels={labels} elements={labelElements} />
      </Canvas>
      <LabelLayer labels={labels} elements={labelElements} />
    </div>
  );
}
