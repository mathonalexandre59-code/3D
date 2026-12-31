"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BackSide, Color, CubeCamera, HalfFloatType, Object3D, PMREMGenerator, WebGLCubeRenderTarget, type Texture, type WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Item, Room, Shell } from "@/domain/interior";
import { isSoftwareRendered } from "../../viewer3d/use-webgl";
import { AMBIENCES, LAMP_COLOR, type Ambience } from "./ambiences";
import { setGlow } from "./finishes";
import { image } from "./images";
import { lampsOf } from "./light/scene-of";
import type { RoomLight } from "./light/use-light";
import { mirrored } from "./lit";
import { CEILING } from "./structure";

interface SettingProps {
  shell: Shell;
  rooms: Room[];
  items: readonly Item[];
  ambience: Ambience;
  light: RoomLight | null;
  /** La pièce où l'on se trouve : ses reflets sont ceux que l'on voit. */
  room: Room | undefined;
  /** Vrai pendant la visite : le ciel et le paysage sont visibles par les fenêtres. */
  outside: boolean;
}

/** Luminosité voulue d'un mur clair : l'exposition s'y ramène dans chaque pièce, comme sur une photo. */
const KEY = { inside: 2.25, model: 3.4 };

/** L'exposition suit la pièce, sans à-coup. */
function Exposure({ light, inside }: { light: RoomLight | null; inside: boolean }) {
  const first = useRef(true);
  useFrame(({ gl, camera, invalidate }, delta) => {
    if (!light) return;
    const { x, z } = camera.position;
    const target = inside ? KEY.inside / light.brightnessAt(x, z) ** 0.92 : KEY.model / light.brightness;
    const now = gl.toneMappingExposure;
    const next = first.current ? target : now + (target - now) * Math.min(1, delta * 2.5);
    first.current = false;
    if (Math.abs(next / now - 1) < 0.004) return;
    gl.toneMappingExposure = next;
    invalidate();
  });
  useEffect(() => {
    first.current = true;
  }, [inside]);
  return null;
}

/** L'outil qui prépare les reflets, et l'image du studio : longs à faire, donc gardés tant que la scène existe. */
const workshops = new WeakMap<WebGLRenderer, { generator: PMREMGenerator; studio: Texture | null }>();
function workshopOf(gl: WebGLRenderer) {
  const known = workshops.get(gl);
  if (known) return known;
  const workshop = { generator: new PMREMGenerator(gl), studio: null };
  workshops.set(gl, workshop);
  return workshop;
}
function studioOf(gl: WebGLRenderer): Texture {
  const workshop = workshopOf(gl);
  if (!workshop.studio) {
    const room = new RoomEnvironment();
    workshop.studio = workshop.generator.fromScene(room, 0.04).texture;
    room.dispose();
  }
  return workshop.studio;
}

/** Ce que reflètent les surfaces : la pièce elle-même pendant la visite, un studio pour la maquette. */
function Reflections({ room, light, inside }: { room: Room | undefined; light: RoomLight | null; inside: boolean }) {
  const get = useThree((s) => s.get);
  useLayoutEffect(() => {
    // Plus d'une seconde de calcul sans carte graphique : la lumière calculée suffit alors.
    if (isSoftwareRendered()) return;
    const { gl, scene, invalidate } = get();
    if (inside && room && light && !light.cut) {
      const target = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
      const eye = new CubeCamera(0.05, 200, target);
      eye.position.set(room.center.x, 1.35, room.center.y);
      eye.update(gl, scene);
      const image = workshopOf(gl).generator.fromCubemap(target.texture);
      target.dispose();
      const former = scene.environment;
      scene.environment = image.texture;
      mirrored.roomMin.value.set(room.bounds.x0, 0, room.bounds.y0);
      mirrored.roomMax.value.set(room.bounds.x1, CEILING, room.bounds.y1);
      mirrored.roomEye.value.copy(eye.position);
      mirrored.roomDim.value = 1 / light.brightnessAt(room.center.x, room.center.y);
      invalidate();
      return () => {
        scene.environment = former;
        image.dispose();
      };
    }
    scene.environment = studioOf(gl);
    mirrored.roomMin.value.setScalar(-1e4);
    mirrored.roomMax.value.setScalar(1e4);
    mirrored.roomDim.value = light ? 0.8 / light.brightness : 0.1;
    // Le studio est peu lumineux : on le règle sur la lumière calculée.
    scene.environmentIntensity = light ? light.brightness * 0.3 : 0.4;
    invalidate();
    return () => {
      scene.environment = null;
      scene.environmentIntensity = 1;
    };
  }, [get, room, light, inside]);
  return null;
}

