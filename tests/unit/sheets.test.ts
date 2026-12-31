import { describe, expect, it } from "vitest";
import { exportRequested } from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { applyChange, placeProgram, workingAssumptions, type ChangeRequest } from "@/domain/changes";
import { interiorOf, itemArea, overlaps, roomsOf } from "@/domain/interior";
import { computeMetrics, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { DRAWING, PAGE, SCALES, WIDE, barLength, facingOf, fileName, floorPages, floorPlans, floorsLabel, labelSpot, largestRoom, obstaclesOf, onPaper, projectSheets, scaleFor, unitExamples, unitSheet } from "@/domain/sheets";
import { newSite, rectangle } from "@/domain/site";
import { counterId } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());
const layout = layoutBuilding(horizon);
const change = (program: Program, ...operations: ChangeRequest["operations"]): Program => {
  const result = applyChange(program, { operations, preserveTotalUnits: false });
  if (!result.ok) throw new Error(result.message);
  return result.program;
};
/** Le même programme, sur un terrain de 90 × 70 m. */
function onSite(north: number | null = 0) {
  const site = { ...newSite({ outline: rectangle(90, 70), assumedShape: false }), north };
  const program = placeProgram({ ...horizon, site, requirements: workingAssumptions([], counterId()) })!.program;
  return { program, layout: layoutBuilding(program) };
}

describe("l'échelle d'une planche", () => {
  it("prend la plus grande échelle courante où le dessin tient", () => {
    expect(scaleFor({ width: 9, height: 7 }, { width: 190, height: 149 })).toBe(50);
    expect(scaleFor({ width: 9.6, height: 7 }, { width: 190, height: 149 })).toBe(75);
    for (const size of [{ width: 84, height: 21 }, { width: 30, height: 62 }, { width: 240, height: 180 }]) {
      const scale = scaleFor(size, DRAWING);
      expect(onPaper(size.width, scale)).toBeLessThanOrEqual(DRAWING.width);
      expect(onPaper(size.height, scale)).toBeLessThanOrEqual(DRAWING.height);
    }
  });
  it("mesure sur le papier ce que dit l'échelle", () => {
    // Un mètre au 1:100 fait un centimètre.
    expect(onPaper(1, 100)).toBe(10);
    expect(onPaper(20, 1000)).toBe(20);
  });
  it("garde la règle à une longueur ronde et lisible", () => {
    for (const scale of SCALES) {
      const drawn = onPaper(barLength(scale), scale);
      expect(drawn, `1:${scale}`).toBeGreaterThanOrEqual(12);
      expect(drawn, `1:${scale}`).toBeLessThanOrEqual(60);
    }
  });
  it("laisse le dessin dans la page", () => {
    expect(PAGE.margin + DRAWING.width).toBeLessThan(PAGE.width);
    expect(PAGE.margin * 2 + WIDE.width).toBeLessThanOrEqual(PAGE.width);
    expect(PAGE.top + WIDE.height + PAGE.bottom).toBeLessThanOrEqual(PAGE.height);
  });
});

