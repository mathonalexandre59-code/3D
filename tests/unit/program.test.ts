import { describe, expect, it } from "vitest";
import {
  TYPOLOGIES,
  buildProgram,
  checkProgram,
  computeMetrics,
  distributeByFloor,
  floorCapacities,
  programSchema,
  sumAreas,
} from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId, randomSpec, seededRandom } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());

describe("Résidence Horizon", () => {
  const metrics = computeMetrics(horizon);

  it("contient 40 logements : 10 T2, 20 T3, 10 T4", () => {
    expect(metrics.totalUnits).toBe(40);
    expect(TYPOLOGIES.map((t) => metrics.byTypology[t].count)).toEqual([0, 10, 20, 10, 0]);
  });

  it("répartit les logements sur les trois niveaux", () => {
    expect(metrics.byFloor.map((f) => f.unitCount)).toEqual([13, 14, 13]);
    expect(metrics.byFloor.map((f) => f.counts)).toEqual([
      { T1: 0, T2: 3, T3: 7, T4: 3, T5: 0 },
      { T1: 0, T2: 4, T3: 6, T4: 4, T5: 0 },
      { T1: 0, T2: 3, T3: 7, T4: 3, T5: 0 },
    ]);
  });

  it("calcule les surfaces (vérifiées à la main)", () => {
    // 10 × 47 + 20 × 65 + 10 × 82 = 470 + 1 300 + 820
    expect(metrics.habitableArea).toBe(2590);
    expect(metrics.averageUnitArea).toBe(64.75);
    expect(metrics.byTypology.T3).toEqual({ count: 20, share: 0.5, totalArea: 1300, averageArea: 65 });
    expect(metrics.byFloor.reduce((sum, f) => sum + f.habitableArea, 0)).toBe(2590);
  });

  it("n'affiche ni prix ni budget quand ils ne sont pas renseignés", () => {
    expect(metrics.estimatedAmount).toBeNull();
    expect(metrics.budget).toBeNull();
    expect(metrics.byTypology.T1.averageArea).toBeNull();
  });

  it("ne déclenche aucune alerte", () => expect(checkProgram(metrics)).toEqual([]));
});

describe("programme visé par le test de démonstration (5 T2, 25 T3, 10 T4)", () => {
  it("est réparti de façon cohérente et reste à 40 logements", () => {
    const metrics = computeMetrics(
      buildProgram({ ...HORIZON_BRIEF, mix: { T1: 0, T2: 5, T3: 25, T4: 10, T5: 0 } }),
    );
    expect(metrics.totalUnits).toBe(40);
    // 5 × 47 + 25 × 65 + 10 × 82
    expect(metrics.habitableArea).toBe(2680);
    expect(metrics.byFloor.map((f) => f.unitCount)).toEqual([13, 14, 13]);
  });
});

describe("répartition par niveau", () => {
  it("sert le rez-de-chaussée en dernier", () => {
    expect(floorCapacities(40, 3)).toEqual([13, 14, 13]);
    expect(floorCapacities(41, 3)).toEqual([13, 14, 14]);
    expect(floorCapacities(5, 1)).toEqual([5]);
  });

  it("ne perd aucun logement et reste équilibrée sur 500 programmes tirés au hasard", () => {
    const random = seededRandom(1);
    for (let i = 0; i < 500; i++) {
      const { mix, areas, floorCount } = randomSpec(random, 60);
      const total = TYPOLOGIES.reduce((sum, t) => sum + mix[t], 0);
      const floors = distributeByFloor(mix, areas, floorCount);
      for (const t of TYPOLOGIES) {
        const counts = floors.map((f) => f[t]);
        expect(counts.reduce((a, b) => a + b, 0)).toBe(mix[t]);
        expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
      }
      expect(floors.map((f) => TYPOLOGIES.reduce((sum, t) => sum + f[t], 0))).toEqual(
        floorCapacities(total, floorCount),
      );
      expect(distributeByFloor(mix, areas, floorCount)).toEqual(floors);
    }
  });
});

describe("calculs", () => {
  it("additionne les surfaces sans erreur d'arrondi", () => {
    expect(sumAreas([0.1, 0.2])).toBe(0.3);
    expect(sumAreas(Array(1000).fill(45.35))).toBe(45350);
  });

  it("calcule le montant estimatif seulement avec un prix", () => {
    const program = buildProgram({ ...HORIZON_BRIEF, pricePerSqm: 2500.5, budget: 7_000_000 });
    const metrics = computeMetrics(program);
    expect(metrics.estimatedAmount).toBe(6_476_295);
    expect(metrics.budget).toBe(7_000_000);
  });
});

describe("contrôles de cohérence", () => {
  const unit = (id: string, floor: number, typology: "T2" | "T3", area: number) => ({
    id, floor, typology, area,
  });
  const base = { schemaVersion: 1, commonArea: null, pricePerSqm: null, budget: null } as const;

  it("refuse une surface négative, un niveau inexistant ou un identifiant en double", () => {
    const parse = (units: unknown[]) =>
      programSchema.safeParse({ ...base, floorCount: 1, units }).success;
    expect(parse([unit("a", 0, "T2", 45)])).toBe(true);
    expect(parse([unit("a", 0, "T2", -45)])).toBe(false);
    expect(parse([unit("a", 0, "T2", 0)])).toBe(false);
    expect(parse([unit("a", 1, "T2", 45)])).toBe(false);
    expect(parse([unit("a", 0, "T2", 45), unit("a", 0, "T2", 45)])).toBe(false);
    expect(parse([])).toBe(false);
  });

  it("signale un niveau vide, un déséquilibre et des surfaces inversées", () => {
    const program = programSchema.parse({
      ...base,
      floorCount: 3,
      units: [
        ...["a", "b", "c", "d"].map((id) => unit(id, 0, "T3", 50)),
        unit("e", 1, "T2", 60),
      ],
    });
    expect(checkProgram(computeMetrics(program)).map((w) => w.ruleId)).toEqual([
      "empty-floor",
      "unbalanced-floors",
      "typology-area-order",
    ]);
  });
});
