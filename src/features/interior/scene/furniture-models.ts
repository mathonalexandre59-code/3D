import { invalidate } from "@react-three/fiber";
import { useEffect, useSyncExternalStore } from "react";
import { BufferAttribute, Mesh, type BufferGeometry } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { FurnitureType } from "@/domain/interior";

/*
 * Les meubles modelés (`public/interior/furniture.glb`), fabriqués aux dimensions du catalogue par
 * `scripts/build-furniture.mjs`. Un seul fichier, demandé à la première ouverture d'un logement en
 * 3D. S'il n'arrive pas, les volumes simples de `furniture-parts.ts` restent affichés.
 */

type Piece = [finish: string, geometry: BufferGeometry];
export interface FurnitureShape {
  placed: Piece[];
  /** Ce qui est accroché au mur : masqué quand la maquette est coupée. */
  hung: Piece[];
}
type Models = ReadonlyMap<string, FurnitureShape>;

let models: Models | null = null;
let state: "idle" | "loading" | "done" = "idle";
const listeners = new Set<() => void>();

/** Repasse en nombres à virgule : les positions du fichier sont tassées sur seize bits. */
function unpack({ geometry, matrixWorld }: Mesh): BufferGeometry {
  for (const name of ["position", "normal"]) {
    const from = geometry.getAttribute(name);
    const values = new Float32Array(from.count * 3);
    for (let i = 0; i < from.count; i++) values.set([from.getX(i), from.getY(i), from.getZ(i)], i * 3);
    geometry.setAttribute(name, new BufferAttribute(values, 3));
  }
  return geometry.applyMatrix4(matrixWorld);
}

function load() {
  if (state !== "idle") return;
  state = "loading";
  new GLTFLoader()
    .setMeshoptDecoder(MeshoptDecoder)
    .loadAsync("/interior/furniture.glb")
    .then(({ scene }) => {
      scene.updateMatrixWorld(true);
      const found = new Map<string, FurnitureShape>();
      scene.traverse((object) => {
        if (!(object instanceof Mesh)) return;
        // Un meuble de plusieurs matières est un groupe, dont le nom est celui du catalogue.
        let owner = object.parent === scene ? object : object.parent!;
        while (owner.parent && owner.parent !== scene) owner = owner.parent as typeof owner;
        const [type, hung] = owner.name.split("__");
        const shape = found.get(type) ?? { placed: [], hung: [] };
        const finish = String((object.material as { name: string }).name).replace(/\.\d+$/, "");
        shape[hung ? "hung" : "placed"].push([finish, unpack(object)]);
        found.set(type, shape);
      });
      models = found;
    })
    .catch(() => {})
    .finally(() => {
      state = "done";
      for (const listener of listeners) listener();
      invalidate();
    });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Les formes d'un meuble, dès qu'elles sont arrivées. */
export function useFurnitureShape(type: FurnitureType): FurnitureShape | null {
  return useSyncExternalStore(subscribe, () => models)?.get(type) ?? null;
}

/** Demande les meubles, et dit quand ils sont là (ou définitivement absents). */
export function useFurnitureLoaded(): boolean {
  useEffect(load, []);
  return useSyncExternalStore(subscribe, () => state === "done");
}
