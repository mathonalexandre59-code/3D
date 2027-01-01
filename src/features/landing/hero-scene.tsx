"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { PerspectiveCamera } from "three";
import { layoutBuilding, toSite, type BuildingLayout } from "@/domain/building";
import { formatArea, type Program } from "@/domain/program";
import { measureProgram } from "@/domain/requirements";
import { mainStreet, siteEdges } from "@/domain/site";
import { BuildingModel } from "../viewer3d/building-model";
import { SLAB, WALL_HEIGHT, fitFrame, floorBase } from "../viewer3d/geometry";
import { LabelLayer, LabelProjector, type Label } from "../viewer3d/labels";
import { SiteGround } from "../viewer3d/site-ground";
import { PHOTO, Stage } from "../viewer3d/stage";
import { Surroundings } from "../viewer3d/surroundings";
import { pixelRatio } from "../viewer3d/use-webgl";
import { Ready, unit } from "./scene";
import { useInView } from "./use-in-view";
import { useReducedMotion } from "./use-reduced-motion";

const NONE: ReadonlySet<number> = new Set();
const nothing = () => {};
/** Ici, seul le programme change les volumes. */
const NOTHING_ELSE: readonly unknown[] = [];
const FROM = unit([1.12, 0.5, 1]);
/**
 * Le cadre où la maquette touche les quatre bords, largeur sur hauteur. Dans un cadre plus étroit, elle est réduite
 * sans changer de perspective : elle se superpose ainsi à l'image qui l'attend (`scripts/build-hero-poster.mjs`).
 */
const FRAME = 1060 / 502;
/** Le balancement de la maquette quand personne n'y touche, en radians. */
const SWAY = 0.16;

/** Tourne autour du bâtiment : au doigt ou à la souris, sinon très lentement. */
function Rig({ layout, front, turn, moving }: { layout: BuildingLayout; front: number; turn: RefObject<number>; moving: boolean }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const aspect = useThree((s) => s.size.width / Math.max(s.size.height, 1));
  const invalidate = useThree((s) => s.invalidate);
  const now = useRef<{ angle: number; distance: number; target: [number, number, number] } | null>(null);
  const clock = useRef(0);
  const { width, depth, height } = layout.size;

  useLayoutEffect(() => invalidate(), [layout, aspect, invalidate]);
  useFrame(({ camera: lens }, delta) => {
    const zoom = Math.min(1, aspect / FRAME);
    if (lens.zoom !== zoom) {
      lens.zoom = zoom;
      lens.updateProjectionMatrix();
    }
    if (moving) clock.current += Math.min(delta, 0.05);
    const wanted = turn.current + Math.sin(clock.current * 0.22) * SWAY - (front * Math.PI) / 180;
    const eased = now.current ? now.current.angle + (wanted - now.current.angle) * (moving ? Math.min(1, delta * 7) : 1) : wanted;
    const direction = turned(eased);
    // Le cadrage est calculé pour l'angle de départ : la maquette ne « respire » pas en tournant.
    const fit = fitFrame([width / 2 + 2, height / 2 + 0.5, depth / 2 + 2], turned((-front * Math.PI) / 180), camera.fov, FRAME);
    const blend = now.current && moving ? Math.min(1, delta * 3.2) : 1;
    const from = now.current ?? { distance: fit.distance, target: [fit.offset[0], height / 2 + fit.offset[1], fit.offset[2]] as [number, number, number] };
    const goal = [fit.offset[0], height / 2 + fit.offset[1], fit.offset[2]];
    const target = from.target.map((v, i) => v + (goal[i] - v) * blend) as [number, number, number];
    const distance = from.distance + (fit.distance - from.distance) * blend;
    now.current = { angle: eased, distance, target };
    camera.position.set(target[0] + direction[0] * distance, target[1] + direction[1] * distance, target[2] + direction[2] * distance);
    camera.lookAt(...target);
  });
  return null;
}
function turned(angle: number): [number, number, number] {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [FROM[0] * cos + FROM[2] * sin, FROM[1], FROM[2] * cos - FROM[0] * sin];
}

/** La maquette du haut de page : celle de l'application, dessinée à partir du programme affiché. */
export default function HeroScene({ program, highlighted, onReady }: { program: Program; highlighted: ReadonlySet<string> | null; onReady: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const inView = useInView(container);
  const moving = !useReducedMotion() && inView;
  const layout = useMemo(() => layoutBuilding(program), [program]);
  const ground = useMemo(() => program.site && { site: program.site, measure: measureProgram(program).site! }, [program]);
  // Avec un terrain, on regarde toujours depuis la rue.
  const front = useMemo(() => (program.site ? mainStreet(siteEdges(program.site)).angle : 0), [program.site]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const elements = useRef(new Map<string, HTMLElement>());
  const turn = useRef(0);
  const refresh = useRef<() => void>(nothing);

  const labels = useMemo((): Label[] => {
    const hovered = layout.units.find((u) => u.unitId === hoveredId);
    if (!hovered) return [];
    const { x, z } = toSite(layout.buildings.find((b) => b.index === hovered.building)!, hovered);
    return [
      {
        id: "hovered",
        position: [x - layout.center.x, floorBase(hovered.floor) + SLAB + WALL_HEIGHT + 1.4, z - layout.center.z],
        content: (
          <span className="block rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-white shadow-lg">
            {hovered.label} · {hovered.typology} · {formatArea(hovered.area)}
          </span>
        ),
      },
    ];
  }, [layout, hoveredId]);

  return (
    <div
      ref={container}
      className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing"
      onPointerDown={(event) => {
        const [startX, startTurn] = [event.clientX, turn.current];
        const move = (e: PointerEvent) => {
          turn.current = startTurn - (e.clientX - startX) * 0.006;
          refresh.current();
        };
        const end = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", end);
          window.removeEventListener("pointercancel", end);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", end);
      }}
    >
      <Canvas
        gl={PHOTO}
        shadows="percentage"
        frameloop={moving ? "always" : "demand"}
        dpr={pixelRatio(1.75)}
        camera={{ fov: 26, near: 1, far: 2500 }}
        role="img"
        aria-label="Maquette 3D du programme affiché. Ses chiffres sont écrits juste à côté."
      >
        <Stage layout={layout} streetAngle={front} watch={NOTHING_ELSE}>
          <group position={[-layout.center.x, 0, -layout.center.z]}>
            {ground ? <SiteGround {...ground} layout={layout} /> : <Surroundings layout={layout} />}
            <BuildingModel
              layout={layout}
              hiddenFloors={NONE}
              activeFloor={null}
              highlightedUnitIds={highlighted}
              selectedUnitId={null}
              hoveredUnitId={hoveredId}
              interiors={null}
              colored={false}
              onSelectUnit={nothing}
              onHoverUnit={setHoveredId}
            />
          </group>
        </Stage>
        <Rig layout={layout} front={front} turn={turn} moving={moving} />
        <LabelProjector labels={labels} elements={elements} />
        <Refresher refreshRef={refresh} />
        <Ready onReady={onReady} />
      </Canvas>
      <LabelLayer labels={labels} elements={elements} />
    </div>
  );
}

/** Redessine la maquette quand le visiteur la tourne alors que rien d'autre ne bouge. */
function Refresher({ refreshRef }: { refreshRef: RefObject<() => void> }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    refreshRef.current = invalidate;
  }, [invalidate, refreshRef]);
  return null;
}
