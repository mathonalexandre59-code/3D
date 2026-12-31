import type { FloorFinish } from "@/domain/interior";
import { image } from "./images";

/* Les sols et les murs : quelle image, quelle taille réelle, quel brillant. */

interface Floor {
  map: string;
  relief: string;
  /** Longueur couverte par l'image, en mètres. */
  meters: number;
  /** Teinte d'attente. */
  color: string;
  roughness: number;
  strength: number;
}
const FLOORS: Record<FloorFinish, Floor> = {
  oak: { map: "oak", relief: "planks_n", meters: 2.4, color: "#cbb08b", roughness: 0.42, strength: 0.8 },
  walnut: { map: "walnut", relief: "planks_n", meters: 2.4, color: "#7a5a42", roughness: 0.4, strength: 0.8 },
  tile: { map: "tile", relief: "tile_n", meters: 1.8, color: "#d9d5cd", roughness: 0.3, strength: 1 },
  stone: { map: "stone", relief: "stone_n", meters: 1.8, color: "#a29f98", roughness: 0.45, strength: 1 },
  carpet: { map: "carpet", relief: "carpet_n", meters: 0.8, color: "#d8d0c3", roughness: 1, strength: 1 },
};

/** Les coordonnées des sols et des murs sont en mètres. */
export function floorLook(floor: FloorFinish) {
  const { map, relief, meters, color, roughness, strength } = FLOORS[floor];
  return {
    map: image(map, { meters, color }),
    normalMap: image(relief, { meters }),
    "normalScale-x": strength,
    "normalScale-y": strength,
    roughness,
  };
}

/** `tiled` : faïence des pièces d'eau ; sinon, une peinture au rouleau. */
export const wallLook = (tiled: boolean) =>
  tiled
    ? { map: image("faience", { meters: 1.2, color: "#efede8" }), normalMap: image("faience_n", { meters: 1.2 }), roughness: 0.18 }
    : { map: null, normalMap: image("plaster_n", { meters: 0.9 }), roughness: 0.92 };
