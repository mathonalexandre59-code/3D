import { TYPOLOGIES, byTypology, computeMetrics, type Program, type ProgramMetrics, type Typology } from "../program";
import { applyChange } from "./apply";
import type { ChangeRequest } from "./schema";

/** Une piste de programmation : une modification prête à être calculée, avec son intention. */
export interface VariantIdea {
  title: string;
  request: ChangeRequest;
}

type Move = { from: Typology; to: Typology; count: number };

/** Ce qui distingue deux programmes du point de vue de la programmation. */
const signature = (program: Program) => {
  const { byTypology: types, habitableArea, floorCount } = computeMetrics(program);
  return [...TYPOLOGIES.map((t) => types[t].count), habitableArea, floorCount].join("|");
};

/**
 * Propose des variantes autour d'un programme, sans IA.
 *
 * Ce sont des pistes de MÊME taille, pour être comparables : le nombre de logements ne
 * change pas, et environ un logement sur huit passe à la typologie voisine. Elles ne disent
 * rien de la demande locale ni du marché : l'utilisateur choisit, puis ajuste.
 *
 * Résidence Horizon (10 T2, 20 T3, 10 T4) → 5/25/10, puis 10/15/15, puis 15/15/10.
 */
export function proposeVariants(program: Program, count: number, existing: readonly Program[] = []): VariantIdea[] {
  const metrics = computeMetrics(program);
  const have = (t: Typology) => metrics.byTypology[t].count;
  const present = TYPOLOGIES.filter((t) => have(t) > 0);
  const [smallest, largest] = [present[0], present.at(-1)!];
  const dominant = present.reduce((a, b) => (have(b) > have(a) ? b : a));
  const above = (t: Typology): Typology | undefined => TYPOLOGIES[TYPOLOGIES.indexOf(t) + 1];
  const below = (t: Typology): Typology | undefined => TYPOLOGIES[TYPOLOGIES.indexOf(t) - 1];

  const step = Math.max(1, Math.round(metrics.totalUnits / 8));
  const move = (from: Typology, to: Typology | undefined, count: number): Move[] =>
    // Jamais plus de la moitié d'un type : la variante reste proche du programme.
    to ? [{ from, to, count: Math.min(count, Math.ceil(have(from) / 2)) }] : [];
  const ideasFor = (size: number): { title: string; moves: Move[] }[] => {
    const next = present[1] ?? above(smallest);
    const [up, down] = [above(dominant), below(dominant)];
    const half = Math.max(1, Math.round(size / 2));
    return [
      { title: `Davantage de ${next}`, moves: move(smallest, next, size) },
      { title: `Davantage de ${up}`, moves: move(dominant, up, size) },
      { title: `Davantage de ${down}`, moves: move(dominant, down, size) },
      { title: "Typologies plus variées", moves: up && down ? [...move(dominant, down, half), ...move(dominant, up, half)] : [] },
      { title: `Moins de ${largest}`, moves: move(largest, below(largest), size) },
    ];
  };

  const seen = new Set([program, ...existing].map(signature));
  const ideas: VariantIdea[] = [];
  // Si les premières pistes existent déjà, on propose les mêmes avec une autre ampleur.
  for (const { title, moves } of [step, step * 2, Math.ceil(step / 2)].flatMap(ideasFor)) {
    if (ideas.length === count) break;
    if (moves.length === 0) continue;
    const changes = byTypology((t) =>
      moves.reduce((n, m) => n + (m.to === t ? m.count : 0) - (m.from === t ? m.count : 0), 0),
    );
    const request: ChangeRequest = {
      operations: [{ action: "update_typology_distribution", changes }],
      preserveTotalUnits: true,
    };
    const result = applyChange(program, request);
    if (!result.ok || seen.has(signature(result.program))) continue;
    seen.add(signature(result.program));
    ideas.push({ title, request });
  }
  return ideas;
}

/**
 * Variantes orientées vers une typologie : « trois variantes avec plus de T4 ». Même principe,
 * à nombre de logements égal ; elles diffèrent par ce qui est remplacé, puis par l'ampleur.
 */
export function proposeVariantsToward(metrics: ProgramMetrics, target: Typology, count: number): VariantIdea[] {
  const have = (t: Typology) => metrics.byTypology[t].count;
  const sources = TYPOLOGIES.filter((t) => t !== target && have(t) > 0).sort((a, b) => have(b) - have(a));
  const step = Math.max(1, Math.round(metrics.totalUnits / 8));
  const ideas = new Map<string, VariantIdea>();
  for (const size of [step, step * 2, step * 3, Math.ceil(step / 2)]) {
    for (const from of sources) {
      const n = Math.min(size, Math.ceil(have(from) / 2));
      const title = `${n} ${from} ${n > 1 ? "deviennent des" : "devient un"} ${target}`;
      const changes = byTypology((t) => (t === target ? n : t === from ? -n : 0));
      ideas.set(title, {
        title,
        request: { operations: [{ action: "update_typology_distribution", changes }], preserveTotalUnits: true },
      });
    }
  }
  return [...ideas.values()].slice(0, count);
}
