"use client";

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import type { Mesh } from "three";
import type { BuildingLayout } from "@/domain/building";
import type { Ground, Neighbour } from "./ground";
import { useEdges, useSlabs } from "./regions";

/** Sans hauteur connue, un bâtiment voisin reste une simple empreinte au sol. */
const FLAT = 0.25;

/** Vrai si ce voisin se trouve entre l'œil et un bâtiment du projet, et assez haut pour le cacher. */
function hides({ center, radius, height }: Neighbour, project: readonly { x: number; z: number; reach: number }[], eye: { x: number; y: number; z: number }): boolean {
  if (height === null) return false;
  return project.some(({ x, z, reach }) => {
    const [dx, dz] = [eye.x - x, eye.z - z];
    const away = Math.hypot(dx, dz);
    // Vu de dessus, rien n'est caché.
    if (away < 1) return false;
    const [ux, uz] = [dx / away, dz / away];
    const along = (center.x - x) * ux + (center.y - z) * uz;
    const aside = Math.abs((center.y - z) * ux - (center.x - x) * uz);
    if (along <= 0 || along > away + radius || aside > reach + radius) return false;
    return height > Math.max(0, along - radius) * (eye.y / away) + 0.5;
  });
}

/** Les parcelles et les bâtiments voisins. Ceux qui cachent le projet deviennent transparents. */
export function Neighbourhood({ plots, neighbours, layout }: Pick<Ground, "plots" | "neighbours"> & { layout: BuildingLayout }) {
  const slabs = useMemo(() => [{ regions: plots, bottom: -0.1, top: 0.05 }], [plots]);
  const ground = useSlabs(slabs);
  const meshes = useRef(new Map<number, Mesh>());
  const project = useMemo(() => layout.buildings.map((b) => ({ x: b.x, z: b.z, reach: b.width / 2 + 4 })), [layout.buildings]);
  const { x: cx, z: cz } = layout.center;
  useFrame(({ camera }) => {
    const eye = { x: camera.position.x + cx, y: camera.position.y, z: camera.position.z + cz };
    neighbours.forEach((neighbour, i) => {
      const mesh = meshes.current.get(i);
      if (!mesh || Array.isArray(mesh.material)) return;
      const isGhost = hides(neighbour, project, eye);
      mesh.material.opacity = isGhost ? 0.16 : 1;
      mesh.material.depthWrite = !isGhost;
    });
  });
  return (
    <group>
      <mesh geometry={ground} position={[0, -0.06, 0]} receiveShadow>
        <meshStandardMaterial color="#f1f4f3" roughness={1} />
      </mesh>
      {neighbours.map((neighbour, i) => (
        <NeighbourVolume
          key={i}
          neighbour={neighbour}
          hold={(mesh) => {
            if (mesh) meshes.current.set(i, mesh);
            else meshes.current.delete(i);
          }}
        />
      ))}
    </group>
  );
}

function NeighbourVolume({ neighbour: { region, height }, hold }: { neighbour: Neighbour; hold: (mesh: Mesh | null) => void }) {
  const slabs = useMemo(() => [{ regions: [region], bottom: 0, top: height ?? FLAT }], [region, height]);
  const volume = useSlabs(slabs);
  const edges = useEdges(volume);
  return (
    <group>
      <mesh ref={hold} geometry={volume} castShadow={height !== null} receiveShadow>
        <meshStandardMaterial color={height === null ? "#d3dae3" : "#fbfcfd"} roughness={1} transparent />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color="#a9b5c3" transparent opacity={0.55} />
      </lineSegments>
    </group>
  );
}
