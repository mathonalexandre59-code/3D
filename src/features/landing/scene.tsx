"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { BuildingLayout } from "@/domain/building";

/** Ce que partagent les scènes 3D de la page de présentation. */

type Vector = [number, number, number];
export const unit = ([x, y, z]: Vector): Vector => {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
};

/** La lumière d'atelier de l'application : douce, toujours du même côté. */
const STUDIO = unit([-0.55, 1.15, 0.9]);

export function StudioLight({ layout, watch }: { layout: BuildingLayout; /** Ce qui déplace les ombres. */ watch: unknown }) {
  const { width, depth, height } = layout.size;
  const reach = Math.hypot(width, depth, height) / 2 + 14;
  const far = reach * 1.6;
  const get = useThree((s) => s.get);
  // La lumière et le bâtiment ne bougent pas : l'ombre n'est recalculée que si le programme change.
  useLayoutEffect(() => {
    const { gl } = get();
    gl.shadowMap.autoUpdate = false;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [get]);
  const stale = useRef(0);
  useLayoutEffect(() => {
    stale.current = 3;
  }, [watch, layout]);
  useFrame(({ gl }) => {
    if (stale.current > 0) {
      stale.current -= 1;
      gl.shadowMap.needsUpdate = true;
    }
  }, -1);
  return (
    <>
      <hemisphereLight args={["#fbfdff", "#ccd6d6", 1.75]} />
      <directionalLight
        position={[STUDIO[0] * far, STUDIO[1] * far, STUDIO[2] * far]}
        color="#fff7ea"
        intensity={2.15}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-far={reach * 4}
        shadow-bias={-0.0004}
        shadow-normalBias={0.06}
      />
    </>
  );
}

/** Prévient une fois la première image dessinée : la scène remplace alors ce qui l'attendait. */
export function Ready({ onReady }: { onReady: () => void }) {
  const invalidate = useThree((s) => s.invalidate);
  const frames = useRef(0);
  useFrame(() => {
    if (frames.current > 2) return;
    frames.current += 1;
    if (frames.current === 2) onReady();
    else invalidate();
  });
  return null;
}

/** Vrai tant que l'élément est à l'écran, avec une marge. Une scène invisible ne calcule rien. */
export function useInView(ref: RefObject<Element | null>, margin = "0px"): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin: margin });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, margin]);
  return inView;
}

/** Vrai dès que l'élément s'est approché de l'écran une fois : c'est le moment de charger la 3D. */
export function useApproached(ref: RefObject<Element | null>, margin = "600px"): boolean {
  const inView = useInView(ref, margin);
  const [approached, setApproached] = useState(false);
  if (inView && !approached) setApproached(true);
  return approached;
}
