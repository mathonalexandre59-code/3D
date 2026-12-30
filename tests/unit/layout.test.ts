import { describe, expect, it } from "vitest";
import { GEOMETRY, layoutBuilding, type BuildingLayout, type Rect } from "@/domain/building";
import { buildProgram, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId, randomSpec, seededRandom } from "./helpers";

const EPS = 0.02;
const overlap = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 - EPS &&
  Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 - EPS;
const inside = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) + a.width / 2 <= b.width / 2 + EPS &&
  Math.abs(a.z - b.z) + a.depth / 2 <= b.depth / 2 + EPS;

function expectConsistent(program: Program, layout: BuildingLayout) {
  // Chaque logement du programme apparaît une fois, et une seule, avec ses vraies données.
  expect(layout.units.map((u) => u.unitId).sort()).toEqual(program.units.map((u) => u.id).sort());
  const byId = new Map(program.units.map((u) => [u.id, u]));
  for (const placed of layout.units) {
    const { floor, typology, area } = byId.get(placed.unitId)!;
    expect(placed).toMatchObject({ floor, typology, area });
  }
  expect(new Set(layout.units.map((u) => u.label)).size).toBe(layout.units.length);

  // Aucun volume ne se chevauche ni ne sort de l'emprise de sa cage.
  for (let floor = 0; floor < layout.floorCount; floor++) {
    for (const cage of layout.cages) {
      if (floor >= cage.levels) continue;
      const boxes: Rect[] = [
        cage.core,
        ...layout.units.filter((u) => u.floor === floor && u.cage === cage.name),
        ...layout.commons.filter((v) => v.floor === floor && v.cage === cage.name),
      ];
      boxes.forEach((box, i) => {
        expect(box.width).toBeGreaterThan(0);
        expect(inside(box, cage.footprint)).toBe(true);
        for (const other of boxes.slice(i + 1)) expect(overlap(box, other)).toBe(false);
      });
      // Les volumes remplissent exactement l'emprise : pas de trou dans la maquette.
      const filled = boxes.reduce((sum, b) => sum + b.width * b.depth, 0);
      expect(filled).toBeCloseTo(cage.footprint.width * cage.footprint.depth, 0);
    }
  }
}

describe("volumétrie", () => {
  const program = programFromBrief(HORIZON_BRIEF, counterId());
  const layout = layoutBuilding(program);

  it("représente fidèlement la Résidence Horizon", () => {
    expectConsistent(program, layout);
    expect(layout.cages.map((c) => c.name)).toEqual(["A", "B"]);
    expect(layout.cages.every((c) => c.levels === 3)).toBe(true);
    expect(layout.units.map((u) => u.label)).toContain("A101");
  });

  it("déforme peu les logements de la Résidence Horizon", () => {
    for (const unit of layout.units) {
      expect(unit.widthFactor).toBeGreaterThan(0.9);
      expect(unit.widthFactor).toBeLessThanOrEqual(GEOMETRY.maxStretch);
    }
  });

  it("change quand le programme change, et seulement dans ce cas", () => {
    expect(layoutBuilding(program)).toEqual(layout);
    const variant = programFromBrief(
      { ...HORIZON_BRIEF, mix: { T1: 0, T2: 5, T3: 25, T4: 10, T5: 0 } },
      counterId(),
    );
    const typologies = layoutBuilding(variant).units.map((u) => u.typology);
    expect(typologies.filter((t) => t === "T2")).toHaveLength(5);
    expect(typologies.filter((t) => t === "T3")).toHaveLength(25);
  });

  it("gère les cas limites", () => {
    const areas = HORIZON_BRIEF.areas;
    const cases = [
      { floorCount: 1, mix: { T1: 0, T2: 0, T3: 0, T4: 0, T5: 1 } },
      { floorCount: 5, mix: { T1: 5, T2: 0, T3: 0, T4: 0, T5: 0 } },
      { floorCount: 2, mix: { T1: 2, T2: 0, T3: 0, T4: 0, T5: 1 } },
      { floorCount: 1, mix: { T1: 1, T2: 1, T3: 0, T4: 0, T5: 0 } },
      { floorCount: 10, mix: { T1: 60, T2: 60, T3: 60, T4: 60, T5: 60 } },
    ];
    for (const spec of cases) {
      const p = buildProgram({ ...spec, areas }, counterId());
      expectConsistent(p, layoutBuilding(p));
    }
  });

  it("reste cohérente sur 60 programmes tirés au hasard", () => {
    const random = seededRandom(7);
    for (let i = 0; i < 60; i++) {
      const p = buildProgram(randomSpec(random, 20), counterId());
      expectConsistent(p, layoutBuilding(p));
    }
  });
});
