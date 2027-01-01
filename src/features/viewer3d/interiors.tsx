"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Euler, Matrix4, Quaternion, Vector3, type BufferGeometry, type InstancedMesh, type Material } from "three";
import { roomsOf, type FloorFinish, type FurnitureType, type UnitInterior } from "@/domain/interior";
import { finishMaterial, furnitureGeometry } from "../interior/scene/furniture-geometry";
import { boxesGeometry } from "../interior/scene/geometries";
import { innerWalls, insideWalls } from "../interior/scene/structure";
import { SLAB, floorBase, type Box } from "./geometry";
import { InstancedBoxes, ignorePointer } from "./instanced-boxes";
import { useMatters } from "./stage";

/** Hauteur à laquelle l'étage étudié est coupé pour montrer l'intérieur des logements. */
export const INTERIOR_CUT = 1.35;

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

type Paint = readonly [number, number, number, number] | null;
const FLOORS: readonly FloorFinish[] = ["oak", "walnut", "tile", "stone", "carpet"];

/** Le sol de chaque pièce, les cloisons et les meubles de tous les logements d'un étage. */
export function Interiors({ interiors, floorPaint }: {
  interiors: readonly UnitInterior[];
  /** La couleur posée sur le sol d'un logement, ou `null` pour ses vrais matériaux. */
  floorPaint: (unitId: string) => Paint;
}) {
  const matters = useMatters();
  const floors = useMemo(() => {
    const boxes: (Box & { unitId: string; finish: FloorFinish })[] = [];
    for (const { shell, plan } of interiors) {
      for (const room of roomsOf(plan, shell)) {
        for (const { x0, x1, y0, y1 } of room.cells) {
          const at = shell.toBuilding({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 });
          boxes.push({ unitId: shell.unitId, finish: room.floor, position: [at.x, floorBase(shell.floor) + SLAB + 0.01, at.z], size: [x1 - x0, 0.02, y1 - y0] });
        }
      }
    }
    return FLOORS.map((finish) => ({ finish, boxes: boxes.filter((b) => b.finish === finish) })).filter(({ boxes }) => boxes.length > 0);
  }, [interiors]);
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
        geometry: boxesGeometry([...innerWalls(interior.plan, INTERIOR_CUT).flatMap((w) => w.boxes), ...insideWalls(interior.shell, 0.09, INTERIOR_CUT + 0.002)]),
      })),
    [interiors],
  );
  useEffect(
    () => () => {
      for (const { geometry } of walls) geometry.dispose();
    },
    [walls],
  );

  return (
    <group>
      {floors.map(({ finish, boxes }) => (
        <RoomFloors key={finish} finish={finish} boxes={boxes} floorPaint={floorPaint} />
      ))}
      {walls.map(({ id, placement, geometry }) => (
        <mesh key={id} matrixAutoUpdate={false} matrix={placement} geometry={geometry} material={matters.get("partition")} castShadow receiveShadow raycast={ignorePointer} />
      ))}
      {furniture.flatMap(([type, matrices]) =>
        furnitureGeometry(type, "simple").map(([finish, geometry]) => (
          <Instances key={`${type}-${finish}`} geometry={geometry} material={finishMaterial(finish)} matrices={matrices} castShadow={type !== "rug"} />
        )),
      )}
    </group>
  );
}

function RoomFloors({ finish, boxes, floorPaint }: { finish: FloorFinish; boxes: (Box & { unitId: string })[]; floorPaint: (unitId: string) => Paint }) {
  const paint = useCallback((i: number) => floorPaint(boxes[i].unitId), [boxes, floorPaint]);
  return <InstancedBoxes boxes={boxes} matter={finish} paint={paint} />;
}