describe("les plans des niveaux", () => {
  const plans = floorPlans(horizon, layout);

  it("montre chaque logement une fois, et chaque niveau une fois", () => {
    for (const part of new Set(plans.map((p) => p.part)))
      expect(plans.filter((p) => p.part === part).flatMap((p) => p.floors).sort()).toEqual(Array.from({ length: horizon.floorCount }, (_, i) => i));
    expect(plans.reduce((sum, p) => sum + p.units.length * p.floors.length, 0)).toBe(horizon.units.length);
    expect(plans.reduce((sum, p) => sum + p.area * p.floors.length, 0)).toBeCloseTo(computeMetrics(horizon).habitableArea, 6);
  });
  it("ne réunit que des niveaux identiques, jamais le rez-de-chaussée", () => {
    const same = programFromBrief({ ...HORIZON_BRIEF, mix: { T1: 0, T2: 8, T3: 8, T4: 0, T5: 0 }, floorCount: 4 }, counterId());
    const grouped = floorPlans(same, layoutBuilding(same));
    expect(grouped[0].floors).toEqual([0]);
    expect(grouped.length).toBeLessThan(4);
    for (const plan of grouped.filter((p) => p.floors.length > 1)) expect(plan.floors).not.toContain(0);
  });
  it("sépare un niveau dont un logement est aménagé autrement", () => {
    const same = programFromBrief({ ...HORIZON_BRIEF, mix: { T1: 0, T2: 8, T3: 8, T4: 0, T5: 0 }, floorCount: 4 }, counterId());
    const before = layoutBuilding(same);
    const unit = before.units.find((u) => u.floor === 2)!;
    const plan = interiorOf(same, unit.unitId, before)!.plan;
    const arranged = change(same, { action: "set_unit_plan", unitIds: [unit.unitId], plan: { ...plan, items: plan.items.slice(1) } });
    const plans = floorPlans(arranged, layoutBuilding(arranged));
    expect(plans.find((p) => p.floors.includes(2))!.floors).toEqual([2]);
  });
  it("met tous les plans à la même échelle, sans en couper ni en oublier", () => {
    const { scale, pages } = floorPages(plans);
    expect(pages.flat()).toEqual(plans);
    for (const page of pages) {
      expect(page.reduce((sum, p) => sum + onPaper(p.frame.depth, scale), 0)).toBeLessThanOrEqual(WIDE.height);
      for (const plan of page) expect(onPaper(plan.frame.width, scale)).toBeLessThanOrEqual(WIDE.width);
    }
  });
  it("coupe un bâtiment trop long entre deux cages d'escalier, sans oublier un logement", () => {
    const long = programFromBrief({ ...HORIZON_BRIEF, floorCount: 6, mix: { T1: 30, T2: 60, T3: 60, T4: 30, T5: 12 } }, counterId());
    const plans = floorPlans(long, layoutBuilding(long));
    expect(new Set(plans.map((p) => p.part)).size).toBeGreaterThan(1);
    expect(plans.every((p) => p.part?.startsWith("cage"))).toBe(true);
    expect(plans.reduce((sum, p) => sum + p.units.length * p.floors.length, 0)).toBe(long.units.length);
    expect(floorPages(plans).scale).toBeLessThanOrEqual(200);
    expect(floorPlans(horizon, layout).every((p) => p.part === null)).toBe(layout.cages.length === 1);
  });
  it("nomme les niveaux en clair", () => {
    expect(floorsLabel([0])).toBe("RDC");
    expect(floorsLabel([1, 2])).toBe("R+1 et R+2");
    expect(floorsLabel([1, 2, 3])).toBe("R+1 à R+3");
    expect(floorsLabel([1, 3, 4])).toBe("R+1, R+3 et R+4");
  });
});

describe("les logements du document", () => {
  it("donne un exemple par type, avec tous les logements qui partagent son plan", () => {
    const examples = unitExamples(horizon, layout);
    expect(examples.map((e) => e.typology)).toEqual(["T2", "T3", "T4"]);
    const labels = examples.flatMap((e) => e.labels);
    expect(new Set(labels).size).toBe(horizon.units.length);
    expect(examples.every((e) => !e.isArranged)).toBe(true);
    for (const e of examples) expect(layout.units.find((u) => u.unitId === e.unitId)!.label).toBe(e.labels[0]);
  });
  it("ajoute les logements aménagés pour le projet", () => {
    const unit = layout.units.find((u) => u.typology === "T3")!;
    const plan = interiorOf(horizon, unit.unitId, layout)!.plan;
    const arranged = change(horizon, { action: "set_unit_plan", unitIds: [unit.unitId], plan: { ...plan, items: plan.items.slice(1) } });
    const examples = unitExamples(arranged, layoutBuilding(arranged));
    expect(examples.filter((e) => e.typology === "T3")).toHaveLength(2);
    expect(examples.find((e) => e.isArranged)).toMatchObject({ unitId: unit.unitId, labels: [unit.label] });
  });
  it("prépare la page d'un seul logement", () => {
    const unit = layout.units[3];
    expect(unitSheet(horizon, layout, unit.unitId)!.example).toMatchObject({ unitId: unit.unitId, labels: expect.arrayContaining([unit.label]) });
    expect(unitSheet(horizon, layout, "inconnu")).toBeNull();
  });
  it("écrit le nom d'une pièce dans la pièce, sans recouvrir un meuble quand il y a la place", () => {
    for (const { unitId } of unitExamples(horizon, layout)) {
      const { shell, plan } = interiorOf(horizon, unitId, layout)!;
      const rooms = roomsOf(plan, shell);
      const box = { width: 0.9, height: 0.5 };
      for (const room of rooms) {
        const spot = labelSpot(room, obstaclesOf(plan, shell), box);
        if (!spot) continue;
        expect(room.cells.some((c) => spot.x >= c.x0 && spot.x <= c.x1 && spot.y >= c.y0 && spot.y <= c.y1), room.name).toBe(true);
      }
      const main = largestRoom(rooms);
      const { x, y } = labelSpot(main, obstaclesOf(plan, shell), box)!;
      const area = { x0: x - 0.45, x1: x + 0.45, y0: y - 0.25, y1: y + 0.25 };
      expect(plan.items.filter((i) => i.type !== "rug" && overlaps(itemArea(i), area, 0.001))).toEqual([]);
    }
  });
  it("renonce à écrire dans une pièce trop petite", () => {
    const cell = { x0: 0, y0: 0, x1: 0.8, y1: 1 };
    expect(labelSpot({ cells: [cell], bounds: cell, center: { x: 0.4, y: 0.5 } }, [], { width: 1, height: 0.5 })).toBeNull();
  });
});

