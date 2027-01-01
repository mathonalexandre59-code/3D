"use client";

import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import { BoxGeometry, InstancedBufferAttribute, Matrix4, Vector3, type InstancedMesh } from "three";
import type { Box } from "./geometry";
import { isPainted, type Matter } from "./matter/matters";
import { OCCLUDES } from "./matter/sky-light";
import { useMatters } from "./stage";

const matrix = new Matrix4();
const scale = new Vector3();
export const ignorePointer = () => null;
const plainBox = new BoxGeometry();

/** Dessine des centaines de boîtes de même matière en une seule opération graphique. */
export function InstancedBoxes({
  boxes,
  matter,
  paint,
  overlap = 0,
  castShadow = false,
}: {
  boxes: readonly Box[];
  matter: Matter;
  /** Pour une matière qui se peint : la couleur de chaque boîte (`paintOf`). Sans couleur, la matière reste naturelle. */
  paint?: (index: number) => readonly [number, number, number, number] | null;
  /** Des boîtes côte à côte se chevauchent d'autant (en mètres) : aucun jour ne se voit à leur jointure. */
  overlap?: number;
  /** Porte une ombre, et cache le ciel à ce qui l'entoure. */
  castShadow?: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);
  const material = useMatters().get(matter);
  const invalidate = useThree((s) => s.invalidate);
  const count = boxes.length;

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    boxes.forEach(({ position, size, angle = 0 }, i) => {
      matrix.makeRotationY((-angle * Math.PI) / 180).scale(scale.set(...size).addScalar(overlap)).setPosition(...position);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (castShadow) mesh.layers.enable(OCCLUDES);
  }, [boxes, overlap, castShadow]);
  const takesPaint = isPainted(matter);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || !takesPaint) return;
    // Chaque objet a sa propre géométrie : la couleur de ses boîtes y est rangée.
    mesh.geometry = plainBox.clone();
    mesh.geometry.setAttribute("paint", new InstancedBufferAttribute(new Float32Array(count * 4), 4));
    return () => mesh.geometry.dispose();
  }, [takesPaint, count]);
  useLayoutEffect(() => {
    const colors = ref.current?.geometry.getAttribute("paint") as InstancedBufferAttribute | undefined;
    if (!paint || !colors) return;
    for (let i = 0; i < count; i++) colors.setXYZW(i, ...(paint(i) ?? NATURAL));
    colors.needsUpdate = true;
    // Seules les couleurs changent : rien d'autre ne demande une nouvelle image.
    invalidate();
  }, [paint, count, invalidate]);

  if (count === 0) return null;
  return (
    // Changer le nombre de boîtes impose de recréer l'objet graphique.
    <instancedMesh key={count} ref={ref} args={[plainBox, material, count]} castShadow={castShadow} receiveShadow raycast={ignorePointer} />
  );
}
const NATURAL = [0, 0, 0, 0] as const;
