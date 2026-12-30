"use client";

import { PerspectiveCamera } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useImperativeHandle, useMemo, useRef, type Ref } from "react";
import { Euler, Quaternion, Vector3 } from "three";
import {
  clamp,
  findPath,
  groundOf,
  headingTo,
  moveBody,
  obstructions,
  type Interior,
  type Point,
  type Shell,
  type Viewpoint,
} from "@/domain/interior";

export const EYE = 1.6;
/** Vitesses en mètres et en radians par seconde. */
const SPEED = 1.7;
const TURN = 1.7;
const FLIGHT = 1.5;

export interface CameraPose {
  position: Vector3;
  quaternion: Quaternion;
  fov: number;
}
type Gaze = Pick<Viewpoint, "heading" | "pitch">;
export interface WalkHandle {
  /** Marche jusqu'à ce point, puis regarde dans la direction donnée. */
  goTo: (to: Point, gaze?: Gaze) => void;
}

/** Touches repérées par leur place : ZQSD sur un clavier français, WASD ailleurs. */
const KEYS: Record<string, "forward" | "back" | "left" | "right" | "stepLeft" | "stepRight"> = {
  ArrowUp: "forward",
  KeyW: "forward",
  ArrowDown: "back",
  KeyS: "back",
  ArrowLeft: "left",
  ArrowRight: "right",
  KeyA: "stepLeft",
  KeyD: "stepRight",
};

