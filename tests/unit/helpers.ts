import { TYPOLOGIES, byTypology, type ByTypology } from "@/domain/program";

/** Générateur pseudo-aléatoire reproductible : un test qui échoue échoue toujours pareil. */
export function seededRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSpec(random: () => number, maxPerTypology = 30) {
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  const mix: ByTypology<number> = byTypology(() => (random() < 0.25 ? 0 : int(0, maxPerTypology)));
  const total = TYPOLOGIES.reduce((sum, t) => sum + mix[t], 0);
  if (total === 0) mix.T3 = 1;
  const floorCount = Math.min(int(1, 12), Math.max(total, 1));
  const areas = { T1: int(20, 35), T2: int(38, 52), T3: int(55, 72), T4: int(74, 92), T5: int(93, 130) };
  return { mix, areas, floorCount };
}

export const counterId = () => {
  let n = 0;
  return () => `u${++n}`;
};
