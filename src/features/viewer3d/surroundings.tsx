"use client";

import { useMemo } from "react";
import type { BuildingLayout } from "@/domain/building";
import { treePositions, type Box } from "./geometry";
import { InstancedBoxes } from "./instanced-boxes";

function Tree({ x, z, scale }: { x: number; z: number; scale: number }) {
  return (
    <group position={[x, 0, z]} scale={scale}>
      <mesh position={[0, 1.1, 0]} castShadow>
        <cylinderGeometry args={[0.13, 0.19, 2.2, 6]} />
        <meshStandardMaterial color="#a89f95" roughness={1} />
      </mesh>
      <mesh position={[0, 3.6, 0]} castShadow>
        <icosahedronGeometry args={[2, 1]} />
        <meshStandardMaterial color="#b4c8b6" roughness={1} flatShading />
      </mesh>
      <mesh position={[0.75, 4.8, 0.3]} castShadow>
        <icosahedronGeometry args={[1.25, 1]} />
        <meshStandardMaterial color="#c0d1c1" roughness={1} flatShading />
      </mesh>
    </group>
  );
}

/** Terrain, allées et arbres : un décor neutre, qui ne représente aucun site réel. */
export function Surroundings({ layout }: { layout: BuildingLayout }) {
  const { size, cages } = layout;
  const trees = useMemo(() => treePositions(layout), [layout]);
  const front = Math.max(...cages.map((c) => c.footprint.z + c.footprint.depth / 2));
  const pavement = front + 13;
  const paths = useMemo<Box[]>(
    () => [
      ...cages.map(({ core }): Box => {
        const start = core.z + core.depth / 2;
        return { position: [core.x, 0.02, (start + pavement) / 2], size: [2.2, 0.04, pavement - start] };
      }),
      { position: [0, 0.02, pavement + 1.2], size: [size.width + 34, 0.04, 2.6] },
    ],
    [cages, pavement, size.width],
  );

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]} receiveShadow>
        <circleGeometry args={[Math.max(size.width, size.depth) * 4 + 100, 64]} />
        {/* Sol invisible qui ne montre que les ombres : pas de ligne d'horizon. */}
        <shadowMaterial transparent opacity={0.14} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[size.width + 24, size.depth + 32]} />
        <meshStandardMaterial color="#dbe5db" roughness={1} />
      </mesh>
      <InstancedBoxes boxes={paths} receiveShadow>
        <meshStandardMaterial color="#f3f5f8" roughness={1} />
      </InstancedBoxes>
      {trees.map((tree, i) => (
        <Tree key={i} {...tree} />
      ))}
    </group>
  );
}
