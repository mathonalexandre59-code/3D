"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, Euler, Matrix4, Quaternion, Vector3, type BufferGeometry, type InstancedMesh } from "three";
import { HEDGE, hedgeGeometry, treePlants } from "./matter/plants";
import { carGeometries, peopleGeometries } from "./matter/figures";
import type { Matter } from "./matter/matters";
import { varies, type Box, type Tree } from "./geometry";
import { ignorePointer } from "./instanced-boxes";
import { useMatters } from "./stage";

interface Place {
  x: number;
  y?: number;
  z: number;
  /** En radians. */
  turn: number;
  scale?: number | [number, number, number];
  tint?: string;
}

/** Le même objet posé à plusieurs endroits, en une seule opération graphique. */
export function InstancedObjects({ geometry, matter, places, castShadow = true }: { geometry: BufferGeometry; matter: Matter; places: readonly Place[]; castShadow?: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const material = useMatters().get(matter);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const [matrix, turned, at, size, color] = [new Matrix4(), new Quaternion(), new Vector3(), new Vector3(), new Color()];
    places.forEach(({ x, y = 0, z, turn, scale = 1, tint }, i) => {
      if (typeof scale === "number") size.setScalar(scale);
      else size.set(...scale);
      mesh.setMatrixAt(i, matrix.compose(at.set(x, y, z), turned.setFromEuler(new Euler(0, turn, 0)), size));
      if (tint) mesh.setColorAt(i, color.set(tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [places]);
  if (places.length === 0) return null;
  return <instancedMesh key={places.length} ref={ref} args={[geometry, material, places.length]} castShadow={castShadow} receiveShadow raycast={ignorePointer} />;
}

/** Couleurs d'origine. Une teinte est tout de même donnée : voitures, passants et feuillage partagent ainsi le même dessin. */
const PLAIN = "#ffffff";
/** Verts sourds, un peu différents d'un arbre à l'autre. */
const GREENS = ["#dce8d2", "#e9ebcc", "#cfe0cc", "#e2e3c4"];

export function Trees({ trees }: { trees: readonly Tree[] }) {
  const groups = useMemo(() => {
    const places = trees.map(({ x, z, scale, variety }): Place & { kind: number } => ({
      x, z,
      turn: variety * Math.PI * 2,
      scale: [scale, scale * (0.92 + varies(x, z, 4) * 0.18), scale],
      tint: GREENS[Math.floor(varies(z, x, 5) * GREENS.length)],
      kind: variety > 0.74 ? 1 : variety > 0.36 ? 2 : 0,
    }));
    return [0, 1, 2].map((kind) => places.filter((p) => p.kind === kind));
  }, [trees]);
  const wood = useMemo(() => groups.map((list) => list.map((place): Place => ({ ...place, tint: undefined }))), [groups]);
  return treePlants().map((plant, kind) => (
    <group key={kind}>
      <InstancedObjects geometry={plant.leaves} matter="foliage" places={groups[kind]} />
      <InstancedObjects geometry={plant.wood} matter="bark" places={wood[kind]} />
    </group>
  ));
}

/** Des haies taillées, découpées en morceaux d'un mètre environ. */
export function Hedges({ hedges }: { hedges: readonly Box[] }) {
  const places = useMemo(
    () =>
      hedges.flatMap(({ position: [x, , z], size: [w, h, d], angle = 0 }): Place[] => {
        const [long, thick] = [Math.max(w, d), Math.min(w, d)];
        const turn = (-angle * Math.PI) / 180 + (w >= d ? 0 : Math.PI / 2);
        const count = Math.max(1, Math.round(long / HEDGE.length));
        return Array.from({ length: count }, (_, i) => {
          const along = ((i + 0.5) / count - 0.5) * long;
          // Un morceau sur deux est retourné : le motif ne se voit pas.
          const flip = varies(x + along, z) > 0.5 ? Math.PI : 0;
          return {
            x: x + Math.cos(turn) * along,
            z: z - Math.sin(turn) * along,
            turn: turn + flip,
            scale: [(long / count / HEDGE.length) * 1.04, (h / HEDGE.height) * (0.94 + varies(z, x + along) * 0.1), Math.max(thick, 0.34) / HEDGE.depth],
            tint: "#d3dcc0",
          };
        });
      }),
    [hedges],
  );
  return <InstancedObjects geometry={hedgeGeometry()} matter="foliage" places={places} />;
}

export function People({ people }: { people: readonly { x: number; z: number }[] }) {
  const groups = useMemo(() => {
    const places = people.map(({ x, z }, i): Place & { kind: number } => ({ x, z, turn: varies(x, z) * Math.PI * 2, scale: 0.94 + varies(z, i) * 0.1, tint: PLAIN, kind: Math.floor(varies(i, x, z) * 3) }));
    return [0, 1, 2].map((kind) => places.filter((p) => p.kind === kind));
  }, [people]);
  return peopleGeometries().map((geometry, kind) => <InstancedObjects key={kind} geometry={geometry} matter="figure" places={groups[kind]} />);
}

/** `cars` : le milieu et l'orientation de chaque voiture, rangée dans le sens de sa place. */
export function Cars({ cars }: { cars: readonly { x: number; z: number; angle: number }[] }) {
  const groups = useMemo(() => {
    const places = cars.map(({ x, z, angle }): Place & { kind: number } => ({
      x, z,
      turn: (-angle * Math.PI) / 180 + (varies(x, z, 7) > 0.5 ? Math.PI : 0),
      tint: PLAIN,
      kind: Math.floor(varies(x, z, 8) * 4),
    }));
    return [0, 1, 2, 3].map((kind) => places.filter((p) => p.kind === kind));
  }, [cars]);
  return carGeometries().map((geometry, kind) => <InstancedObjects key={kind} geometry={geometry} matter="car" places={groups[kind]} />);
}
