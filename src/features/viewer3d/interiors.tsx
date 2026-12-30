"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Euler, Matrix4, Quaternion, Vector3, type BufferGeometry, type InstancedMesh, type Material } from "three";
import type { FurnitureType, UnitInterior } from "@/domain/interior";
import { finishMaterial, furnitureGeometry } from "../interior/scene/furniture-geometry";
import { boxesGeometry } from "../interior/scene/geometries";
import { innerWalls, insideWalls } from "../interior/scene/structure";
import { floorBase, SLAB } from "./geometry";

/** Hauteur à laquelle l'étage étudié est coupé pour montrer l'intérieur des logements. */
export const INTERIOR_CUT = 1.35;

const ignorePointer = () => null;

/** Passe du plan d'un logement à sa place dans le bâtiment. */
function placementOf({ shell }: UnitInterior): Matrix4 {
  const [origin, along] = [shell.toBuilding({ x: 0, y: 0 }), shell.toBuilding({ x: 1, y: 0 })];
  // Les logements des deux façades se tournent le dos : un demi-tour les sépare.
  const turn = along.x < origin.x ? Math.PI : 0;
  return new Matrix4().compose(
    new Vector3(origin.x, floorBase(shell.floor) + SLAB, origin.z),
    new Quaternion().setFromEuler(new Euler(0, turn, 0)),
    new Vector3(1, 1, 1),
  );
}

function Instances({ geometry, material, matrices, castShadow }: { geometry: BufferGeometry; material: Material; matrices: Matrix4[]; castShadow: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [matrices]);
  return <instancedMesh key={matrices.length} ref={ref} args={[geometry, material, matrices.length]} castShadow={castShadow} receiveShadow raycast={ignorePointer} />;
}

/** Les cloisons et les meubles de tous les logements d'un étage. */
export function Interiors({ interiors, colorOf }: { interiors: readonly UnitInterior[]; colorOf: (unitId: string) => string }) {
  // Un même meuble est dessiné en une fois pour tout l'étage.
  const furniture = useMemo(() => {
    const places = new Map<FurnitureType, Matrix4[]>();
    for (const interior of interiors) {
      const unit = placementOf(interior);
      for (const { type, x, y, rotation } of interior.plan.items) {
        const own = new Matrix4().makeRotationY((-rotation * Math.PI) / 180).setPosition(x, 0.02, y);
        places.set(type, [...(places.get(type) ?? []), unit.clone().multiply(own)]);
      }
    }
    return [...places];
  }, [interiors]);
  const walls = useMemo(
    () =>
      interiors.map((interior) => ({
        id: interior.shell.unitId,
        placement: placementOf(interior),
        inner: boxesGeometry(innerWalls(interior.plan, INTERIOR_CUT).flatMap((w) => w.boxes)),
        outer: boxesGeometry(insideWalls(interior.shell, 0.09, INTERIOR_CUT + 0.02)),
      })),
    [interiors],
  );
  useLayoutEffect(
    () => () => {
      for (const { inner, outer } of walls) {
        inner.dispose();
        outer.dispose();
      }
    },
    [walls],
  );

  return (
    <group>
      {walls.map(({ id, placement, inner, outer }) => (
        <group key={id} matrixAutoUpdate={false} matrix={placement}>
          <mesh geometry={inner} castShadow receiveShadow raycast={ignorePointer}>
            <meshStandardMaterial color="#fbfcfd" roughness={0.95} />
          </mesh>
          <mesh geometry={outer} castShadow receiveShadow raycast={ignorePointer}>
            <meshStandardMaterial color={colorOf(id)} roughness={0.9} />
          </mesh>
        </group>
      ))}
      {furniture.flatMap(([type, matrices]) =>
        furnitureGeometry(type, "simple").map(([finish, geometry]) => (
          <Instances key={`${type}-${finish}`} geometry={geometry} material={finishMaterial(finish)} matrices={matrices} castShadow={type !== "rug"} />
        )),
      )}
    </group>
  );
}

/** Le sol d'un logement meublé : la couleur de son type, très claire. */
export const floorTint = (fill: string, amount = 0.72) => `#${new Color(fill).lerp(new Color("#ffffff"), amount).getHexString()}`;
