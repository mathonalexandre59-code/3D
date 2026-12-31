import type { LightResult, LightScene } from "./bake";

/** Une image de lumière et une grille prêtes pour la carte graphique, en nombres courts. */
export interface PackedLight {
  map: Uint16Array<ArrayBuffer>;
  probes: Uint16Array<ArrayBuffer>;
  passes: number;
  /** Nombre de points de mesure dans chaque sens. */
  size: readonly [number, number, number];
  /** Correction des couleurs déjà appliquée, à appliquer aussi au soleil et au ciel. */
  balance: [number, number, number];
}

const LUMINANCE = [0.2126, 0.7152, 0.0722];
/**
 * La balance des blancs d'un appareil photo : le bois et les murs teintent la lumière qui rebondit,
 * et l'œil s'y habitue. On corrige l'essentiel de cette dominante, pas tout.
 */
function balanceOf(map: Float32Array, neutral: number): PackedLight["balance"] {
  const sum = [0, 0, 0];
  for (let i = 0; i < map.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += map[i + k];
  const level = sum.reduce((total, v, k) => total + v * LUMINANCE[k], 0);
  if (level <= 0) return [1, 1, 1];
  const gains = sum.map((v) => (level / Math.max(v, level * 0.2)) ** neutral);
  const kept = gains.reduce((total, g, k) => total + (g * sum[k] * LUMINANCE[k]) / level, 0);
  return gains.map((g) => g / kept) as PackedLight["balance"];
}
/**
 * Adoucit les coefficients d'ordre élevé : près d'une fenêtre, une face qui lui tourne le dos
 * paraîtrait sinon éclairée.
 */
const EASE = [1, 0.94, 0.94, 0.94, 0.62, 0.62, 0.62, 0.62, 0.62];

const float = new Float32Array(1);
const bits = new Uint32Array(float.buffer);
/** Un nombre à virgule sur seize bits, positif ou négatif. */
export function half(value: number): number {
  float[0] = Math.max(-65000, Math.min(65000, value));
  const b = bits[0];
  const sign = (b >>> 16) & 0x8000;
  const power = ((b >>> 23) & 0xff) - 112;
  // Trop petit pour être distingué de zéro.
  if (power <= 0) return sign;
  return sign | (power << 10) | ((b >>> 13) & 0x3ff);
}

/**
 * Range la grille comme l'attend three.js : sept volumes superposés, de quatre nombres par point,
 * chacun prolongé d'une tranche de part et d'autre.
 */
export function pack({ map, probes, passes }: LightResult, { grid, neutral }: Pick<LightScene, "grid" | "neutral">): PackedLight {
  const [nx, ny, nz] = grid.size;
  const deep = nz + 2;
  const balance = balanceOf(map, neutral);
  const tuned = probes.map((v, i) => v * balance[i % 3] * EASE[Math.floor((i % 27) / 3)]);
  const volume = new Uint16Array(nx * ny * deep * 7 * 4);
  for (let t = 0; t < 7; t++)
    for (let slice = 0; slice < deep; slice++) {
      const k = Math.max(0, Math.min(nz - 1, slice - 1));
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const from = (i + j * nx + k * nx * ny) * 27 + t * 4;
          const to = (i + j * nx + (t * deep + slice) * nx * ny) * 4;
          for (let c = 0; c < 4; c++) if (t * 4 + c < 27) volume[to + c] = half(tuned[from + c]);
        }
    }
  return { map: Uint16Array.from(map, (v, i) => half(i % 4 === 3 ? v : v * balance[i % 4])), probes: volume, passes, size: grid.size, balance };
}