/** Soleil, lumière calculée, reflets et, pendant la visite, ce que l'on voit dehors. */
export function Setting({ shell, rooms, items, ambience, light, room, outside }: SettingProps) {
  const { sun } = AMBIENCES[ambience];
  const center = useMemo(() => [shell.width / 2, 0, shell.depth / 2] as const, [shell]);
  const target = useMemo(() => {
    const object = new Object3D();
    object.position.set(...center);
    return object;
  }, [center]);
  const reach = Math.hypot(shell.width, shell.depth) / 2 + (outside ? 1.5 : 3);
  const lamps = useMemo(() => lampsOf(rooms, items, ambience), [rooms, items, ambience]);
  useLayoutEffect(() => {
    setGlow(AMBIENCES[ambience].lamps * 7);
  }, [ambience]);
  // Dehors, tout est sous le ciel ; la couleur est corrigée comme le reste.
  const tint = useMemo(() => new Color(...(light?.balance ?? [1, 1, 1])), [light]);
  const sunColor = useMemo(() => new Color(sun.color).multiply(tint), [sun, tint]);
  useLayoutEffect(() => {
    const { sky } = AMBIENCES[ambience];
    mirrored.homeMin.value.set(-0.17, -0.02, -0.17);
    mirrored.homeMax.value.set(shell.width + 0.17, 50, shell.depth + 0.17);
    mirrored.skyLight.value.set(sky.horizon).multiply(tint).multiplyScalar(sky.strength * 2.2);
    // Une maquette posée sur une table : ses murs extérieurs gardent leur teinte, quelle que soit l'heure.
    if (!outside && light) mirrored.skyLight.value.setScalar(light.brightness * 2.1);
  }, [shell, ambience, tint, outside, light]);
  const far = 14 / Math.hypot(...sun.position);

  return (
    <>
      {/* L'ombre de la maquette sur la table. */}
      {!outside && (
        <mesh position={[center[0], -0.26, center[2]]} rotation-x={-Math.PI / 2} receiveShadow>
          <planeGeometry args={[60, 60]} />
          <shadowMaterial opacity={0.1} />
        </mesh>
      )}
      <Reflections room={room} light={light} inside={outside} />
      <Exposure light={light} inside={outside} />
      {light ? <primitive object={light.grid} /> : <hemisphereLight args={["#ffffff", "#d8d0c4", 6]} />}
      <primitive object={target} />
      <directionalLight
        target={target}
        position={[center[0] + sun.position[0] * far, sun.position[1] * far, center[2] + sun.position[2] * far]}
        color={sunColor}
        intensity={outside ? sun.intensity : sun.intensity * 0.42}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-far={40}
        shadow-bias={-0.0002}
        shadow-normalBias={0.02}
        shadow-radius={2.5}
      />
      {outside && <Backdrop shell={shell} ambience={ambience} tint={tint} />}
      {outside &&
        lamps
          .filter((l) => l.down)
          .map(({ at }, i) => (
            <mesh key={i} position={[at[0], CEILING - 0.045, at[2]]}>
              <cylinderGeometry args={[0.18, 0.18, 0.07, 40]} />
              <meshStandardMaterial color="#ffffff" emissive={LAMP_COLOR} emissiveIntensity={9} roughness={0.5} />
            </mesh>
          ))}
    </>
  );
}

/**
 * Un horizon flou et clair, comme derrière la fenêtre d'une photo prise à l'intérieur. C'est un
 * décor : il ne montre ni le terrain ni le quartier du projet.
 */
function Backdrop({ shell, ambience, tint }: { shell: Shell; ambience: Ambience; tint: Color }) {
  const { sky } = AMBIENCES[ambience];
  const map = image("outside", { meters: 1, color: sky.horizon });
  const color = useMemo(() => new Color(sky.horizon).lerp(new Color("#ffffff"), 0.35).multiply(tint).multiplyScalar(sky.strength * 1.15), [sky, tint]);
  return (
    <mesh position={[shell.width / 2, 1.2, shell.depth / 2]} rotation-y={0.7} renderOrder={-1}>
      <sphereGeometry args={[120, 48, 32]} />
      <meshBasicMaterial map={map} side={BackSide} color={color} />
    </mesh>
  );
}
