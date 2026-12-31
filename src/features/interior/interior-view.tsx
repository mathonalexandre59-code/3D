"use client";

import { CameraControls, PerspectiveCamera } from "@react-three/drei";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { clsx } from "clsx";
import { Minus, PanelTop, Plus, Rotate3d, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState, type Ref, type RefObject } from "react";
import { CustomToneMapping, Plane, Raycaster, Vector2, Vector3, type PerspectiveCamera as Camera } from "three";
import { moveItem, roomAt, viewpointOf, type Interior, type Item, type Point, type Room, type Shell, type Viewpoint } from "@/domain/interior";
import { formatArea } from "@/domain/program";
import { fitDistance } from "../viewer3d/geometry";
import { LabelLayer, LabelProjector, type Label } from "../viewer3d/labels";
import { Envelope, Fixtures, OUTER, RoomFloor, Walls } from "./plan-drawing";
import { AMBIENCE_IDS, AMBIENCES, type Ambience } from "./scene/ambiences";
import { Apartment, isClick, planPoint } from "./scene/apartment";
import { useFurnitureLoaded } from "./scene/furniture-models";
import { useLight, useLitPlan } from "./scene/light/use-light";
import { Setting } from "./scene/setting";
import { CUT } from "./scene/structure";
import { WalkRig, type CameraPose, type WalkHandle } from "./scene/walk-rig";
import { pixelRatio } from "../viewer3d/use-webgl";
import type { OpenStudio, Selection } from "./use-studio";

const floating = "rounded-xl border border-line bg-surface/95 shadow-float";
const FOV = 34;
const VIEWS = {
  perspective: new Vector3(0.28, 1.05, 0.92).normalize(),
  top: new Vector3(0, 1, 0.001).normalize(),
};
type View = keyof typeof VIEWS;

/** La caméra de la maquette : on tourne autour du logement, coupé à hauteur d'épaule. */
function ModelRig({ ref, shell, pose, enabled }: { ref: Ref<CameraControls>; enabled: boolean; shell: Shell; pose: RefObject<CameraPose | null> }) {
  const get = useThree((s) => s.get);
  const camera = useThree((s) => s.camera);
  const own = useRef<CameraControls>(null);
  // Les commandes sont recréées avec la caméra : on suit la caméra en place.
  useImperativeHandle(ref, () => own.current!);
  // Cadre le logement à l'ouverture seulement : ensuite, l'utilisateur garde son point de vue.
  useEffect(() => {
    if (own.current) frame(own.current, shell, "perspective", aspectOf(get().size), false);
  }, [get, camera, shell]);
  useEffect(() => {
    // Retient le dernier point de vue : la visite commence par une descente depuis cet endroit.
    return () => {
      const camera = get().camera as Camera;
      pose.current = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    };
  }, [get, pose]);
  return (
    <>
      <PerspectiveCamera makeDefault fov={FOV} near={0.3} far={300} position={[6, 14, 16]} />
      <CameraControls
        ref={own}
        makeDefault
        enabled={enabled}
        minDistance={3}
        maxDistance={45}
        maxPolarAngle={Math.PI / 2 - 0.12}
        smoothTime={0.3}
      />
    </>
  );
}
const aspectOf = ({ width, height }: { width: number; height: number }) => width / Math.max(height, 1);

/** Cadre tout le logement. */
function frame(controls: CameraControls, shell: Shell, view: View, aspect: number, smooth: boolean) {
  const direction = VIEWS[view];
  const target = new Vector3(shell.width / 2, 0.4, shell.depth / 2 - 0.5);
  const half: [number, number, number] = [shell.width / 2 + 0.6, CUT / 2, shell.depth / 2 + 1];
  const eye = target.clone().addScaledVector(direction, fitDistance(half, direction.toArray(), FOV, aspect) * 1.02);
  void controls.setLookAt(...eye.toArray(), ...target.toArray(), smooth);
}

