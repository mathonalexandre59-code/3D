"use client";

import { useThree, type ThreeEvent } from "@react-three/fiber";
import { memo, useEffect, useMemo } from "react";
import { BoxGeometry, EdgesGeometry, type BufferGeometry } from "three";
import { FURNITURE, type FurnitureType, type Item } from "@/domain/interior";
import { lookOf } from "./finishes";
import { finishMaterial, furnitureGeometry } from "./furniture-geometry";
import { useFurnitureShape } from "./furniture-models";

/** Un contour bleu autour du meuble choisi. */
function Outline({ type }: { type: FurnitureType }) {
  const { width, depth, height } = FURNITURE[type];
  const geometry = useMemo(() => {
    const box = new BoxGeometry(width + 0.05, height + 0.04, depth + 0.05);
    const edges: BufferGeometry = new EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [width, depth, height]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry} position-y={height / 2 + 0.02}>
      <lineBasicMaterial color="#1d5bbf" />
    </lineSegments>
  );
}

export interface FurnitureModelProps {
  item: Item;
  selected: boolean;
  /** Vrai quand la maquette est coupée : les éléments accrochés au mur au-dessus de la coupe disparaissent. */
  cut: boolean;
  onPress: (event: ThreeEvent<PointerEvent>, item: Item) => void;
  onPick: (event: ThreeEvent<MouseEvent>, item: Item) => void;
}

export const FurnitureModel = memo(function FurnitureModel({ item, selected, cut, onPress, onPick }: FurnitureModelProps) {
  const invalidate = useThree((s) => s.invalidate);
  const { flat } = FURNITURE[item.type];
  const shape = useFurnitureShape(item.type);
  const pieces = useMemo(
    () =>
      shape
        ? [...shape.placed, ...(cut ? [] : shape.hung)].map(([finish, geometry]) => [finish, geometry, lookOf(finish)] as const)
        : furnitureGeometry(item.type, cut ? "cut" : "full").map(([finish, geometry]) => [finish, geometry, finishMaterial(finish, true)] as const),
    [shape, item.type, cut],
  );
  return (
    <group
      position={[item.x, 0, item.y]}
      // Le plan tourne dans le sens des aiguilles d'une montre, la 3D dans l'autre.
      rotation-y={(-item.rotation * Math.PI) / 180}
      onUpdate={() => invalidate()}
      onPointerDown={(event) => onPress(event, item)}
      onClick={(event) => onPick(event, item)}
    >
      {pieces.map(([finish, geometry, material], i) => (
        <mesh key={`${finish}-${i}`} geometry={geometry} material={material} castShadow={!flat && finish !== "glass"} receiveShadow />
      ))}
      {selected && <Outline type={item.type} />}
    </group>
  );
});