describe("l'orientation du séjour", () => {
  it("se déduit du nord indiqué", () => {
    const { program, layout } = onSite(0);
    const facings = new Set(layout.units.map((u) => facingOf(program.site, layout, u)));
    expect(facings.size).toBe(2);
    const opposite: Record<string, string> = { "au nord": "au sud", "au sud": "au nord", "à l'est": "à l'ouest", "à l'ouest": "à l'est", "au nord-est": "au sud-ouest", "au sud-ouest": "au nord-est", "au nord-ouest": "au sud-est", "au sud-est": "au nord-ouest" };
    const [a, b] = [...facings] as string[];
    expect(opposite[a]).toBe(b);
  });
  it("n'est pas donnée sans nord ni sans terrain", () => {
    const { program, layout: placed } = onSite(null);
    expect(facingOf(program.site, placed, placed.units[0])).toBeNull();
    expect(facingOf(null, layout, layout.units[0])).toBeNull();
  });
});

describe("le document d'un projet", () => {
  it("n'a pas de page « Terrain » sans terrain", () => {
    expect(projectSheets(horizon, layout).map((s) => s.kind)).not.toContain("site");
    const placed = onSite();
    expect(projectSheets(placed.program, placed.layout).map((s) => s.kind).slice(0, 2)).toEqual(["summary", "site"]);
  });
  it("retire les parties décochées, jamais la présentation", () => {
    const { program, layout } = onSite();
    expect(projectSheets(program, layout, new Set(["site", "floors", "units"])).map((s) => s.kind)).toEqual(["summary"]);
    expect(projectSheets(program, layout, new Set(["floors"])).some((s) => s.kind === "floors")).toBe(false);
  });
  it("donne un nom de fichier que tous les ordinateurs acceptent", () => {
    expect(fileName(["Résidence des Lilas", "logement A102"])).toBe("Résidence des Lilas, logement A102.pdf");
    expect(fileName(['Îlot 3/4 : "phase 1"?'])).toBe("Îlot 3 4 phase 1.pdf");
    expect(fileName(["x".repeat(300)]).length).toBeLessThan(130);
  });
});

describe("demander l'export en une phrase", () => {
  it.each([
    ["Exporte le plan", null, null],
    ["Exporte le plan en PDF", null, null],
    ["Exporter en PDF le projet", "project", null],
    ["Télécharge le PDF", null, null],
    ["Peux-tu envoyer le plan au client ?", null, null],
    ["Je veux envoyer le plan à mon client par mail", null, null],
    ["Prépare un PDF pour le client", null, null],
    ["Exporte tout le projet", "project", null],
    ["Exporte le logement A102", "unit", "A102"],
    ["Télécharge le plan du logement A102 en PDF, s'il te plaît.", "unit", "A102"],
    ["Imprime les plans des niveaux", "project", null],
  ])("comprend « %s »", (text, scope, label) => {
    expect(exportRequested(text)).toEqual({ scope, label });
  });
  it.each([
    "Fais un plan plus grand",
    "Crée un projet",
    "Ajoute deux T3",
    "Exporte le plan et supprime le T4",
    "Importe un plan",
    "Envoie-moi le prix au m²",
    "Télécharge le règlement du PLU",
    "Le client veut un plan avec trois chambres",
    "Exporte le plan sans la cuisine",
  ])("laisse « %s » aux autres règles", (text) => {
    expect(exportRequested(text)).toBeNull();
  });
});
