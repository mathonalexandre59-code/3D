"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Vector3, type Group, type PerspectiveCamera } from "three";
import { TYPOLOGY_COLORS } from "@/components/typology-colors";
import { layoutBuilding, toSite, type BuildingLayout, type PlacedUnit } from "@/domain/building";
import { interiorOf } from "@/domain/interior";
import { formatArea, type Program } from "@/domain/program";
import { measureProgram } from "@/domain/requirements";
import { mainStreet, siteEdges } from "@/domain/site";
import { BuildingModel } from "../viewer3d/building-model";
import { SLAB, fitFrame, floorBase } from "../viewer3d/geometry";
import { LabelLayer, LabelProjector, type Label } from "../viewer3d/labels";
import { SiteGround } from "../viewer3d/site-ground";
import { PHOTO, Stage } from "../viewer3d/stage";
import { Ready, unit as unitVector } from "./scene";
import { pixelRatio } from "../viewer3d/use-webgl";
import { unitToVisit } from "./unit-to-visit";

const nothing = () => {};
const FOV = 28;
/** D'où tombent les étages, et jusqu'où se soulève le toit, en mètres. */
const [DROP, LIFT] = [46, 60];
/** Les longueurs que sait montrer l'échelle graphique, en mètres. */
const RULES = [1, 2, 5, 10, 20, 50];

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Avancement d'un mouvement entre deux moments du défilement. */
const during = (progress: number, from: number, to: number) => smooth(clamp((progress - from) / (to - from)));

interface Shot {
  direction: Vector3;
  target: Vector3;
  distance: number;
}

/** Tourne une direction pour regarder depuis la rue. */
const facing = ([x, y, z]: readonly [number, number, number], angle: number): [number, number, number] => {
  const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
  return unitVector([x * cos - z * sin, y, x * sin + z * cos]);
};

/** Les quatre points de vue, du terrain au logement. `aspect` : la partie de l'écran laissée libre par le texte. */
function shotsOf(layout: BuildingLayout, unit: PlacedUnit, street: number, aspect: number): Shot[] {
  const { width, depth, height } = layout.size;
  const shot = (from: readonly [number, number, number], half: [number, number, number], center: [number, number, number]): Shot => {
    const direction = facing(from, street);
    const fit = fitFrame(half, direction, FOV, aspect);
    return { direction: new Vector3(...direction), distance: fit.distance, target: new Vector3(...center).add(new Vector3(...fit.offset)) };
  };
  const at = toSite(layout.buildings.find((b) => b.index === unit.building)!, unit);
  const floor = floorBase(unit.floor) + SLAB;
  const middle = (axis: "x" | "z") => layout.buildings.reduce((sum, b) => sum + b[axis], 0) / layout.buildings.length - layout.center[axis];
  const reach = Math.max(unit.width, unit.depth) / 2 + 1.2;
  return [
    shot([0.35, 1.5, 1], [width / 2 + 3, 0.5, depth / 2 + 3], [0, 0, 0]),
    shot([0.95, 0.62, 1], [width / 2 - 5, height / 2, depth / 2 - 5], [middle("x") / 2, height / 2, middle("z") / 2]),
    shot([0.8, 1.5, 1], [width / 2 - 4, 1, depth / 2 - 4], [middle("x"), floor, middle("z")]),
    shot([0.45, 1.9, 1], [reach, 0.4, reach], [at.x - layout.center.x, floor, at.z - layout.center.z]),
  ];
}

/** Suit le défilement : caméra, étages qui se posent, toit qui se soulève, échelle graphique. */
function Director({ shots, scrollRef, still, floorsRef, lidRef, openedRef, ruleRef, wide }: {
  shots: Shot[];
  /** L'avancement demandé par le défilement : de -1 (terrain nu) à 0 (vu d'en haut), puis jusqu'à 3 (logement). */
  scrollRef: RefObject<{ progress: number; changed: () => void }>;
  still: boolean;
  floorsRef: RefObject<(Group | null)[]>;
  lidRef: RefObject<Group | null>;
  openedRef: RefObject<Group | null>;
  ruleRef: RefObject<HTMLDivElement | null>;
  wide: boolean;
}) {
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const size = useThree((s) => s.size);
  const now = useRef<number | null>(null);
  useLayoutEffect(() => {
    const state = scrollRef.current;
    state.changed = invalidate;
    return () => {
      state.changed = nothing;
    };
  }, [scrollRef, invalidate]);
  useLayoutEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    // Le texte occupe la gauche : le point visé se décale d'autant vers la droite.
    if (wide) camera.setViewOffset(size.width, size.height, -size.width * 0.17, 0, size.width, size.height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    invalidate();
  }, [get, size, wide, invalidate, shots]);

  useFrame(({ camera, gl }, delta) => {
    const wanted = still ? Math.max(0, Math.round(scrollRef.current.progress)) : scrollRef.current.progress;
    const from = now.current ?? wanted;
    const next = still || Math.abs(wanted - from) < 0.0008 ? wanted : from + (wanted - from) * Math.min(1, Math.min(delta, 0.05) * 9);
    now.current = next;
    if (next !== wanted) invalidate();
    // Les étages bougent : leurs ombres aussi.
    if (next !== from && next < 2.05) gl.shadowMap.needsUpdate = true;

    const index = Math.min(shots.length - 2, Math.max(0, Math.floor(next)));
    const t = during(next - index, 0.12, 0.88);
    const [a, b] = [shots[index], shots[index + 1]];
    const direction = a.direction.clone().lerp(b.direction, t).normalize();
    const target = a.target.clone().lerp(b.target, t);
    // La distance varie par rapports égaux : la descente garde la même vitesse à l'œil.
    const distance = a.distance * (b.distance / a.distance) ** t;
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target);

    floorsRef.current.forEach((group, floor) => {
      if (!group) return;
      const landed = during(next, -0.72 + floor * 0.09, -0.42 + floor * 0.09);
      group.position.y = (1 - landed) * DROP;
      group.visible = landed > 0;
    });
    const raised = during(next, 1.2, 1.85);
    if (lidRef.current) {
      lidRef.current.position.y += raised * LIFT;
      lidRef.current.visible = lidRef.current.visible && raised < 1;
    }
    if (openedRef.current) openedRef.current.visible = raised > 0.002;

    if (ruleRef.current) {
      const pixels = size.height / 2 / Math.tan((FOV * Math.PI) / 360) / distance;
      const length = [...RULES].reverse().find((m) => m * pixels <= 190) ?? 1;
      ruleRef.current.style.width = `${length * pixels}px`;
      ruleRef.current.dataset.length = `${length} m`;
    }
  });
  return null;
}

