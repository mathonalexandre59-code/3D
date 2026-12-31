import { useEffect, useMemo, useRef, useState } from "react";
import { AmbientLight, Box3, ClampToEdgeWrapping, Data3DTexture, DataTexture, HalfFloatType, LinearFilter, RGBAFormat, type Light, Vector3, type Texture } from "three";
import { placeDoors, type Interior, type Room, type Shell } from "@/domain/interior";
import type { Ambience } from "../ambiences";
import { CEILING, CUT, wallPanels, type Panel } from "../structure";
import type { LightScene } from "./bake";
import type { PackedLight } from "./pack";
import { lightLayout, lightScene, type LightLayout } from "./scene-of";

/** La lumière calculée d'un logement, prête à être posée sur ses surfaces. */
export interface RoomLight {
  /** L'image correspond aux surfaces dont le plan a cette clé. */
  layoutKey: string;
  map: Texture;
  grid: Light;
  ambience: Ambience;
  cut: boolean;
  /** Correction des couleurs, à appliquer aussi au soleil et au ciel. */
  balance: PackedLight["balance"];
  /** Éclairement moyen à un endroit, pour régler l'exposition. */
  brightnessAt: (x: number, z: number) => number;
  /** Éclairement moyen de tout le logement, pour la maquette. */
  brightness: number;
}

/** La grille de three.js : une « lumière » que les matières lisent selon leur position. */
function gridOf({ probes, size }: PackedLight, { grid: { min, max } }: LightScene): Light {
  const [nx, ny, nz] = size;
  const texture = new Data3DTexture(probes, nx, ny, (nz + 2) * 7);
  Object.assign(texture, { format: RGBAFormat, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, wrapR: ClampToEdgeWrapping });
  texture.needsUpdate = true;
  return Object.assign(new AmbientLight("#ffffff", 1), {
    isLightProbeGrid: true,
    priority: 0,
    texture,
    boundingBox: new Box3(new Vector3(...min), new Vector3(...max)),
    resolution: new Vector3(...size),
  });
}

function mapOf({ map }: PackedLight, { atlas: { width, height } }: LightScene): Texture {
  const texture = new DataTexture(map, width, height, RGBAFormat, HalfFloatType);
  Object.assign(texture, { minFilter: LinearFilter, magFilter: LinearFilter, channel: 1 });
  texture.needsUpdate = true;
  return texture;
}

/** Lit la grille à hauteur d'œil : la moyenne de ce qui arrive de toutes les directions. */
function brightnessOf({ probes, size }: PackedLight, { grid: { min, max }, indoor }: LightScene): Pick<RoomLight, "brightnessAt" | "brightness"> {
  const [nx, ny, nz] = size;
  const read = (h: number) => {
    const power = (h >> 10) & 31;
    return power === 0 ? 0 : 2 ** (power - 15) * (1 + (h & 1023) / 1024);
  };
  const levels = new Float32Array(nx * nz);
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      let sum = 0;
      for (let j = 0; j < ny; j++) {
        const at = (i + j * nx + (k + 1) * nx * ny) * 4;
        sum += 0.2126 * read(probes[at]) + 0.7152 * read(probes[at + 1]) + 0.0722 * read(probes[at + 2]);
      }
      levels[i + k * nx] = (sum / ny) * 0.886227;
    }
  const brightnessAt = (x: number, z: number) => {
    const at = (v: number, k: 0 | 2, n: number) => Math.max(0, Math.min(n - 1, Math.floor(((v - min[k]) / (max[k] - min[k])) * n)));
    const [i, k] = [at(x, 0, nx), at(z, 2, nz)];
    let [sum, count] = [0, 0];
    for (let dk = -2; dk <= 2; dk++)
      for (let di = -2; di <= 2; di++) {
        const level = levels[Math.max(0, Math.min(nx - 1, i + di)) + Math.max(0, Math.min(nz - 1, k + dk)) * nx];
        if (level > 0) [sum, count] = [sum + Math.log(level), count + 1];
      }
    return count > 0 ? Math.exp(sum / count) : 1;
  };
  let [total, places] = [0, 0];
  for (let x = indoor.min[0] + 0.5; x < indoor.max[0]; x += 0.5)
    for (let z = indoor.min[2] + 0.5; z < indoor.max[2]; z += 0.5) [total, places] = [total + Math.log(brightnessAt(x, z)), places + 1];
  return { brightnessAt, brightness: Math.exp(total / Math.max(1, places)) };
}

export interface LitPlan {
  layout: LightLayout;
  panels: ReadonlyMap<string, Panel[]>;
}

/** Les surfaces à éclairer d'un logement, et leur place dans l'image de lumière. */
export function useLitPlan(shell: Shell, plan: Interior, rooms: Room[], cut: boolean): LitPlan {
  const { walls, doors } = plan;
  return useMemo(() => {
    const placed = placeDoors({ walls, doors });
    const panels = new Map(rooms.map((room) => [room.id, wallPanels(room, shell, walls, placed, cut ? CUT : CEILING)]));
    return { panels, layout: lightLayout(rooms, panels, cut) };
  }, [shell, walls, doors, rooms, cut]);
}

/** Calcule la lumière du logement à part, et la remplace dès qu'une version plus fine est prête. */
export function useLight(shell: Shell, plan: Interior, rooms: Room[], { layout }: LitPlan, ambience: Ambience, cut: boolean): RoomLight | null {
  const [light, setLight] = useState<RoomLight | null>(null);
  const worker = useRef<Worker | null>(null);
  const request = useRef(0);
  const asked = useRef(false);

  useEffect(() => {
    let own: Worker | null = null;
    try {
      own = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    } catch {
      // Sans calcul à part, la scène garde un éclairage simple.
    }
    worker.current = own;
    return () => {
      own?.terminate();
      worker.current = null;
      asked.current = false;
    };
  }, []);

  useEffect(() => {
    const own = worker.current;
    if (!own) return;
    // Pendant un glissement, on attend que le geste se calme.
    const timer = window.setTimeout(
      () => {
        asked.current = true;
        const id = ++request.current;
        const scene = lightScene(shell, plan, rooms, layout, ambience, cut, cut ? CUT : CEILING);
        own.onmessage = ({ data }: MessageEvent<{ id: number; light: PackedLight }>) => {
          if (data.id !== request.current) return;
          setLight({ layoutKey: layout.key, map: mapOf(data.light, scene), grid: gridOf(data.light, scene), ambience, cut, balance: data.light.balance, ...brightnessOf(data.light, scene) });
        };
        own.postMessage({ id, scene });
      },
      asked.current ? 180 : 0,
    );
    return () => window.clearTimeout(timer);
  }, [shell, plan, rooms, layout, ambience, cut]);

  useEffect(
    () => () => {
      light?.map.dispose();
      (light?.grid as unknown as { texture: Texture } | undefined)?.texture.dispose();
    },
    [light],
  );
  return light;
}
