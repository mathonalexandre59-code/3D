import { DoubleSide, MeshPhysicalMaterial, MeshStandardMaterial, Vector2 } from "three";
import { image } from "./images";
import { LIT } from "./lit";

/*
 * Matières des meubles modelés. Leur nom est celui donné dans `scripts/furniture/models.py`.
 * Teintes sourdes et naturelles : c'est la lumière et le grain qui font le reste.
 */

interface Look {
  color: string;
  roughness: number;
  metalness?: number;
  /** Image de couleur, et sa taille réelle en mètres. */
  map?: [name: string, meters: number];
  /** Image de relief, et sa force. */
  relief?: [name: string, meters: number, strength: number];
  /** Verre : part de lumière arrêtée. */
  opacity?: number;
  /** Lumière propre, quand les lampes sont allumées. */
  glow?: string;
}

const cloth = (color: string, coarse = false): Look => ({
  color,
  roughness: 0.96,
  map: coarse ? ["tweed", 0.12] : ["linen", 0.1],
  relief: coarse ? ["tweed_n", 0.12, 1] : ["linen_n", 0.1, 0.8],
});
const timber = (color: string, roughness = 0.55): Look => ({ color, roughness, map: ["veneer", 1.2] });
const paint = (color: string, roughness: number, metalness = 0): Look => ({ color, roughness, metalness });

const LOOKS: Record<string, Look> = {
  fabric: cloth("#a09a90", true),
  fabricLight: cloth("#d8d0c2", true),
  linen: cloth("#f2ede4"),
  accent: cloth("#a8745a", true),
  duvet: cloth("#ded6c9"),
  duvetBlue: cloth("#8494a3"),
  rug: { color: "#d2c8b8", roughness: 1, map: ["wool", 0.3], relief: ["wool_n", 0.3, 1.2] },
  rugLight: { color: "#e6dfd2", roughness: 1, map: ["linen", 0.1] },
  wood: timber("#f4ebdd"),
  woodDark: timber("#8d7057"),
  wicker: { color: "#ffffff", roughness: 0.85, map: ["wicker", 0.12], relief: ["wicker_n", 0.12, 1] },
  bark: paint("#6f5c49", 0.95),
  leaf: { color: "#ffffff", roughness: 0.5, map: ["leaf", 1] },
  leafDry: paint("#b59f78", 0.9),
  soil: paint("#3a2f27", 1),
  pot: paint("#cfcac1", 0.75),
  ceramic: paint("#f4f3f0", 0.12),
  ceramicWarm: paint("#b9a591", 0.6),
  white: paint("#efede8", 0.45),
  front: paint("#e6e2d9", 0.5),
  counter: { color: "#ffffff", roughness: 0.3, map: ["quartz", 0.8] },
  splash: { color: "#ffffff", roughness: 0.32, map: ["quartz", 0.8] },
  black: paint("#1d1d1f", 0.48),
  oven: paint("#1a1a1c", 0.35),
  screen: paint("#070809", 0.1),
  hobRing: paint("#6d6e70", 0.4),
  steel: paint("#c9cacb", 0.2, 1),
  steelDark: paint("#4c4e52", 0.38, 0.85),
  brushed: paint("#b4b5b6", 0.42, 0.9),
  mirror: paint("#e4e8ea", 0.02, 1),
  glass: { ...paint("#e3efed", 0.03), opacity: 0.12 },
  amber: paint("#5b3216", 0.18),
  lemon: paint("#d9a828", 0.5),
  books: paint("#3d4f60", 0.8),
  booksWarm: paint("#93553c", 0.8),
  booksPale: paint("#ded5c4", 0.85),
  booksOlive: paint("#6d6f54", 0.8),
  shade: { ...paint("#efe6d6", 0.9), glow: "#ffd9a6" },
  bulb: { ...paint("#fff5e6", 0.6), glow: "#ffdcae" },
  strip: { ...paint("#f6f2ea", 0.6), glow: "#ffe2bd" },
};

/** Les coordonnées des meubles font un tour complet tous les quatre mètres (`UV_METERS` dans `kit.py`). */
const UNIT = 4;
/** Force actuelle des lampes : un meuble arrivé plus tard s'allume comme les autres. */
let glowLevel = 0;
const glowing = new Set<MeshStandardMaterial>();
const materials = new Map<string, MeshStandardMaterial>();

/** La matière d'une finition ; partagée par tous les meubles, gardée d'une visite à l'autre. */
export function lookOf(name: string): MeshStandardMaterial {
  const known = materials.get(name);
  if (known) return known;
  const { color, roughness, metalness = 0, map, relief, opacity, glow } = LOOKS[name] ?? LOOKS.white;
  const material = opacity
    ? new MeshPhysicalMaterial({ color, roughness, metalness, transparent: true, opacity, depthWrite: false, side: DoubleSide })
    : new MeshStandardMaterial({ color, roughness, metalness, vertexColors: true });
  Object.assign(material, LIT);
  if (name === "leaf" || name === "leafDry") material.side = DoubleSide;
  if (map) material.map = image(map[0], { meters: map[0] === "leaf" ? UNIT : map[1], unit: UNIT, mirrored: map[0] === "veneer" });
  if (relief) {
    material.normalMap = image(relief[0], { meters: relief[1], unit: UNIT });
    material.normalScale = new Vector2(relief[2], relief[2]);
  }
  if (glow) {
    material.emissive.set(glow);
    material.emissiveIntensity = glowLevel;
    glowing.add(material);
  }
  materials.set(name, material);
  return material;
}

/** Allume ou éteint les lampes des meubles. */
export function setGlow(level: number) {
  glowLevel = level;
  for (const material of glowing) material.emissiveIntensity = level;
}
