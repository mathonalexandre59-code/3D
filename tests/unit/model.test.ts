import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { layoutBuilding } from "@/domain/building";
import { programFromBrief, HORIZON_BRIEF } from "@/domain/projects";
import { buildProgram } from "@/domain/program";
import { floorDetails, siteOf, type Box } from "@/features/viewer3d/geometry";
import { MATTER_IMAGES } from "@/features/viewer3d/matter/matters";
import { randomSpec, seededRandom } from "./helpers";

/** Le décor est inventé, donc il doit rester un décor : jamais sur le bâtiment, ni devant une entrée. */
describe("décor de la maquette", () => {
  const random = seededRandom(5);
  const layouts = [layoutBuilding(programFromBrief(HORIZON_BRIEF)), ...Array.from({ length: 60 }, () => layoutBuilding(buildProgram(randomSpec(random))))];

  it("le socle contient le bâtiment, et les arbres restent dessus sans toucher les façades", () => {
    for (const layout of layouts) {
      const { plate, trees, people } = siteOf(layout);
      const inside = (x: number, z: number) =>
        Math.abs(x - plate.x) <= plate.width / 2 && Math.abs(z - plate.z) <= plate.depth / 2;
      for (const { footprint: f } of layout.cages) {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) expect(inside(f.x + (sx * f.width) / 2, f.z + (sz * f.depth) / 2)).toBe(true);
        for (const { x, z } of trees) {
          expect(Math.abs(x - f.x) > f.width / 2 + 1.5 || Math.abs(z - f.z) > f.depth / 2 + 1.5).toBe(true);
        }
      }
      for (const { x, z } of [...trees, ...people]) expect(inside(x, z)).toBe(true);
    }
  });

  it("aucune haie ne barre une entrée", () => {
    for (const layout of layouts) {
      const { hedges } = siteOf(layout);
      for (const { core } of layout.cages) {
        const door = core.z + core.depth / 2;
        for (const { position: [x, , z], size: [w] } of hedges) {
          if (z > door) expect(Math.abs(x - core.x)).toBeGreaterThan(w / 2 + 1);
        }
      }
    }
  });

  it("la même maquette donne toujours le même dessin", () => {
    const [layout] = layouts;
    expect(siteOf(layout)).toEqual(siteOf(layout));
    expect(floorDetails(layout, 1)).toEqual(floorDetails(layout, 1));
  });
});

describe("façades de la maquette", () => {
  const random = seededRandom(8);
  const layouts = [layoutBuilding(programFromBrief(HORIZON_BRIEF)), ...Array.from({ length: 30 }, () => layoutBuilding(buildProgram(randomSpec(random))))];
  const covers = (a: Box, b: Box) => a.position.every((at, i) => Math.abs(at - b.position[i]) < (a.size[i] + b.size[i]) / 2 - 0.001);

  it("aucun mur ne passe devant une vitre", () => {
    for (const layout of layouts) {
      for (let floor = 0; floor < layout.floorCount; floor++) {
        const { walls, glazing } = floorDetails(layout, floor);
        expect(glazing.length).toBeGreaterThan(0);
        for (const pane of glazing) expect(walls.find((wall) => covers(wall, pane))).toBeUndefined();
      }
    }
  });

  it("les murs, les fenêtres et les portes-fenêtres viennent des logements du programme", () => {
    for (const layout of layouts) {
      for (let floor = 0; floor < layout.floorCount; floor++) {
        const ids = new Set(layout.units.filter((u) => u.floor === floor).map((u) => u.unitId));
        const walled = new Set(floorDetails(layout, floor).walls.flatMap(({ unitId }) => unitId ?? []));
        expect(walled).toEqual(ids);
      }
    }
  });

  it("chaque matière a ses images", () => {
    for (const file of MATTER_IMAGES) expect(existsSync(`public/${file}`), file).toBe(true);
  });
});
