import { roomsOf } from "../interior";
import { shown, type Dwelling } from "./analyse";
import { measuresOf } from "./variants";

/** Une ligne du tableau avant / après, en m². `null` : la pièce n'existe pas. */
export interface AreaRow {
  label: string;
  before: number | null;
  after: number | null;
}

/** Les surfaces avant et après, pièce par pièce, dans un ordre qui ne dépend pas des noms donnés. */
export function compareAreas(before: Dwelling, after: Dwelling): AreaRow[] {
  const table = ({ shell, plan }: Dwelling): Map<string, number> => {
    const rooms = roomsOf(plan, shell);
    const { living, bedrooms, storage, circulation } = measuresOf(rooms);
    const sum = (...kinds: string[]) => rooms.filter((r) => kinds.includes(r.kind)).reduce((total, r) => total + r.area, 0);
    const rows: [string, number][] = [
      [rooms.some((r) => r.kind === "living" && r.labels.some((l) => l.kind === "kitchen")) ? "Séjour avec cuisine" : "Séjour", living],
      ["Cuisine", sum("kitchen")],
      ...[...bedrooms].sort((a, b) => b - a).map((area, i): [string, number] => [`Chambre ${i + 1}`, area]),
      ["Bureau", sum("office")],
      ["Salle de bains", sum("bathroom")],
      ["WC", sum("toilet")],
      ["Rangements", storage],
      ["Entrée et couloirs", circulation],
      ["Autres pièces", sum("other")],
    ];
    return new Map(rows.filter(([, area]) => area > 0.05).map(([label, area]) => [label, shown(area)]));
  };
  const [a, b] = [table(before), table(after)];
  const order = ["Séjour", "Séjour avec cuisine", "Cuisine", "Chambre 1", "Chambre 2", "Chambre 3", "Chambre 4", "Chambre 5"];
  const rank = (label: string) => (order.includes(label) ? order.indexOf(label) : order.length);
  return [...new Set([...a.keys(), ...b.keys()])]
    .sort((x, y) => rank(x) - rank(y))
    .map((label) => ({ label, before: a.get(label) ?? null, after: b.get(label) ?? null }));
}
