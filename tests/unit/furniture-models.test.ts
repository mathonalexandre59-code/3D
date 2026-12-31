import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { FURNITURE, FURNITURE_TYPES } from "@/domain/interior";

/** La description contenue dans le fichier des meubles : noms des objets et encombrement de chacun. */
function modelled() {
  const file = readFileSync("public/interior/furniture.glb");
  const length = file.readUInt32LE(12);
  return JSON.parse(file.subarray(20, 20 + length).toString("utf8")) as {
    nodes: { name?: string; mesh?: number; translation?: number[]; scale?: number[] }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min: number[]; max: number[]; componentType: number; normalized?: boolean }[];
  };
}

it("a un modèle pour chaque meuble du catalogue, dans son encombrement", () => {
  const { nodes, meshes, accessors } = modelled();
  // Les coordonnées sont rangées en entiers : on les ramène en mètres.
  const unit = ({ componentType, normalized }: { componentType: number; normalized?: boolean }) =>
    normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[componentType]! : 1;
  for (const type of FURNITURE_TYPES) {
    const parts = nodes.filter((n) => n.name === type || n.name === `${type}__hung`);
    expect(parts.length, type).toBeGreaterThan(0);
    const { width, depth } = FURNITURE[type];
    const half = [width / 2, 2.52, depth / 2];
    for (const { mesh, translation = [0, 0, 0], scale = [1, 1, 1], name } of parts)
      for (const { attributes } of meshes[mesh!].primitives) {
        const a = accessors[attributes.POSITION];
        for (const k of [0, 1, 2]) {
          const [low, high] = [a.min[k], a.max[k]].map((v) => (v / unit(a)) * scale[k] + translation[k]);
          expect(high, `${name}, axe ${k}`).toBeLessThanOrEqual(half[k] + 0.06);
          expect(low, `${name}, axe ${k}`).toBeGreaterThanOrEqual(k === 1 ? -0.01 : -half[k] - 0.06);
        }
      }
  }
});
