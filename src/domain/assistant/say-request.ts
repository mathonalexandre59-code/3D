import { layoutBuilding } from "../building";
import type { ChangeRequest, Operation } from "../changes";
import { TYPOLOGIES, floorLabel, formatArea, formatNumber, plural, type ByTypology, type Program, type Typology } from "../program";

/*
 * Une instruction réécrite en phrase : « plutôt 2 » devient « Remplace 2 T2 par 2 T3 ». C'est elle
 * que l'on garde dans l'historique et que l'on rend à l'utilisateur pour la modifier. Un test vérifie
 * que les règles gratuites comprennent toutes ces phrases.
 */
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const small = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** « Remplace 5 T2 par 5 T3 », « Retire 2 T2 et ajoute 3 T4 » */
export function sayMix(changes: ByTypology<number>): string {
  const added = TYPOLOGIES.filter((t) => changes[t] > 0);
  const removed = TYPOLOGIES.filter((t) => changes[t] < 0);
  if (added.length === 1 && removed.length === 1 && changes[added[0]] === -changes[removed[0]]) {
    return `Remplace ${changes[added[0]]} ${removed[0]} par ${changes[added[0]]} ${added[0]}`;
  }
  const list = (types: Typology[]) => types.map((t) => `${Math.abs(changes[t])} ${t}`).join(", ");
  return capital([removed.length > 0 && `retire ${list(removed)}`, added.length > 0 && `ajoute ${list(added)}`].filter(Boolean).join(" et "));
}

function sayOperation(o: Operation, program: Program): string | null {
  switch (o.action) {
    case "update_typology_distribution":
      return sayMix(o.changes);
    case "set_typology_area":
      return `Passe la surface des ${o.typology} à ${formatArea(o.area)}`;
    case "adjust_typology_area":
      return `${o.delta > 0 ? "Agrandis" : "Réduis"} les ${o.typology} de ${formatNumber(Math.abs(o.delta))} ${o.unit === "m2" ? "m²" : "%"}`;
    case "redistribute_floors":
      return "Répartis les logements de manière équilibrée";
    case "set_floor_count":
      return `Passe le bâtiment à ${plural(o.floorCount, "niveau", "niveaux")}`;
    case "lock_total_units":
      return o.totalUnits === null ? "Libère le nombre de logements" : `Conserve ${o.totalUnits} logements au total`;
    case "add_units":
      return `Ajoute ${o.count} ${o.typology} au ${floorLabel(o.floor)}`;
    case "change_units": {
      const labels = new Map(layoutBuilding(program).units.map((u) => [u.unitId, u.label]));
      if (o.unitIds.some((id) => !labels.has(id))) return null;
      const names = o.unitIds.map((id) => labels.get(id)!).sort().join(", ").replace(/, ([^,]*)$/, " et $1");
      const { change } = o;
      if (change.type === "remove") return `Supprime ${names}`;
      if (change.type === "floor") return `Déplace ${names} au ${floorLabel(change.floor)}`;
      return change.type === "typology" ? `Passe ${names} en ${change.typology}` : `Passe ${names} à ${formatArea(change.area)}`;
    }
    default:
      return null;
  }
}

/** La demande en une phrase, ou `null` si elle ne vient pas d'une phrase (un terrain, un plan dessiné). */
export function sayRequest({ operations, preserveTotalUnits }: ChangeRequest, program: Program): string | null {
  const parts = operations.map((o) => sayOperation(o, program));
  if (parts.some((p) => p === null)) return null;
  const text = (parts as string[]).map((p, i) => (i === 0 ? p : small(p))).join(", puis ");
  const whole = preserveTotalUnits ? `${text}, sans changer le nombre total de logements` : text;
  return whole.length <= 1000 ? whole : null;
}
