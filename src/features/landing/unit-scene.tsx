"use client";

import { Canvas, useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";
import { NeutralToneMapping, type PerspectiveCamera } from "three";
import type { Interior, Room, Shell } from "@/domain/interior";
import { Apartment } from "../interior/scene/apartment";
import { Setting } from "../interior/scene/setting";
import { CUT } from "../interior/scene/structure";
import { Ready } from "./scene";

export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}
const FOV = 18;
const nothing = () => {};

/** La caméra est à l'aplomb du plan : les murs coupés se superposent exactement à ceux du dessin. */
function Overhead({ x, y, width, height }: Frame) {
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const camera = get().camera as PerspectiveCamera;
    const [cx, cz] = [x + width / 2, y + height / 2];
    camera.up.set(0, 0, -1);
    camera.position.set(cx, CUT + height / 2 / Math.tan((FOV * Math.PI) / 360), cz);
    camera.lookAt(cx, 0, cz);
    camera.updateProjectionMatrix();
    invalidate();
  }, [get, x, y, width, height, size, invalidate]);
  return null;
}

/** Le logement en 3D, vu d'en haut, au même cadrage que son plan. */
export default function UnitScene({ shell, plan, rooms, frame, onReady }: { shell: Shell; plan: Interior; rooms: Room[]; frame: Frame; onReady: () => void }) {
  return (
    <Canvas
      shadows="percentage"
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ fov: FOV, near: 1, far: 120 }}
      gl={{ toneMapping: NeutralToneMapping }}
      aria-hidden
      style={{ pointerEvents: "none" }}
    >
      <Setting shell={shell} rooms={rooms} items={plan.items} ambience="day" outside={false} />
      <Apartment shell={shell} plan={plan} rooms={rooms} selection={null} cut onFloor={nothing} onSelect={nothing} onPress={nothing} />
      <Overhead {...frame} />
      <Ready onReady={onReady} />
    </Canvas>
  );
}
