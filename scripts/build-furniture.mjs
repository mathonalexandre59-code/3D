/**
 * Fabrique les meubles et les matières des logements en 3D (`public/interior`).
 *
 * À relancer seulement après une modification de `scripts/furniture` ou des dimensions du
 * catalogue. Demande Python avec Blender (`pip install bpy pillow`) et, sans les ajouter au
 * projet : `npm install --no-save @gltf-transform/core @gltf-transform/functions
 * @gltf-transform/extensions meshoptimizer`.
 *
 *   PYTHON=/chemin/vers/python node scripts/build-furniture.mjs [meubles|matieres]
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, mergeDocuments, meshopt, prune, unpartition, weld } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { FURNITURE } from "../src/domain/interior/catalogue.ts";

const root = new URL("..", import.meta.url).pathname;
const python = process.env.PYTHON ?? "python3";
const target = join(root, "public/interior");
const only = process.argv[2];

const run = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn(python, args, { stdio: ["ignore", "ignore", "pipe"] });
    let trouble = "";
    child.stderr.on("data", (text) => (trouble += text));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(trouble))));
  });
/** Plusieurs fabrications à la fois, sans saturer la machine. */
async function each(list, work) {
  const queue = [...list];
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await work(next);
  }));
}

if (only !== "meubles") {
  const folder = join(target, "matieres");
  mkdirSync(folder, { recursive: true });
  const names = ["parquet", "veneer", "linen", "tweed", "carpet", "wool", "wicker", "tile", "stone", "faience", "plaster", "quartz", "leaf", "outside"];
  await each(names, (name) => run([join(root, "scripts/furniture/textures.py"), folder, name]));
}

if (only !== "matieres") {
  const work = mkdtempSync(join(tmpdir(), "meubles-"));
  const sizes = Object.fromEntries(Object.entries(FURNITURE).map(([type, { width, depth, height }]) => [type, { width, depth, height }]));
  writeFileSync(join(work, "catalogue.json"), JSON.stringify(sizes));
  await each(Object.keys(sizes), (type) => run([join(root, "scripts/furniture/build.py"), join(work, "catalogue.json"), work, type]));
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
  const [first, ...others] = readdirSync(work).filter((f) => f.endsWith(".glb")).sort();
  const document = await io.read(join(work, first));
  for (const file of others) mergeDocuments(document, await io.read(join(work, file)));
  // Un seul tableau d'objets : chaque meuble y est retrouvé par son nom.
  const [scene, ...extra] = document.getRoot().listScenes();
  for (const s of extra) {
    for (const node of s.listChildren()) scene.addChild(node);
    s.dispose();
  }
  await document.transform(unpartition(), dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH] }), weld(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: "high", quantizePosition: 14, quantizeNormal: 8, quantizeColor: 8, quantizeTexcoord: 14 }));
  await io.write(join(target, "furniture.glb"), document);
  rmSync(work, { recursive: true });
  console.log(`furniture.glb : ${Math.round(statSync(join(target, "furniture.glb")).size / 1024)} Ko`);
}
