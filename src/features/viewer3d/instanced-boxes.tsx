"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { BoxGeometry, Color, Float32BufferAttribute, Matrix4, Vector3, type InstancedMesh } from "three";
import type { Box } from "./geometry";

const matrix = new Matrix4();
const scale = new Vector3();
const ignorePointer = () => null;

const plainBox = new BoxGeometry();
/** Vitrage : plus clair vers le haut, comme un reflet du ciel. */
const glassBox = new BoxGeometry();
{
  const [top, bottom] = [new Color("#9dbbd6"), new Color("#3f5a77")];
  const heights = glassBox.getAttribute("position");
  const colors = Array.from({ length: heights.count }, (_, i) => (heights.getY(i) > 0 ? top : bottom).toArray());
  glassBox.setAttribute("color", new Float32BufferAttribute(colors.flat(), 3));
}

/** Dessine des centaines de boîtes de même matériau en une seule opération graphique. */
export function InstancedBoxes({
  boxes,
  children,
  castShadow = false,
  receiveShadow = false,
  glass = false,
}: {
  boxes: readonly Box[];
  /** Le matériau. */
  children: ReactNode;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Dégradé de vitrage. Le matériau doit accepter les couleurs de sommets (`vertexColors`). */
  glass?: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    boxes.forEach(({ position, size, angle = 0 }, i) => {
      matrix.makeRotationY((-angle * Math.PI) / 180).scale(scale.set(...size)).setPosition(...position);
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
      args={[glass ? glassBox : plainBox, undefined, boxes.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      raycast={ignorePointer}
    >
      {children}
    </instancedMesh>
  );
}
