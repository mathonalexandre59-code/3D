import { TYPOLOGIES, formatArea, type ProgramMetrics, type Typology } from "../program";

/** Typologie voisine, plus grande si possible : T2 → T3, T5 → T4. */
export function neighbour(typology: Typology): Typology {
  const index = TYPOLOGIES.indexOf(typology);
  return TYPOLOGIES[index + 1] ?? TYPOLOGIES[index - 1];
}

/** Demandes d'exemple, toujours applicables au programme affiché : jamais « remplace 5 T2 » sans T2. */
export function exampleRequests(metrics: ProgramMetrics): string[] {
  const smallest = TYPOLOGIES.find((t) => metrics.byTypology[t].count > 0);
  if (!smallest) return ["Ajoute 10 T3"];
  const { count, averageArea } = metrics.byTypology[smallest];
  const n = Math.min(5, count);
  return [
    `Remplace ${n} ${smallest} par ${n} ${neighbour(smallest)}`,
    `Réduis la surface des ${smallest} à ${formatArea(Math.max(1, Math.ceil(averageArea!) - 2))}`,
    "Propose-moi trois variantes",
    "Quels sont les points de vigilance ?",
  ];
}
