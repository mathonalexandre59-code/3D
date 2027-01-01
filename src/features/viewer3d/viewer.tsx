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
import { isInSight, toSite, type BuildingLayout } from "@/domain/building";
import { formatArea } from "@/domain/program";
import type { Envelope } from "@/domain/changes";
import type { BuildingModelProps } from "./building-model";
import { SLAB, WALL_HEIGHT, floorBase } from "./geometry";
import { LabelLayer, LabelProjector, type Label } from "./labels";
import { Scene, streetAngleOf, viewpointOf, type CameraView, type ShownSite } from "./scene";
import { PHOTO, type SunDirection } from "./stage";
import { pixelRatio } from "./use-webgl";

export interface ViewerHandle {
  show: (view: CameraView) => void;
  zoom: (direction: "in" | "out") => void;
}

function CameraRig({
  layout,
  activeFloor,
  highlightedUnitIds,
  streetAngle,
  hasNeighbours,
  ref,
}: Pick<BuildingModelProps, "layout" | "activeFloor" | "highlightedUnitIds"> & {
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
  /** Vrai quand la vue d'ensemble est prise de l'autre côté du bâtiment. */
  const behind = useRef(false);
  const isFirst = useRef(true);
  /** Vrai dès que l'utilisateur a choisi son propre point de vue. */
  const moved = useRef(false);
  const framedFloor = useRef(activeFloor);
  const { width, depth, height } = layout.size;

  const pointOf = useCallback(
    (next: CameraView, fromBehind: boolean) => viewpointOf(layout, { view: next, activeFloor, streetAngle, hasNeighbours, fromBehind }, camera.fov, aspect),
    [layout, activeFloor, streetAngle, hasNeighbours, camera, aspect],
  );
  const show = useCallback(
    (next: CameraView, fromBehind = false) => {
      view.current = next;
      behind.current = fromBehind;
      moved.current = false;
      const { position, target } = pointOf(next, fromBehind);
      const smooth =
        !isFirst.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      isFirst.current = false;
      void controls.current?.setLookAt(
        ...position,
        ...target,
        smooth,
      );
      // Sans animation, rien d'autre ne demande une nouvelle image.
      invalidate();
    },
    [pointOf, invalidate],
  );

  // Recadre au démarrage, quand l'étage étudié change, et quand le bâtiment ou l'écran change
  // de taille ; dans ce dernier cas, sauf si l'utilisateur a choisi son point de vue.
  useEffect(() => {
    const sameFloor = framedFloor.current === activeFloor;
    framedFloor.current = activeFloor;
    if (!(moved.current && sameFloor)) show(view.current, behind.current);
  }, [show, activeFloor]);

  // Une proposition dont aucun logement ne se voit d'ici : on passe de l'autre côté du bâtiment.
  useEffect(() => {
    if (!highlightedUnitIds?.size || activeFloor !== null || view.current !== "perspective") return;
    const sees = ([x, , z]: readonly [number, number, number]) => isInSight(layout, highlightedUnitIds, { x: x + layout.center.x, z: z + layout.center.z });
    if (sees(moved.current ? camera.position.toArray() : pointOf("perspective", behind.current).position)) return;
    const side = [false, true].find((fromBehind) => sees(pointOf("perspective", fromBehind).position));
    if (side !== undefined) show("perspective", side);
  }, [highlightedUnitIds, layout, activeFloor, camera, pointOf, show]);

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
  const hasNeighbours = shownSite?.site.land != null;
  const [hoveredUnitId, setHoveredUnitId] = useState<string | null>(null);
  const labelElements = useRef(new Map<string, HTMLElement>());
  // Le logement sélectionné a déjà sa fiche : pas de bulle en double.
  const bubbleUnitId = hoveredUnitId === model.selectedUnitId ? null : hoveredUnitId;
  const streetAngle = useMemo(() => streetAngleOf(shownSite), [shownSite]);
  const labels = useMemo(
    () => buildingLabels(layout, activeFloor, bubbleUnitId, highlightedUnitIds, isOpen),
    [layout, activeFloor, bubbleUnitId, highlightedUnitIds, isOpen],
  );

  return (
    <div className="relative h-full" style={{ cursor: hoveredUnitId ? "pointer" : "grab" }}>
      <Canvas
        gl={PHOTO}
        shadows="percentage"
        // N'affiche une image que si quelque chose change : économise la batterie.
        frameloop="demand"
        dpr={pixelRatio(2)}
        camera={{ fov: 32, near: 1, far: 2500, position: [40, 30, 60] }}
        onPointerMissed={(event) => event.type === "click" && onClearSelection()}
        role="img"
        aria-label="Maquette 3D du bâtiment. Le tableau « Logements » donne accès aux mêmes informations au clavier."
      >
        <Scene {...model} shownSite={shownSite} sun={sun} envelope={envelope} hoveredUnitId={hoveredUnitId} onHoverUnit={setHoveredUnitId} />
        <CameraRig ref={ref} layout={layout} activeFloor={activeFloor} highlightedUnitIds={highlightedUnitIds} streetAngle={streetAngle} hasNeighbours={hasNeighbours} />
        <LabelProjector labels={labels} elements={labelElements} />
      </Canvas>
      <LabelLayer labels={labels} elements={labelElements} />
    </div>
  );
}
