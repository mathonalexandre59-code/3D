import { describe, expect, it } from "vitest";
import {
  applyChange,
  changeRequestSchema,
  comparePrograms,
  describeChange,
  type ChangeRequest,
  type Operation,
} from "@/domain/changes";
import {
  TYPOLOGIES,
  buildProgram,
  byTypology,
  computeMetrics,
  programSchema,
  type ByTypology,
  type Program,
} from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId, randomSpec, seededRandom } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());
const mix = (changes: Partial<ByTypology<number>>): Operation => ({
  action: "update_typology_distribution",
  changes: { ...byTypology(() => 0), ...changes },
});
const request = (operations: Operation[], preserveTotalUnits = false): ChangeRequest => ({
  operations,
  preserveTotalUnits,
});
function accept(program: Program, change: ChangeRequest) {
  const result = applyChange(program, change);
  if (!result.ok) throw new Error(result.message);
  return { ...result, metrics: computeMetrics(result.program) };
}
function refusal(program: Program, change: ChangeRequest) {
  const result = applyChange(program, change);
  return result.ok ? null : result.code;
}
const counts = (program: Program) => {
  const metrics = computeMetrics(program);
  return TYPOLOGIES.map((t) => metrics.byTypology[t].count);
};

describe("test de démonstration : 5 T2 remplacés par 5 T3 sur trois niveaux", () => {
  const change = request([mix({ T2: -5, T3: 5 }), { action: "redistribute_floors" }], true);
  const { program, metrics } = accept(horizon, change);

  it("donne 5 T2, 25 T3, 10 T4 et toujours 40 logements", () => {
    expect(counts(program)).toEqual([0, 5, 25, 10, 0]);
    expect(metrics.totalUnits).toBe(40);
  });
  it("recalcule les surfaces : 5 × 47 + 25 × 65 + 10 × 82", () => {
    expect(metrics.habitableArea).toBe(2680);
    expect(metrics.averageUnitArea).toBe(67);
  });
  it("répartit les logements sur les trois niveaux", () => {
    expect(metrics.byFloor.map((f) => f.unitCount)).toEqual([13, 14, 13]);
    for (const t of TYPOLOGIES) {
      const perFloor = metrics.byFloor.map((f) => f.counts[t]);
      expect(Math.max(...perFloor) - Math.min(...perFloor)).toBeLessThanOrEqual(1);
    }
  });
  it("résume les changements", () => {
    expect(describeChange(horizon, program)).toBe("5 T2 en moins, 5 T3 en plus");
    const changed = comparePrograms(horizon, program).filter((r) => r.before !== r.after);
    expect(changed.map((r) => [r.key, r.before, r.after])).toEqual([
      ["T2", 10, 5],
      ["T3", 20, 25],
      ["area", 2590, 2680],
      ["average", 64.75, 67],
    ]);
  });
  it("ne touche pas au programme de départ et garde l'identité des logements", () => {
    expect(counts(horizon)).toEqual([0, 10, 20, 10, 0]);
    expect(program.units.map((u) => u.id).sort()).toEqual(horizon.units.map((u) => u.id).sort());
  });
});

describe("modifications", () => {
  it("n'intervient que sur les logements concernés quand on ne demande pas de nouvelle répartition", () => {
    const { program } = accept(horizon, request([mix({ T2: -2, T3: 2 })]));
    const before = new Map(horizon.units.map((u) => [u.id, JSON.stringify(u)]));
    expect(program.units.filter((u) => before.get(u.id) !== JSON.stringify(u))).toHaveLength(2);
  });

  it("ajoute 3 T4 à la surface des T4 existants", () => {
    const { program, metrics, notes } = accept(horizon, request([mix({ T4: 3 })]));
    expect(counts(program)).toEqual([0, 10, 20, 13, 0]);
    expect(metrics.byTypology.T4.averageArea).toBe(82);
    expect(metrics.byFloor.map((f) => f.unitCount)).toEqual([14, 15, 14]);
    expect(notes).toEqual([]);
  });

  it("signale la surface supposée d'une typologie nouvelle", () => {
    const { metrics, notes } = accept(horizon, request([mix({ T5: 1 })]));
    expect(metrics.byTypology.T5.averageArea).toBe(95);
    expect(notes[0]).toContain("hypothèse");
  });

  it("fixe ou ajuste la surface d'une typologie", () => {
    const set = accept(horizon, request([{ action: "set_typology_area", typology: "T2", area: 45 }]));
    expect(set.metrics.byTypology.T2.averageArea).toBe(45);
    expect(set.metrics.habitableArea).toBe(2570);
    expect(describeChange(horizon, set.program)).toBe("T2 de 47 m² à 45 m²");

    const adjust = (delta: number, unit: "m2" | "percent") =>
      accept(horizon, request([{ action: "adjust_typology_area", typology: "T3", delta, unit }])).metrics
        .byTypology.T3.averageArea;
    expect(adjust(-3, "m2")).toBe(62);
    expect(adjust(10, "percent")).toBe(71.5);
  });

  it("prévient avant d'uniformiser des surfaces différentes", () => {
    const units = horizon.units.map((u, i) => (i === 0 ? { ...u, area: 40 } : u));
    const { notes } = accept({ ...horizon, units }, request([{ action: "set_typology_area", typology: "T2", area: 45 }]));
    expect(notes[0]).toContain("surfaces différentes, de 40 m² à 47 m²");
  });

  it("change le nombre de niveaux en conservant les logements", () => {
    const { program, metrics } = accept(horizon, request([{ action: "set_floor_count", floorCount: 4 }]));
    expect(metrics.byFloor.map((f) => f.unitCount)).toEqual([10, 10, 10, 10]);
    expect(counts(program)).toEqual([0, 10, 20, 10, 0]);
  });

  it("retient puis applique la contrainte de total", () => {
    const { program } = accept(horizon, request([{ action: "lock_total_units", totalUnits: 40 }]));
    expect(program.lockedTotalUnits).toBe(40);
    expect(describeChange(horizon, program)).toBe("Total fixé à 40 logements");
    expect(refusal(program, request([mix({ T4: 3 })]))).toBe("total_locked");
    expect(counts(accept(program, request([mix({ T2: -3, T4: 3 })])).program)).toEqual([0, 7, 20, 13, 0]);
    const free = request([{ action: "lock_total_units", totalUnits: null }, mix({ T4: 3 })]);
    expect(accept(program, free).metrics.totalUnits).toBe(43);
  });

  it("lit encore les programmes enregistrés avant l'ajout de la contrainte", () => {
    const { lockedTotalUnits: _, ...old } = horizon;
    expect(programSchema.parse(old)).toEqual(horizon);
  });
});

