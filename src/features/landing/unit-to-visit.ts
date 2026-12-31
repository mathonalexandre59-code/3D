import type { BuildingLayout, PlacedUnit } from "@/domain/building";

/** Le logement où finit la descente : un T3 du dernier étage. */
export function unitToVisit(layout: BuildingLayout): PlacedUnit {
  const top = layout.units.filter((u) => u.floor === layout.floorCount - 1);
  return top.find((u) => u.typology === "T3" && u.side === "front") ?? top[0];
}
