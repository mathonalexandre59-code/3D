import { roundTo2, sumAreas } from "./area";
import type { Program, Unit } from "./schema";
import { byTypology, type ByTypology } from "./typology";

export interface TypologyMetrics {
  count: number;
  /** Part du nombre total de logements, entre 0 et 1. */
  share: number;
  totalArea: number;
  averageArea: number | null;
}

export interface FloorMetrics {
  floor: number;
  unitCount: number;
  habitableArea: number;
  counts: ByTypology<number>;
}

export interface ProgramMetrics {
  totalUnits: number;
  floorCount: number;
  /** Surface habitable totale (somme des logements), en m². */
  habitableArea: number;
  averageUnitArea: number | null;
  byTypology: ByTypology<TypologyMetrics>;
  byFloor: FloorMetrics[];
  commonArea: number | null;
  /** Prix au m² de surface habitable, saisi par l'utilisateur. */
  pricePerSqm: number | null;
  /** Surface habitable × prix au m², uniquement si le prix est renseigné. */
  estimatedAmount: number | null;
  budget: number | null;
  /** Logements dont l'intérieur a été modifié dans l'éditeur. */
  arrangedUnits: number;
}

const average = (units: readonly Unit[]) =>
  units.length === 0 ? null : roundTo2(sumAreas(units.map((u) => u.area)) / units.length);

/** Tous les chiffres affichés dans l'application viennent d'ici, et de nulle part ailleurs. */
export function computeMetrics(program: Program): ProgramMetrics {
  const { units, floorCount, commonArea, pricePerSqm, budget, plans } = program;
  const habitableArea = sumAreas(units.map((u) => u.area));

  return {
    totalUnits: units.length,
    floorCount,
    habitableArea,
    averageUnitArea: average(units),
    byTypology: byTypology((typology) => {
      const matching = units.filter((u) => u.typology === typology);
      return {
        count: matching.length,
        share: units.length === 0 ? 0 : matching.length / units.length,
        totalArea: sumAreas(matching.map((u) => u.area)),
        averageArea: average(matching),
      };
    }),
    byFloor: Array.from({ length: floorCount }, (_, floor) => {
      const onFloor = units.filter((u) => u.floor === floor);
      return {
        floor,
        unitCount: onFloor.length,
        habitableArea: sumAreas(onFloor.map((u) => u.area)),
        counts: byTypology((t) => onFloor.filter((u) => u.typology === t).length),
      };
    }),
    commonArea,
    pricePerSqm,
    estimatedAmount: pricePerSqm === null ? null : roundTo2(habitableArea * pricePerSqm),
    budget,
    arrangedUnits: plans.reduce((n, p) => n + p.unitIds.length, 0),
  };
}