describe("refus expliqués", () => {
  it.each([
    ["retirer plus que l'existant", request([mix({ T2: -11 })]), "not_enough_units"],
    ["retirer un type absent", request([mix({ T5: -1 })]), "not_enough_units"],
    ["changer le total en voulant le conserver", request([mix({ T4: 3 })], true), "total_changed"],
    ["fixer un total différent", request([{ action: "lock_total_units", totalUnits: 50 }]), "total_locked"],
    ["vider le programme", request([mix({ T2: -10, T3: -20, T4: -10 })]), "limit"],
    ["dépasser 600 logements", request([mix({ T2: 561 })]), "limit"],
    ["avoir plus de niveaux que de logements", request([mix({ T3: -20 }), { action: "set_floor_count", floorCount: 21 }]), "limit"],
    ["modifier la surface d'un type absent", request([{ action: "set_typology_area", typology: "T1", area: 30 }]), "missing_typology"],
    ["réduire une surface à rien", request([{ action: "adjust_typology_area", typology: "T2", delta: -47, unit: "m2" }]), "limit"],
    ["ne rien changer", request([{ action: "set_typology_area", typology: "T2", area: 47 }]), "no_change"],
    ["répartir ce qui l'est déjà", request([{ action: "redistribute_floors" }]), "no_change"],
  ] as const)("%s", (_, change, code) => {
    expect(refusal(horizon, change)).toBe(code);
  });

  it("rejette une instruction mal formée", () => {
    const parse = (value: unknown) => changeRequestSchema.safeParse(value).success;
    expect(parse(request([mix({ T2: -5, T3: 5 })]))).toBe(true);
    expect(parse(request([]))).toBe(false);
    expect(parse(request([mix({ T2: 1.5 })]))).toBe(false);
    expect(parse({ operations: [{ action: "drop_everything" }], preserveTotalUnits: false })).toBe(false);
    expect(parse({ operations: [{ action: "set_typology_area", typology: "T9", area: 45 }], preserveTotalUnits: false })).toBe(false);
  });
});

it("reste cohérent sur 500 modifications tirées au hasard", () => {
  const random = seededRandom(7);
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  let applied = 0;
  for (let i = 0; i < 500; i++) {
    const before = buildProgram(randomSpec(random, 15), counterId());
    const changes = byTypology(() => int(-4, 4));
    const operations: Operation[] = [{ action: "update_typology_distribution", changes }];
    if (random() < 0.3) operations.push({ action: "redistribute_floors" });
    if (random() < 0.3) operations.push({ action: "set_floor_count", floorCount: int(1, 10) });
    const snapshot = JSON.stringify(before);
    const result = applyChange(before, { operations, preserveTotalUnits: false });
    expect(JSON.stringify(before)).toBe(snapshot);
    if (!result.ok) continue;
    applied++;
    programSchema.parse(result.program);
    const [from, to] = [counts(before), counts(result.program)];
    expect(to).toEqual(TYPOLOGIES.map((t, k) => from[k] + changes[t]));
    // Aucun logement inutilement recréé.
    const kept = result.program.units.filter((u) => before.units.some((b) => b.id === u.id)).length;
    expect(kept).toBe(Math.min(before.units.length, result.program.units.length));
  }
  expect(applied).toBeGreaterThan(200);
});
