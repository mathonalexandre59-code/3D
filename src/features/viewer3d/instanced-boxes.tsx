"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Matrix4, type InstancedMesh } from "three";
import type { Box } from "./geometry";

const matrix = new Matrix4();
const ignorePointer = () => null;

/** Dessine des centaines de boîtes de même matériau en une seule opération graphique. */
export function InstancedBoxes({
  boxes,
  children,
  castShadow = false,
  receiveShadow = false,
}: {
  boxes: readonly Box[];
  /** Le matériau. */
  children: ReactNode;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    boxes.forEach(({ position, size }, i) => {
      matrix.makeScale(...size).setPosition(...position);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [boxes]);

  if (boxes.length === 0) return null;
  return (
    <instancedMesh
      // Changer le nombre de boîtes impose de recréer l'objet graphique.
      key={boxes.length}
      ref={ref}
      args={[undefined, undefined, boxes.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      raycast={ignorePointer}
    >
      <boxGeometry />
      {children}
    </instancedMesh>
  );
}
