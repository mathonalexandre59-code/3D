import { distributeByFloor } from "./distribution";
import { programSchema, type Program, type Unit } from "./schema";
import { TYPOLOGIES, type ByTypology } from "./typology";

export interface ProgramSpec {
  floorCount: number;
  mix: ByTypology<number>;
  areas: ByTypology<number>;
  commonArea?: number | null;
  pricePerSqm?: number | null;
  budget?: number | null;
}

/** Transforme une demande (« 10 T2, 20 T3 sur 3 niveaux ») en programme logement par logement. */
export function buildProgram(
  spec: ProgramSpec,
  createId: () => string = () => crypto.randomUUID(),
): Program {
  const units: Unit[] = distributeByFloor(spec.mix, spec.areas, spec.floorCount).flatMap(
    (counts, floor) =>
      TYPOLOGIES.flatMap((typology) =>
        Array.from({ length: counts[typology] }, () => ({
          id: createId(),
          floor,
          typology,
          area: spec.areas[typology],
        })),
      ),
  );

  return programSchema.parse({
    schemaVersion: 1,
    floorCount: spec.floorCount,
    units,
    commonArea: spec.commonArea ?? null,
    pricePerSqm: spec.pricePerSqm ?? null,
    budget: spec.budget ?? null,
    lockedTotalUnits: null,
  });
}
