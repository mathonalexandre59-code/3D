import { TYPOLOGIES, byTypology } from "../program";
import type { ChangeRequest, Operation } from "./schema";

const MAX_OPERATIONS = 8;

/**
 * Deux demandes en une : « remplace 5 T2 par 5 T3 », puis « et enlève 2 T4 aussi ». Pour une même
 * donnée, la seconde l'emporte. `null` : elles s'annulent, ou il y en aurait trop.
 */
export function combineRequests(first: ChangeRequest, second: ChangeRequest): ChangeRequest | null {
  const changes = byTypology(() => 0);
  const rest: Operation[] = [];
  /** Une valeur donnée remplace la précédente ; le reste s'ajoute. */
  const keyOf = (o: Operation): string | null => {
    switch (o.action) {
      case "set_typology_area":
        return `area-${o.typology}`;
      case "set_project_figure":
        return `figure-${o.figure}`;
      case "set_floor_count":
      case "lock_total_units":
      case "redistribute_floors":
        return o.action;
      default:
        return null;
    }
  };
  for (const operation of [...first.operations, ...second.operations]) {
    if (operation.action === "update_typology_distribution") {
      for (const t of TYPOLOGIES) changes[t] += operation.changes[t];
      continue;
    }
    const key = keyOf(operation);
    const same = key === null ? -1 : rest.findIndex((o) => keyOf(o) === key);
    if (same >= 0) rest.splice(same, 1);
    rest.push(operation);
  }
  const operations: Operation[] = [...(TYPOLOGIES.some((t) => changes[t] !== 0) ? [{ action: "update_typology_distribution" as const, changes }] : []), ...rest];
  if (operations.length === 0 || operations.length > MAX_OPERATIONS) return null;
  // Une condition posée pour une seule des deux ne vaut pas pour l'ensemble.
  return { operations, preserveTotalUnits: first.preserveTotalUnits && second.preserveTotalUnits };
}
