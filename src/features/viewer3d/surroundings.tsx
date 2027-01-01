"use client";

import { useEffect, useMemo } from "react";
import { ExtrudeGeometry, Shape, type Mesh } from "three";
import type { BuildingLayout, Rect } from "@/domain/building";
import { siteOf } from "./geometry";
import { InstancedBoxes, ignorePointer } from "./instanced-boxes";
import { Hedges, People, Trees } from "./instanced-objects";
import { OCCLUDES } from "./matter/sky-light";
import { useMatters } from "./stage";

export const THICKNESS = 0.9;
/** Un plateau aux angles arrondis ; le dessus est à la hauteur `top`. */
export function useRoundedPlate({ width, depth }: Rect, margin: number, thickness: number) {
  const geometry = useMemo(() => {
    const [w, d, r] = [width / 2 - margin, depth / 2 - margin, Math.max(3 - margin, 0.5)];
    const shape = new Shape();
    shape.moveTo(-w + r, -d);
    shape.lineTo(w - r, -d).quadraticCurveTo(w, -d, w, -d + r);
    shape.lineTo(w, d - r).quadraticCurveTo(w, d, w - r, d);
    shape.lineTo(-w + r, d).quadraticCurveTo(-w, d, -w, d - r);
    shape.lineTo(-w, -d + r).quadraticCurveTo(-w, -d, -w + r, -d);
    return new ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 10 });
  }, [width, depth, margin, thickness]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

/** Sol invisible qui ne montre que les ombres : pas de ligne d'horizon. */
export function ShadowFloor({ radius }: { radius: number }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, -THICKNESS - 0.05, 0]} receiveShadow>
      <circleGeometry args={[radius, 64]} />
      <shadowMaterial transparent opacity={0.2} />
    </mesh>
  );
}

/** Sans terrain renseigné : un socle, des jardins et une rue neutres, qui ne représentent aucun site réel. */
export function Surroundings({ layout }: { layout: BuildingLayout }) {
  const { plate, paving, street, dashes, hedges, trees, people } = useMemo(() => siteOf(layout), [layout]);
  const matters = useMatters();
  const base = useRoundedPlate(plate, 0, THICKNESS);
  const lawn = useRoundedPlate(plate, 0.6, 0.06);
  const streetBoxes = useMemo(() => [street], [street]);

  return (
    <group>
      <ShadowFloor radius={Math.max(plate.width, plate.depth) * 4 + 100} />
      <group position={[plate.x, 0, plate.z]}>
        <mesh geometry={base} material={matters.get("plinth")} rotation-x={-Math.PI / 2} position={[0, -THICKNESS - 0.03, 0]} castShadow receiveShadow raycast={ignorePointer} ref={occluder} />
        <mesh geometry={lawn} material={matters.get("grass")} rotation-x={-Math.PI / 2} position={[0, -0.06, 0]} receiveShadow raycast={ignorePointer} />
      </group>
      <InstancedBoxes boxes={streetBoxes} matter="asphalt" />
      <InstancedBoxes boxes={dashes} matter="paint" />
      <InstancedBoxes boxes={paving} matter="pavers" />
      <Hedges hedges={hedges} />
      <Trees trees={trees} />
      <People people={people} />
    </group>
  );
}

/** À donner en `ref` à un objet qui cache le ciel. */
export const occluder = (mesh: Mesh | null) => void mesh?.layers.enable(OCCLUDES);
