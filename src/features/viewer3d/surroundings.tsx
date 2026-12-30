"use client";

import { useEffect, useMemo } from "react";
import { ExtrudeGeometry, Shape } from "three";
import type { BuildingLayout, Rect } from "@/domain/building";
import { siteOf, type Tree } from "./geometry";
import { InstancedBoxes } from "./instanced-boxes";

export const THICKNESS = 0.9;
const LEAVES = ["#a7c2a4", "#b5cbab", "#9dbaa3"];

export function TreeModel({ x, z, scale, variety }: Tree) {
  const leaves = LEAVES[Math.floor(variety * LEAVES.length)];
  const slender = variety > 0.72;
  return (
    <group position={[x, 0, z]} scale={scale} rotation-y={variety * Math.PI * 2}>
      <mesh position={[0, 1.1, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.18, 2.2, 6]} />
        <meshStandardMaterial color="#a3988c" roughness={1} />
      </mesh>
      <mesh position={[0, 3.7, 0]} scale={slender ? [0.72, 1.35, 0.72] : [1, 0.94, 1]} castShadow receiveShadow>
        <icosahedronGeometry args={[2, 2]} />
        <meshStandardMaterial color={leaves} roughness={1} flatShading />
      </mesh>
      {!slender && (
        <>
          <mesh position={[0.95, 4.6, 0.35]} castShadow receiveShadow>
            <icosahedronGeometry args={[1.25, 2]} />
            <meshStandardMaterial color={leaves} roughness={1} flatShading />
          </mesh>
          <mesh position={[-0.9, 4.3, -0.5]} castShadow receiveShadow>
            <icosahedronGeometry args={[1.1, 2]} />
            <meshStandardMaterial color={leaves} roughness={1} flatShading />
          </mesh>
        </>
      )}
    </group>
  );
}

export function Person({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.72, 0]} castShadow>
        <capsuleGeometry args={[0.17, 1.02, 3, 10]} />
        <meshStandardMaterial color="#8797ab" roughness={1} />
      </mesh>
      <mesh position={[0, 1.55, 0]} castShadow>
        <sphereGeometry args={[0.13, 12, 10]} />
        <meshStandardMaterial color="#8797ab" roughness={1} />
      </mesh>
    </group>
  );
}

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
      <shadowMaterial transparent opacity={0.16} />
    </mesh>
  );
}

/** Sans terrain renseigné : un socle, des jardins et une rue neutres, qui ne représentent aucun site réel. */
export function Surroundings({ layout }: { layout: BuildingLayout }) {
  const { plate, paving, street, dashes, hedges, trees, people } = useMemo(() => siteOf(layout), [layout]);
  const base = useRoundedPlate(plate, 0, THICKNESS);
  const lawn = useRoundedPlate(plate, 0.6, 0.06);
  const streetBoxes = useMemo(() => [street], [street]);

  return (
    <group>
      <ShadowFloor radius={Math.max(plate.width, plate.depth) * 4 + 100} />
      <group position={[plate.x, 0, plate.z]}>
        <mesh geometry={base} rotation-x={-Math.PI / 2} position={[0, -THICKNESS - 0.03, 0]} castShadow receiveShadow>
          <meshStandardMaterial color="#f4f6f9" roughness={1} />
        </mesh>
        <mesh geometry={lawn} rotation-x={-Math.PI / 2} position={[0, -0.06, 0]} receiveShadow>
          <meshStandardMaterial color="#d3e0cf" roughness={1} />
        </mesh>
      </group>
      <InstancedBoxes boxes={streetBoxes} receiveShadow>
        <meshStandardMaterial color="#cfd6df" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={dashes}>
        <meshStandardMaterial color="#f7f9fb" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={paving} receiveShadow>
        <meshStandardMaterial color="#f1f3f6" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={hedges} castShadow receiveShadow>
        <meshStandardMaterial color="#9dbb9a" roughness={1} />
      </InstancedBoxes>
      {trees.map((tree, i) => (
        <TreeModel key={i} {...tree} />
      ))}
      {people.map((person, i) => (
        <Person key={i} {...person} />
      ))}
    </group>
  );
}