/** Déplace un meuble du bout du doigt, sur le sol de la maquette. */
function useFurnitureDrag(studio: OpenStudio, enabled: boolean) {
  const [dragging, setDragging] = useState(false);
  const latest = useRef(studio);
  useEffect(() => {
    latest.current = studio;
  });
  const start = useCallback(
    (event: ThreeEvent<PointerEvent>, item: Item) => {
      if (event.button !== 0 || !enabled) return;
      event.stopPropagation();
      const { settled: plan, shell, select } = latest.current;
      select({ type: "item", id: item.id });
      setDragging(true);
      const element = event.nativeEvent.target as HTMLElement;
      const { camera } = event;
      const floor = new Plane(new Vector3(0, 1, 0), 0);
      const raycaster = new Raycaster();
      const pointAt = ({ clientX, clientY }: { clientX: number; clientY: number }): Point | null => {
        const box = element.getBoundingClientRect();
        raycaster.setFromCamera(new Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera);
        const hit = raycaster.ray.intersectPlane(floor, new Vector3());
        return hit && { x: hit.x, y: hit.z };
      };
      const from = pointAt(event.nativeEvent);
      const begin = { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY };
      let moved: Interior | null = null;
      const move = (e: PointerEvent) => {
        if (!moved && Math.hypot(e.clientX - begin.x, e.clientY - begin.y) < 5) return;
        const at = pointAt(e);
        if (!at || !from) return;
        moved = moveItem(plan, shell, item.id, { x: item.x + at.x - from.x, y: item.y + at.y - from.y });
        latest.current.preview(moved);
      };
      const end = (e: PointerEvent) => {
        setDragging(false);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", end);
        window.removeEventListener("pointercancel", end);
        if (moved && e.type === "pointerup") latest.current.edit(moved);
        else latest.current.preview(null);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", end);
      window.addEventListener("pointercancel", end);
    },
    [enabled],
  );
  return { start, dragging };
}

/** Vrai quand la scène mérite d'être montrée ; au bout de quelques secondes, elle l'est dans tous les cas. */
function useReady(complete: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setShown(true), complete ? 0 : 4000);
    return () => window.clearTimeout(timer);
  }, [complete]);
  return shown;
}