const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** La visite à hauteur d'œil : regarder, marcher, sans traverser les cloisons. */
export function WalkRig({ ref, plan, shell, start, from, onMove, onArrive }: {
  ref?: Ref<WalkHandle>;
  plan: Interior;
  shell: Shell;
  start: Viewpoint;
  /** Le point de vue précédent, d'où l'on descend dans le logement. `null` : on y est directement. */
  from: CameraPose | null;
  onMove: (view: Omit<Viewpoint, "pitch">) => void;
  /** Le vol d'entrée est assez bas pour montrer les murs et le plafond. */
  onArrive: () => void;
}) {
  const invalidate = useThree((s) => s.invalidate);
  const element = useThree((s) => s.gl.domElement);
  const walls = useMemo(() => obstructions(plan), [plan]);
  const calm = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const body = useRef({
    at: start.at,
    heading: start.heading,
    pitch: start.pitch,
    path: [] as Point[],
    gaze: null as Gaze | null,
    keys: new Set<string>(),
    /** Avancement du vol d'entrée, de 0 à 1. */
    flight: from && !calm ? 0 : 1,
    arrived: false,
  });

  useImperativeHandle(
    ref,
    () => ({
      goTo: (to, gaze) => {
        const b = body.current;
        const path = findPath(groundOf(plan, shell), b.at, to);
        if (!path) return;
        if (calm) {
          b.at = path.at(-1)!;
          if (gaze) Object.assign(b, { heading: gaze.heading, pitch: gaze.pitch });
        } else {
          b.path = path.slice(1);
          b.gaze = gaze ?? null;
        }
        invalidate();
      },
    }),
    [plan, shell, calm, invalidate],
  );

  useEffect(() => {
    const b = body.current;
    let last: { x: number; y: number } | null = null;
    const down = (event: PointerEvent) => {
      last = { x: event.clientX, y: event.clientY };
    };
    const move = (event: PointerEvent) => {
      if (!last) return;
      const [dx, dy] = [event.clientX - last.x, event.clientY - last.y];
      last = { x: event.clientX, y: event.clientY };
      if (dx === 0 && dy === 0) return;
      // On « attrape » la vue : tirer vers la droite fait regarder à gauche.
      b.heading -= dx * 0.0042;
      b.pitch = clamp(b.pitch + dy * 0.0036, -1.1, 1.1);
      b.gaze = null;
      invalidate();
    };
    const up = () => {
      last = null;
    };
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
    const keyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target) || document.querySelector("dialog[open]")) return;
      const action = KEYS[event.code] ?? KEYS[event.key];
      if (!action) return;
      event.preventDefault();
      b.keys.add(action);
      b.path = [];
      b.gaze = null;
      invalidate();
    };
    const keyUp = (event: KeyboardEvent) => void b.keys.delete(KEYS[event.code] ?? KEYS[event.key]);
    const release = () => {
      b.keys.clear();
      last = null;
    };
    element.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", release);
    return () => {
      element.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", release);
    };
  }, [element, invalidate]);

  // Une cloison déplacée ne doit pas se retrouver autour du visiteur.
  useEffect(() => {
    body.current.at = moveBody(walls, shell, body.current.at, 0, 0);
    invalidate();
  }, [walls, shell, invalidate]);

  useFrame(({ camera }, delta) => {
    const b = body.current;
    // Après un temps d'arrêt, la première image compterait toute la pause.
    const time = Math.min(delta, 0.12);
    let moving = false;

    const { keys } = b;
    const turn = Number(keys.has("right")) - Number(keys.has("left"));
    const ahead = Number(keys.has("forward")) - Number(keys.has("back"));
    const aside = Number(keys.has("stepRight")) - Number(keys.has("stepLeft"));
    if (turn || ahead || aside) {
      moving = true;
      b.heading += turn * TURN * time;
      const step = (SPEED * time) / Math.max(1, Math.hypot(ahead, aside));
      const [sin, cos] = [Math.sin(b.heading), Math.cos(b.heading)];
      b.at = moveBody(walls, shell, b.at, (ahead * sin + aside * cos) * step, (-ahead * cos + aside * sin) * step);
    } else if (b.path.length > 0) {
      moving = true;
      let left = SPEED * 1.25 * time;
      while (left > 0 && b.path.length > 0) {
        const next = b.path[0];
        const gap = Math.hypot(next.x - b.at.x, next.y - b.at.y);
        if (gap <= left) {
          b.at = next;
          b.path.shift();
          left -= gap;
        } else {
          b.at = { x: b.at.x + ((next.x - b.at.x) * left) / gap, y: b.at.y + ((next.y - b.at.y) * left) / gap };
          left = 0;
        }
      }
      if (b.path.length > 0) b.heading += turnBetween(b.heading, headingTo(b.at, b.path[0])) * Math.min(1, time * 4);
      b.pitch += (-0.08 - b.pitch) * Math.min(1, time * 3);
    } else if (b.gaze) {
      const [turnLeft, tiltLeft] = [turnBetween(b.heading, b.gaze.heading), b.gaze.pitch - b.pitch];
      if (Math.abs(turnLeft) < 0.01 && Math.abs(tiltLeft) < 0.01) b.gaze = null;
      else {
        moving = true;
        b.heading += turnLeft * Math.min(1, time * 3.5);
        b.pitch += tiltLeft * Math.min(1, time * 3.5);
      }
    }

    camera.position.set(b.at.x, EYE, b.at.y);
    camera.quaternion.setFromEuler(new Euler(b.pitch, -b.heading, 0, "YXZ"));
    if (b.flight < 1 && from) {
      moving = true;
      b.flight = Math.min(1, b.flight + Math.min(delta, 0.05) / FLIGHT);
      const t = b.flight * b.flight * (3 - 2 * b.flight);
      const landing = camera.position.clone();
      camera.position.lerpVectors(from.position, landing, t);
      // On plonge d'abord vers la pièce, puis on se redresse.
      camera.quaternion.slerpQuaternions(from.quaternion, camera.quaternion.clone(), t * t);
    }
    if (!b.arrived && (b.flight === 1 || camera.position.y < 2.5)) {
      b.arrived = true;
      onArrive();
    }
    onMove({ at: b.at, heading: b.heading });
    if (moving) invalidate();
  });

  return <PerspectiveCamera makeDefault fov={66} near={0.05} far={400} />;
}
