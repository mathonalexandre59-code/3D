"use client";

import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { BackSide, CanvasTexture, Color, Object3D, PMREMGenerator, SRGBColorSpace } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Item, Room, Shell } from "@/domain/interior";
import { GEOMETRY } from "@/domain/building";
import { AMBIENCES, type Ambience } from "./ambiences";
import { finishMaterial } from "./furniture-geometry";
import { CEILING } from "./structure";

/** Une lumière douce venue de partout, calculée une fois : les matières prennent du relief. */
function SoftLight({ intensity }: { intensity: number }) {
  const gl = useThree((s) => s.gl);
  const environment = useMemo(() => {
    const generator = new PMREMGenerator(gl);
    const target = generator.fromScene(new RoomEnvironment(), 0.04);
    generator.dispose();
    return target;
  }, [gl]);
  useEffect(() => () => environment.dispose(), [environment]);
  return (
    <>
      <primitive attach="environment" object={environment.texture} />
      <EnvironmentIntensity value={intensity} />
    </>
  );
}
function EnvironmentIntensity({ value }: { value: number }) {
  const get = useThree((s) => s.get);
  useLayoutEffect(() => {
    const { scene, invalidate } = get();
    scene.environmentIntensity = value;
    invalidate();
  }, [get, value]);
  return null;
}

interface SettingProps {
  shell: Shell;
  rooms: Room[];
  items: readonly Item[];
  ambience: Ambience;
  /** Vrai pendant la visite : le ciel et le paysage sont visibles par les fenêtres. */
  outside: boolean;
}

/** Soleil, lampes et, pendant la visite, ce que l'on voit dehors. */
export function Setting({ shell, rooms, items, ambience, outside }: SettingProps) {
  const { sun, environment, fill, lamps, shade } = AMBIENCES[ambience];
  const center = useMemo(() => [shell.width / 2, 0, shell.depth / 2] as const, [shell]);
  const target = useMemo(() => {
    const object = new Object3D();
    object.position.set(...center);
    return object;
  }, [center]);
  const reach = Math.hypot(shell.width, shell.depth) / 2 + 1.5;
  useLayoutEffect(() => {
    finishMaterial("shade").emissiveIntensity = shade;
  }, [shade]);
  const floorLamps = items.filter((i) => i.type === "lamp").slice(0, 3);

  return (
    <>
      <SoftLight intensity={environment} />
      <hemisphereLight args={fill} />
      <primitive object={target} />
      <directionalLight
        target={target}
        position={[center[0] + sun.position[0], sun.position[1], center[2] + sun.position[2]]}
        color={sun.color}
        intensity={outside ? sun.intensity : sun.intensity * 0.6}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-reach}
        shadow-camera-right={reach}
        shadow-camera-top={reach}
        shadow-camera-bottom={-reach}
        shadow-camera-far={40}
        shadow-bias={-0.0003}
        shadow-normalBias={0.025}
      />
      {lamps > 0 && (
        <>
          {rooms.slice(0, 8).map((room) => (
            <pointLight
              key={room.id}
              position={[room.center.x, CEILING - 0.35, room.center.y]}
              color="#ffd9a6"
              intensity={lamps * Math.min(1, 0.35 + room.area / 22)}
              distance={7}
            />
          ))}
          {floorLamps.map((lamp) => (
            <pointLight key={lamp.id} position={[lamp.x, 1.45, lamp.y]} color="#ffc37d" intensity={lamps * 0.5} distance={4} />
          ))}
        </>
      )}
      {outside && <Landscape shell={shell} ambience={ambience} />}
      {outside && rooms.map((room) => <CeilingLamp key={room.id} room={room} />)}
    </>
  );
}

const CeilingLamp = ({ room }: { room: Room }) => (
  <mesh position={[room.center.x, CEILING - 0.05, room.center.y]} material={finishMaterial("shade")}>
    <cylinderGeometry args={[Math.min(0.19, 0.1 + room.area / 200), Math.min(0.19, 0.1 + room.area / 200), 0.09, 28]} />
  </mesh>
);

/** Arbres et volumes voisins, en cercle : un décor neutre, qui ne représente aucun site réel. */
const TREES = Array.from({ length: 26 }, (_, i) => {
  const angle = i * 2.399963;
  const distance = 11 + ((i * 7.3) % 26);
  return { x: Math.cos(angle) * distance * 1.3, z: Math.sin(angle) * distance, size: 0.8 + ((i * 0.37) % 0.7) };
}).filter(({ x, z }) => Math.abs(z) > 9 || Math.abs(x) > 34);
const BLOCKS = [
  [-46, -58, 26, 13, 12],
  [-8, -72, 30, 17, 12],
  [38, -60, 22, 11, 12],
  [70, -20, 14, 14, 30],
  [-74, -8, 14, 10, 28],
  [-30, 66, 28, 14, 12],
  [22, 72, 34, 11, 12],
] as const;

function Landscape({ shell, ambience }: { shell: Shell; ambience: Ambience }) {
  const { sky, ground } = AMBIENCES[ambience];
  const below = -shell.floor * GEOMETRY.floorHeight - 0.14;
  const dome = useMemo(() => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [4, 256];
    const c = canvas.getContext("2d")!;
    const gradient = c.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, sky[0]);
    gradient.addColorStop(0.5, sky[1]);
    gradient.addColorStop(1, sky[1]);
    c.fillStyle = gradient;
    c.fillRect(0, 0, 4, 256);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, [sky]);
  useEffect(() => () => dome.dispose(), [dome]);
  const leaves = useMemo(() => new Color(ground).multiplyScalar(0.72), [ground]);
  return (
    <>
      <fog attach="fog" args={[sky[1], 30, 150]} />
      <mesh scale={170}>
        <sphereGeometry args={[1, 32, 24]} />
        <meshBasicMaterial map={dome} side={BackSide} fog={false} toneMapped={false} />
      </mesh>
      <group position={[shell.width / 2, below, shell.depth / 2]}>
        <mesh rotation-x={-Math.PI / 2}>
          <circleGeometry args={[165, 48]} />
          <meshLambertMaterial color={ground} />
        </mesh>
        {TREES.map(({ x, z, size }, i) => (
          <group key={i} position={[x, 0, z]} scale={size}>
            <mesh position-y={1.2}>
              <cylinderGeometry args={[0.12, 0.18, 2.4, 6]} />
              <meshLambertMaterial color="#7d7165" />
            </mesh>
            <mesh position-y={4} scale={[1.9, 2.4, 1.9]}>
              <icosahedronGeometry args={[1, 2]} />
              <meshLambertMaterial color={leaves} flatShading />
            </mesh>
            <mesh position={[1, 3.2, 0.5]} scale={1.3}>
              <icosahedronGeometry args={[1, 2]} />
              <meshLambertMaterial color={leaves} flatShading />
            </mesh>
          </group>
        ))}
        {BLOCKS.map(([x, z, w, h, d], i) => (
          <mesh key={i} position={[x, h / 2, z]}>
            <boxGeometry args={[w, h, d]} />
            <meshLambertMaterial color="#d5d8dc" />
          </mesh>
        ))}
      </group>
    </>
  );
}
