import { BoxGeometry, CylinderGeometry, MeshStandardMaterial, SphereGeometry, type BufferGeometry } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { FurnitureType } from "@/domain/interior";
import { LIT } from "./lit";
import { FINISHES, furnitureParts, type Finish, type Part } from "./furniture-parts";

function geometryOf({ shape, size, at, round }: Part, detailed: boolean): BufferGeometry {
  const [w, h, d] = size;
  let geometry: BufferGeometry;
  if (shape === "cylinder") geometry = new CylinderGeometry(0.5, 0.5, 1, detailed ? 28 : 10).scale(w, h, d);
  else if (shape === "ball") geometry = new SphereGeometry(0.5, detailed ? 18 : 7, detailed ? 12 : 5).scale(w, h, d);
  else if (detailed && round > 0.004) geometry = new RoundedBoxGeometry(w, h, d, round > 0.03 ? 3 : 1, round);
  else geometry = new BoxGeometry(w, h, d);
  // Les volumes n'ont pas tous la même structure : on les ramène à la même pour les réunir.
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  plain.deleteAttribute("uv");
  plain.clearGroups();
  return plain.translate(...at);
}

/** full : tout, arêtes arrondies · cut : sans ce qui est accroché aux murs · simple : pour la vue du bâtiment. */
type Detail = "full" | "cut" | "simple";
const cache = new Map<string, [Finish, BufferGeometry][]>();

/** Un meuble réduit à quelques objets graphiques : un par matière. */
export function furnitureGeometry(type: FurnitureType, detail: Detail): [Finish, BufferGeometry][] {
  const key = `${type}-${detail}`;
  const known = cache.get(key);
  if (known) return known;
  const parts = furnitureParts(type).filter((p) => detail === "full" || !p.hung);
  const finishes = [...new Set(parts.map((p) => p.finish))];
  const built = finishes.map((finish): [Finish, BufferGeometry] => [
    finish,
    mergeGeometries(parts.filter((p) => p.finish === finish).map((p) => geometryOf(p, detail !== "simple"))),
  ]);
  cache.set(key, built);
  return built;
}

const materials = new Map<string, MeshStandardMaterial>();
/** `lit` : éclairée par la lumière calculée du logement ; sinon, par celle de la vue du bâtiment. */
export function finishMaterial(finish: Finish, lit = false): MeshStandardMaterial {
  const key = `${finish}-${lit}`;
  const known = materials.get(key);
  if (known) return known;
  const { color, roughness, metalness, opacity, emissive } = FINISHES[finish] as {
    color: string;
    roughness: number;
    metalness?: number;
    opacity?: number;
    emissive?: string;
  };
  const material = new MeshStandardMaterial({ color, roughness, metalness: metalness ?? 0 });
  if (lit) Object.assign(material, LIT);
  if (opacity) Object.assign(material, { transparent: true, opacity, depthWrite: false });
  if (emissive) {
    material.emissive.set(emissive);
    material.emissiveIntensity = 0.35;
  }
  materials.set(key, material);
  return material;
}