/** Le même projet, du terrain au logement : la vraie maquette de l'application, étage par étage. */
export default function DescentScene({ program, scroll, step, still, rule, wide, onReady }: {
  program: Program;
  scroll: RefObject<{ progress: number; changed: () => void }>;
  step: number;
  still: boolean;
  rule: RefObject<HTMLDivElement | null>;
  wide: boolean;
  onReady: () => void;
}) {
  const layout = useMemo(() => layoutBuilding(program), [program]);
  const unit = useMemo(() => unitToVisit(layout), [layout]);
  const top = layout.floorCount - 1;
  const interiors = useMemo(() => layout.units.filter((u) => u.floor === top).flatMap((u) => interiorOf(program, u.unitId, layout) ?? []), [layout, program, top]);
  const measure = useMemo(() => measureProgram(program).site!, [program]);
  const only = useMemo(
    () => Array.from({ length: layout.floorCount }, (_, floor) => new Set(Array.from({ length: layout.floorCount }, (__, f) => f).filter((f) => f !== floor))),
    [layout.floorCount],
  );
  const alone = useMemo(() => (step === 3 ? new Set([unit.unitId]) : null), [step, unit]);
  const street = useMemo(() => mainStreet(siteEdges(program.site!)).angle, [program.site]);
  const stepped = useMemo(() => [step], [step]);
  const floors = useRef<(Group | null)[]>([]);
  const lid = useRef<Group | null>(null);
  const opened = useRef<Group | null>(null);
  const elements = useRef(new Map<string, HTMLElement>());

  const labels = useMemo((): Label[] => {
    if (step !== 2) return [];
    return layout.units
      .filter((u) => u.floor === top)
      .map((u) => {
        const at = toSite(layout.buildings.find((b) => b.index === u.building)!, u);
        const { fill, text } = TYPOLOGY_COLORS[u.typology];
        return {
          id: u.unitId,
          position: [at.x - layout.center.x, floorBase(top) + SLAB + 0.6, at.z - layout.center.z],
          content: (
            <span className="lp-rise block rounded-md px-1.5 py-0.5 text-center text-xs leading-tight font-semibold whitespace-nowrap" style={{ background: fill, color: text }}>
              {u.typology}
              <span className="block text-[10px] font-normal max-sm:hidden">{formatArea(u.area)}</span>
            </span>
          ),
        };
      });
  }, [layout, step, top]);

  const model = { layout, activeFloor: null, colored: false, selectedUnitId: null, hoveredUnitId: null, interiors: null, highlightedUnitIds: null, onSelectUnit: nothing, onHoverUnit: nothing };
  return (
    <>
      <Canvas gl={PHOTO} shadows="percentage" frameloop="demand" dpr={pixelRatio(1.75)} camera={{ fov: FOV, near: 1, far: 2500 }} style={{ pointerEvents: "none" }} aria-hidden>
        <Stage layout={layout} streetAngle={street} watch={stepped} live>
          <group position={[-layout.center.x, 0, -layout.center.z]}>
            <SiteGround site={program.site!} measure={measure} layout={layout} />
            {only.map((hidden, floor) => (
              <group
                key={floor}
                ref={(group) => {
                  floors.current[floor] = group;
                  if (floor === top) lid.current = group;
                }}
              >
                <BuildingModel {...model} hiddenFloors={hidden} />
              </group>
            ))}
            {/* Sous le dernier étage, le même, coupé et meublé : il apparaît quand le toit se soulève. */}
            <group ref={opened} visible={false}>
              <BuildingModel {...model} hiddenFloors={only[top]} activeFloor={top} interiors={interiors} highlightedUnitIds={alone} />
            </group>
          </group>
        </Stage>
        <Framing layout={layout} program={program} unit={unit} wide={wide} scrollRef={scroll} still={still} floorsRef={floors} lidRef={lid} openedRef={opened} ruleRef={rule} />
        <LabelProjector labels={labels} elements={elements} />
        <Ready onReady={onReady} />
      </Canvas>
      <LabelLayer labels={labels} elements={elements} />
    </>
  );
}

function Framing({ layout, program, unit, ...rest }: { layout: BuildingLayout; program: Program; unit: PlacedUnit } & Omit<Parameters<typeof Director>[0], "shots">) {
  const aspect = useThree((s) => s.size.width / Math.max(s.size.height, 1));
  const shots = useMemo(() => shotsOf(layout, unit, mainStreet(siteEdges(program.site!)).angle, aspect * (rest.wide ? 0.62 : 0.96)), [layout, unit, program.site, aspect, rest.wide]);
  return <Director shots={shots} {...rest} />;
}
