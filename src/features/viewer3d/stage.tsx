"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { Box3, NeutralToneMapping, Object3D, Vector3 } from "three";
import type { BuildingLayout } from "@/domain/building";
import { onImageLoaded } from "../interior/scene/images";
import { Matters } from "./matter/matters";
import { SkyLight } from "./matter/sky-light";
import { isSoftwareRendered } from "./use-webgl";

/** Vers le soleil (vecteur de longueur 1), ou la nuit. */
export type SunDirection = [number, number, number] | "night";

const MattersContext = createContext<Matters | null>(null);
/** Les matières de la scène en cours. */
export function useMatters(): Matters {
  const matters = useContext(MattersContext);
  if (!matters) throw new Error("Une matière du bâtiment se dessine dans un <Stage>.");
  return matters;
}

/** Comme un appareil photo : les hautes lumières s'adoucissent au lieu d'être coupées, les teintes restent justes. */
export const PHOTO = { toneMapping: NeutralToneMapping } as const;

const SKY = 0.56;
const SUN = 3.5;

/** Sans heure choisie : un soleil d'après-midi, toujours du même côté de la rue. */
const STUDIO = ([-0.82, 0.95, 0.86] as const).map((v, _, all) => v / Math.hypot(...all)) as [number, number, number];

/**
 * La lumière d'une scène du bâtiment : le soleil et ses ombres, et la lumière du ciel, plus faible dans
 * les creux. Rien n'y bouge d'une image à l'autre : ombres et ciel ne sont recalculés que si `watch` change.
 */
export function Stage({ layout, sun = null, streetAngle, around = 14, watch, live = false, children }: {
  layout: BuildingLayout;
  sun?: SunDirection | null;
  /** L'orientation de la rue, en degrés : sans heure choisie, le soleil éclaire toujours la façade que l'on regarde. */
  streetAngle: number | null;
  /** Ce qui entoure le terrain, en mètres. */
  around?: number;
  /** Tout ce qui change les volumes affichés. */
  watch: readonly unknown[];
  /** Des volumes se déplacent pendant que l'on regarde : les ombres les suivent à chaque image. */
  live?: boolean;
  children: ReactNode;
}) {
  const get = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const matters = useMemo(() => new Matters(), []);
  useEffect(() => () => matters.dispose(), [matters]);

  const { width, depth, height } = layout.size;
  const reach = Math.hypot(width, depth, height) / 2 + around;
  const isNight = sun === "night";
  const turn = ((streetAngle ?? 0) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const light: [number, number, number] = sun === null || isNight ? [STUDIO[0] * cos - STUDIO[2] * sin, STUDIO[1], STUDIO[0] * sin + STUDIO[2] * cos] : sun;
  const far = reach * 1.6;
  useLayoutEffect(() => {
    matters.setSky(isNight ? SKY * 0.62 : SKY);
    invalidate();
  }, [matters, isNight, invalidate]);

  useLayoutEffect(() => {
    const { gl } = get();
    gl.shadowMap.autoUpdate = live;
    return () => {
      gl.shadowMap.autoUpdate = true;
    };
  }, [get, live]);
  /** Images pendant lesquelles les ombres sont encore à refaire : les objets arrivent parfois en deux temps. */
  const stale = useRef(0);
  const dark = useRef(true);
  useLayoutEffect(() => {
    dark.current = true;
    stale.current = 2;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `watch` est la liste de ce qui change les volumes.
  }, [layout, invalidate, ...watch]);
  // Le soleil qui tourne déplace les ombres, pas le ciel.
  useLayoutEffect(() => {
    stale.current = 2;
    invalidate();
  }, [sun, streetAngle, invalidate]);
  // Une feuille d'arbre ne porte sa vraie ombre qu'une fois son image arrivée.
  useEffect(() => {
    // Sans carte graphique, les arbres sont pleins : leur ombre n'attend rien.
    if (isSoftwareRendered()) return;
    return onImageLoaded(() => {
      stale.current = 1;
      invalidate();
    });
  }, [invalidate]);

  const skyLight = useRef<SkyLight | null>(null);
  useEffect(
    () => () => {
      skyLight.current?.dispose();
      skyLight.current = null;
      matters.forgetSky();
      dark.current = true;
    },
    [matters],
  );
  useFrame(({ gl, scene }) => {
    // Sans carte graphique, ce calcul arrêterait la page : le ciel éclaire alors partout pareil.
    if (dark.current && !isSoftwareRendered()) {
      dark.current = false;
      scene.updateMatrixWorld();
      skyLight.current ??= new SkyLight();
      const zone = new Box3(new Vector3(-width / 2 - 5, 0, -depth / 2 - 5), new Vector3(width / 2 + 5, height + 2.5, depth / 2 + 5));
      const model = new Box3(new Vector3(-width / 2 - around, -1, -depth / 2 - around), new Vector3(width / 2 + around, height + 6, depth / 2 + around));
      skyLight.current.measure(gl, scene, zone, model, matters.sky);
    }
    if (stale.current > 0) {
      stale.current -= 1;
      gl.shadowMap.needsUpdate = true;
      if (stale.current > 0) invalidate();
    }
  }, -1);

  const target = useMemo(() => new Object3D(), []);
  return (
    <MattersContext value={matters}>
      {/* Pour les meubles d'un étage ouvert, qui n'ont pas les matières du bâtiment. */}
      <hemisphereLight args={["#edf6ff", "#a39a8c", SKY * Math.PI * (isNight ? 0.62 : 1)]} />
      <primitive object={target} />
      <directionalLight
        target={target}
        position={[light[0] * far, light[1] * far, light[2] * far]}
        color="#fff4e6"
        intensity={isNight ? 0 : SUN}
        castShadow={!isNight}
        shadow-mapSize={isSoftwareRendered() ? [1024, 1024] : [4096, 4096]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-far={reach * 4}
        shadow-bias={-0.0003}
        shadow-normalBias={isSoftwareRendered() ? 0.14 : 0.03}
        shadow-radius={1.6}
      />
      {children}
    </MattersContext>
  );
}
