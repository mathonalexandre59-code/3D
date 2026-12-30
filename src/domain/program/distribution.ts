import { TYPOLOGIES, byTypology, type ByTypology } from "./typology";

/**
 * Nombre de logements par niveau, aussi égal que possible.
 *
 * Le rez-de-chaussée est servi en dernier : c'est là que se trouvent en général
 * le hall et les locaux communs. 40 logements sur 3 niveaux → [13, 14, 13].
 */
export function floorCapacities(totalUnits: number, floorCount: number): number[] {
  const base = Math.floor(totalUnits / floorCount);
  const remainder = totalUnits % floorCount;
  const servingOrder = [...Array.from({ length: floorCount - 1 }, (_, i) => i + 1), 0];
  const capacities = Array.from({ length: floorCount }, () => base);
  servingOrder.slice(0, remainder).forEach((floor) => (capacities[floor] += 1));
  return capacities;
}

/**
 * Répartit les typologies sur les niveaux de façon équilibrée.
 *
 * Garanties (vérifiées par les tests automatiques) :
 *  - aucun logement perdu ou ajouté ;
 *  - pour chaque typologie, l'écart entre deux niveaux ne dépasse pas 1 logement ;
 *  - le nombre total de logements par niveau respecte `floorCapacities` ;
 *  - le même programme donne toujours la même répartition.
 */
export function distributeByFloor(
  mix: ByTypology<number>,
  areas: ByTypology<number>,
  floorCount: number,
): ByTypology<number>[] {
  const total = TYPOLOGIES.reduce((sum, t) => sum + mix[t], 0);
  const remaining = floorCapacities(total, floorCount);
  const floorArea = remaining.map(() => 0);
  const result = remaining.map(() => byTypology(() => 0));

  const place = (floor: number, typology: (typeof TYPOLOGIES)[number], count: number) => {
    result[floor][typology] += count;
    remaining[floor] -= count;
    floorArea[floor] += count * areas[typology];
  };

  // 1. La part égale : chaque niveau reçoit le même nombre de logements de chaque type.
  for (const t of TYPOLOGIES) {
    const share = Math.floor(mix[t] / floorCount);
    remaining.forEach((_, floor) => place(floor, t, share));
  }

  // 2. Les restes : au plus un par niveau, en commençant par les grands logements,
  //    vers les niveaux qui ont le plus de place puis la plus petite surface.
  for (const t of [...TYPOLOGIES].reverse()) {
    const leftover = mix[t] % floorCount;
    const candidates = remaining
      .map((_, floor) => floor)
      .sort((a, b) => remaining[b] - remaining[a] || floorArea[a] - floorArea[b] || a - b);
    candidates.slice(0, leftover).forEach((floor) => place(floor, t, 1));
  }

  return result;
}