/** La maquette 3D d'un logement et sa visite à pied. */
export default function InteriorView({ studio, mode }: { studio: OpenStudio; mode: "model" | "walk" }) {
  const { shell, plan, rooms, selection, select } = studio;
  const walking = mode === "walk";
  const [ambience, setAmbience] = useState<Ambience>("day");
  /** Vrai une fois descendu dans le logement : murs entiers, plafond et paysage. */
  const [landed, setLanded] = useState(false);
  const inside = walking && landed;
  const [roomId, setRoomId] = useState<string | null>(null);
  const [helped, setHelped] = useState(false);
  const controls = useRef<CameraControls>(null);
  const walker = useRef<WalkHandle>(null);
  const pose = useRef<CameraPose | null>(null);
  const marker = useRef<SVGGElement>(null);
  const entered = useRef<Point | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const labelElements = useRef(new Map<string, HTMLElement>());
  const lit = useLitPlan(shell, plan, rooms, !inside);
  const light = useLight(shell, studio.settled, rooms, lit, ambience, !inside);
  const current = rooms.find((r) => r.id === roomId);
  const ready = useReady(useFurnitureLoaded() && light !== null);
  const drag = useFurnitureDrag(studio, !walking && !studio.readOnly);

  // Le sol garde sa couleur : c'est l'étiquette qui montre la pièce choisie.
  const selectedRoomId = selection?.type === "room" ? selection.id : null;
  const labels = useMemo(
    () =>
      walking
        ? []
        : rooms.map((room): Label => ({
            id: room.id,
            position: [room.center.x, 0.1, room.center.y],
            content: (
              <span
                className={clsx(
                  "block rounded-md px-2 py-0.5 text-center text-xs leading-tight font-semibold whitespace-nowrap shadow-sm select-none",
                  room.id === selectedRoomId ? "bg-navy text-white" : "bg-surface/85",
                )}
              >
                {room.name}
                <span className="block text-[10px] font-normal opacity-80">{formatArea(Math.round(room.area * 10) / 10)}</span>
              </span>
            ),
          })),
    [rooms, walking, selectedRoomId],
  );

  const onFloor = (event: ThreeEvent<MouseEvent>, room: Room) => {
    if (!isClick(event)) return;
    event.stopPropagation();
    if (!walking) return select({ type: "room", id: room.id });
    walker.current?.goTo(planPoint(event));
  };
  const visit = (room: Room) => {
    const view = viewpointOf(plan, shell, room);
    walker.current?.goTo(view.at, view);
  };
  const onMove = ({ at, heading }: Omit<Viewpoint, "pitch">) => {
    // Une fois les premiers pas faits, l'aide n'est plus utile.
    entered.current ??= at;
    if (!helped && Math.hypot(at.x - entered.current.x, at.y - entered.current.y) > 0.5) setHelped(true);
    marker.current?.setAttribute("transform", `translate(${at.x} ${at.y}) rotate(${(heading * 180) / Math.PI})`);
    const room = roomAt(rooms, at);
    if (!room || room.id === roomId) return;
    setRoomId(room.id);
    // La pièce où l'on se trouve est celle dont on change le sol et la couleur.
    if (!selection || selection.type === "room") select({ type: "room", id: room.id });
  };
  const { goal } = studio;
  const visitGoal = useEffectEvent((id: string) => {
    const room = rooms.find((r) => r.id === id);
    if (room) visit(room);
  });
  useEffect(() => {
    if (goal) visitGoal(goal.roomId);
  }, [goal]);
  // Au-dessus de la barre d'enregistrement, quelle que soit sa hauteur (`reserveSpace`).
  const raised = "bottom-[calc(0.75rem+var(--save-bar,0px))]";

  return (
    <div ref={container} className="relative h-full" style={{ cursor: "grab" }}>
      <Canvas
        shadows="percentage"
        frameloop="demand"
        dpr={pixelRatio(2)}
        gl={{ toneMapping: CustomToneMapping }}
        onPointerMissed={(event) => !walking && event.type === "click" && select(null)}
        role="img"
        aria-label={walking ? `Visite du logement ${shell.label}` : `Maquette 3D du logement ${shell.label}`}
        className={clsx("touch-none transition-opacity duration-500 motion-reduce:transition-none", !ready && "opacity-0")}
      >
        <Setting shell={shell} rooms={rooms} items={plan.items} ambience={ambience} light={light} room={current} outside={inside} />
        <Apartment
          shell={shell}
          plan={plan}
          rooms={rooms}
          selection={selection}
          lit={lit}
          light={light}
          cut={!inside}
          onFloor={onFloor}
          onSelect={select}
          onPress={drag.start}
        />
        {walking ? (
          <Visit ref={walker} studio={studio} pose={pose} onMove={onMove} onArrive={() => setLanded(true)} onLeave={() => setLanded(false)} />
        ) : (
          <ModelRig ref={controls} shell={shell} pose={pose} enabled={!drag.dragging} />
        )}
        <LabelProjector labels={labels} elements={labelElements} />
      </Canvas>
      <LabelLayer labels={labels} elements={labelElements} />
      {!ready && (
        <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-muted">
          Préparation du logement…
        </p>
      )}

      <div role="group" aria-label="Ambiance" className={clsx(floating, "absolute right-3 z-10 flex p-1", raised)}>
        {AMBIENCE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            title="Ambiance illustrative : ce n'est pas une étude d'ensoleillement."
            aria-pressed={ambience === id}
            onClick={() => setAmbience(id)}
            className={clsx("rounded-lg px-2.5 py-1.5 text-xs font-semibold", ambience === id ? "bg-navy text-white" : "text-ink-soft hover:bg-tint")}
          >
            {AMBIENCES[id].label}
          </button>
        ))}
      </div>

      {walking ? (
        <>
          <nav aria-label="Pièces à visiter" className="absolute inset-x-3 top-3 z-10 flex justify-center">
            <ul className={clsx(floating, "flex max-w-full gap-0.5 overflow-x-auto p-1")}>
              {rooms.map((room) => (
                <li key={room.id}>
                  <button
                    type="button"
                    aria-current={room.id === roomId ? "location" : undefined}
                    onClick={() => visit(room)}
                    className={clsx(
                      "rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap",
                      room.id === roomId ? "bg-navy text-white" : "text-ink-soft hover:bg-tint",
                    )}
                  >
                    {room.name}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <p role="status" className="sr-only">
            {current ? `Vous êtes dans : ${current.name}` : ""}
          </p>
          <MiniMap studio={studio} ref={marker} className={raised} onGo={(to) => walker.current?.goTo(to)} />
          {!helped && (
            <div className={clsx(floating, "absolute left-1/2 z-10 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 py-2 pr-2 pl-4 text-sm", studio.dirty ? "top-29" : "top-16")}>
              <p>
                <strong className="font-semibold">Faites glisser</strong> pour regarder, <strong className="font-semibold">cliquez au sol</strong> pour avancer. Au clavier : flèches ou ZQSD.
              </p>
              <button type="button" aria-label="Masquer l'aide" onClick={() => setHelped(true)} className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-canvas">
                <X className="size-4" aria-hidden />
              </button>
            </div>
          )}
        </>
      ) : (
        <div role="group" aria-label="Commandes de la vue" className={clsx(floating, "absolute left-3 z-10 flex p-1", raised)}>
          <ViewButton label="Zoomer" icon={Plus} onClick={() => zoom(0.22)} />
          <ViewButton label="Dézoomer" icon={Minus} onClick={() => zoom(-0.28)} />
          <ViewButton label="Recentrer" icon={Rotate3d} onClick={() => show("perspective")} />
          <ViewButton label="Vue de dessus" icon={PanelTop} onClick={() => show("top")} />
        </div>
      )}
    </div>
  );

  function zoom(part: number) {
    if (controls.current) void controls.current.dolly(controls.current.distance * part, true);
  }
  function show(view: View) {
    const box = container.current?.getBoundingClientRect();
    if (controls.current && box) frame(controls.current, shell, view, aspectOf(box), !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
}

function ViewButton({ label, icon: Icon, onClick }: { label: string; icon: LucideIcon; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-tint hover:text-navy"
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}

/** Le visiteur, posé dans la pièce choisie ou, à défaut, dans le séjour. */
function Visit({ ref, studio, pose, onMove, onArrive, onLeave }: {
  ref: Ref<WalkHandle>;
  studio: OpenStudio;
  pose: RefObject<CameraPose | null>;
  onMove: (view: Omit<Viewpoint, "pitch">) => void;
  onArrive: () => void;
  onLeave: () => void;
}) {
  const { plan, shell, rooms, selection } = studio;
  // Le point de départ n'est choisi qu'une fois, à l'entrée.
  const [entry] = useState(() => {
    const wanted = rooms.find((r) => r.id === roomOf(selection, plan, rooms)) ?? rooms.find((r) => r.kind === "living") ?? rooms[0];
    return { start: viewpointOf(plan, shell, wanted), from: pose.current };
  });
  const leave = useRef(onLeave);
  useEffect(() => {
    const onUnmount = leave.current;
    return () => onUnmount();
  }, []);
  return <WalkRig ref={ref} plan={plan} shell={shell} start={entry.start} from={entry.from} onMove={onMove} onArrive={onArrive} />;
}

function roomOf(selection: Selection | null, plan: Interior, rooms: Room[]): string | undefined {
  if (selection?.type === "room") return selection.id;
  const item = selection?.type === "item" ? plan.items.find((i) => i.id === selection.id) : undefined;
  return item && roomAt(rooms, item)?.id;
}

/** Le plan réduit : où l'on est, ce que l'on regarde. Les boutons des pièces font la même chose au clavier. */
function MiniMap({ studio, ref, className, onGo }: { studio: OpenStudio; ref: Ref<SVGGElement>; className: string; onGo: (to: Point) => void }) {
  const { shell, plan, rooms, selection } = studio;
  const pad = OUTER + 0.1;
  const size = { width: shell.width + 2 * pad, height: shell.depth + 2 * pad };
  return (
    <div className={clsx(floating, "absolute left-3 z-10 p-1.5", className)}>
      <svg
        viewBox={`${-pad} ${-pad} ${size.width} ${size.height}`}
        className="block w-32 cursor-pointer sm:w-44"
        aria-hidden
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          onGo({ x: ((event.clientX - box.left) / box.width) * size.width - pad, y: ((event.clientY - box.top) / box.height) * size.height - pad });
        }}
      >
        {rooms.map((room) => (
          <RoomFloor key={room.id} room={room} selected={selection?.type === "room" && selection.id === room.id} />
        ))}
        <Envelope shell={shell} />
        <Walls plan={plan} />
        <Fixtures fixtures={plan.fixtures} />
        <g ref={ref}>
          <path d="M0 0 L-1.15 -1.7 A2.05 2.05 0 0 1 1.15 -1.7 Z" fill="#1d5bbf" fillOpacity={0.28} />
          <circle r={0.24} fill="#1d5bbf" stroke="#ffffff" strokeWidth={0.09} />
        </g>
      </svg>
    </div>
  );
}
