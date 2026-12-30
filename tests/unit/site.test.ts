import { describe, expect, it } from "vitest";
import { layoutBuilding } from "@/domain/building";
import { applyChange, buildOption, compareAll, describeChange, settleBuildings, studySite, workingAssumptions, type Operation } from "@/domain/changes";
import { buildProgram, byTypology, computeMetrics, DEFAULT_AREAS, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { INSIDE, checkRequirements, measureProgram, type Requirement, type Subject } from "@/domain/requirements";
import {
  assumedOutline,
  latitudeOf,
  measureSite,
  newSite,
  northFromStreet,
  outlineProblem,
  polygonArea,
  rectangle,
  siteSchema,
  sunlightOf,
  sunPosition,
  SUN_DAYS,
  type Site,
} from "@/domain/site";

const counter = () => {
  let n = 0;
  return () => `u${++n}`;
};
const rule = (subject: Subject, min: number | null, max: number | null, level: Requirement["level"] = "required"): Requirement => ({
  id: subject, subject, typology: null, min, max, text: "", level, source: { kind: "user", label: "", quote: "", page: null, date: null },
});
const RULES = [
  rule("floors", null, 4),
  rule("street_setback", 5, null),
  rule("boundary_setback", 4, null),
  rule("building_gap", 8, null),
  rule("green_share", 30, null),
  rule("parking_per_unit", 1, null),
];
const programOn = (site: Site | null, requirements: Requirement[] = [], mix = { T1: 0, T2: 6, T3: 6, T4: 4, T5: 0 }, floorCount = 4): Program => ({
  ...buildProgram({ floorCount, mix, areas: DEFAULT_AREAS }, counter()), site, requirements,
});
const plot = (width: number, depth: number, more: Partial<Site> = {}) => newSite({ outline: rectangle(width, depth), assumedShape: false, ...more }, RULES);
const apply = (program: Program, ...operations: Operation[]) => applyChange(program, { operations, preserveTotalUnits: false });
/** Le programme obtenu, ou l'échec du test avec le message du moteur. */
const applied = (program: Program, ...operations: Operation[]): Program => {
  const result = apply(program, ...operations);
  if (!result.ok) throw new Error(result.message);
  return result.program;
};

describe("forme du terrain", () => {
  it("mesure la surface et refuse un contour inutilisable", () => {
    expect(polygonArea(rectangle(50, 40))).toBe(2000);
    expect(outlineProblem(rectangle(50, 40))).toBeNull();
    expect(outlineProblem([{ x: 0, y: 0 }, { x: 40, y: 40 }, { x: 40, y: 0 }, { x: 0, y: 40 }])).toContain("se croisent");
    expect(outlineProblem(rectangle(5, 5))).toContain("50 m²");
    expect(siteSchema.safeParse({ ...plot(50, 40), streets: [7] }).success).toBe(false);
  });

  it("suppose un rectangle de la surface donnée, et le dit", () => {
    for (const area of [300, 2500, 7321]) expect(polygonArea(assumedOutline(area))).toBeCloseTo(area, 0);
  });

  it("déduit le nord du côté de la rue", () => {
    const site = plot(50, 40);
    // La rue est en bas du plan : au sud, le nord est en haut.
    expect(northFromStreet(site, 180)).toBe(0);
    expect(northFromStreet(site, 90)).toBe(90);
    expect(northFromStreet(site, 0)).toBe(180);
  });
});

describe("bâtiments sur le terrain", () => {
  it("ne change rien à un projet sans terrain", () => {
    const program = programFromBrief(HORIZON_BRIEF, counter());
    const layout = layoutBuilding(program);
    expect(layout.buildings).toMatchObject([{ x: 0, z: 0, angle: 0 }]);
    expect(measureProgram(program).site).toBeNull();
  });

  it("partage les logements entre les bâtiments sans en perdre un seul", () => {
    const site = { ...plot(80, 60), buildings: [{ x: 25, y: 45, angle: 0, share: 0.6 }, { x: 40, y: 15, angle: 0, share: 0.4 }] };
    const program = programOn(site, [], { T1: 0, T2: 10, T3: 20, T4: 10, T5: 0 });
    const layout = layoutBuilding(program);
    expect(layout.buildings).toHaveLength(2);
    expect(new Set(layout.units.map((u) => u.unitId)).size).toBe(40);
    expect(new Set(layout.cages.map((c) => c.name)).size).toBe(layout.cages.length);
    const [first, second] = layout.buildings.map((b) => layout.units.filter((u) => u.building === b.index).length);
    expect(first).toBeGreaterThan(second);
  });
});

describe("mesures", () => {
  const site = plot(60, 60, { north: 0, latitude: 50.6 });
  const program = programOn(site, RULES);
  const measure = measureProgram(program).site!;

  it("mesure l'emprise, les retraits et les places réellement posées", () => {
    expect(measure.area).toBe(3600);
    expect(measure.toStreet!).toBeGreaterThanOrEqual(5 - 0.011);
    expect(measure.toBoundary!).toBeGreaterThanOrEqual(4 - 0.011);
    expect(measure.overhang).toBe(0);
    expect(measure.spaces).toBe(16);
    expect(measure.bays.reduce((n, b) => n + b.spaces, 0)).toBe(16);
    expect(measure.reachable).toBe(true);
    // Rien ne se superpose : le bâti, les voitures et le vert tiennent dans le terrain.
    expect(measure.footprint + measure.green + 16 * 2.5 * 5).toBeLessThan(measure.area);
  });

  it("n'annonce pas de place qui ne tient pas", () => {
    const small = programOn(newSite({ outline: rectangle(34, 22), assumedShape: false }, []), [rule("parking_per_unit", 2, null)]);
    const { spaces, spacesNeeded } = measureProgram(small).site!;
    expect(spacesNeeded).toBe(32);
    expect(spaces).toBeLessThan(spacesNeeded);
    expect(checkRequirements(measureProgram(small)).find((c) => c.requirement.subject === "parking_per_unit")!.state).toBe("broken");
  });

  it("mesure le dépassement d'un bâtiment hors du terrain", () => {
    const out = { ...site, buildings: [{ ...site.buildings[0], x: 0 }] };
    const measured = measureSite(program, out, layoutBuilding({ ...program, site: out }));
    expect(measured.overhang).toBeGreaterThan(5);
    const [inside] = checkRequirements(measureProgram({ ...program, site: out }));
    expect(inside).toMatchObject({ requirement: INSIDE, state: "broken" });
  });

  it("place le soleil au bon endroit", () => {
    // À midi solaire, le soleil est au sud ; sa hauteur est 90° − latitude + déclinaison.
    const summer = sunPosition(50.6, SUN_DAYS.summer.day, 12);
    const winter = sunPosition(50.6, SUN_DAYS.winter.day, 12);
    expect(summer.azimuth).toBeCloseTo(180, 0);
    expect(summer.altitude).toBeCloseTo(90 - 50.6 + 23.4, 0);
    expect(winter.altitude).toBeCloseTo(90 - 50.6 - 23.4, 0);
    expect(sunPosition(50.6, SUN_DAYS.winter.day, 8).azimuth).toBeLessThan(180);
    expect(latitudeOf("59")).toBeCloseTo(50.5, 0);
    expect(latitudeOf("99")).toBeNull();
  });

  it("ne mesure pas le soleil sans orientation", () => {
    const layout = layoutBuilding(program);
    expect(sunlightOf({ north: null, latitude: 50 }, layout)).toBeNull();
    const sun = sunlightOf(site, layout)!;
    expect(sun.average).toBeGreaterThan(0);
    expect(sun.average).toBeLessThan(8.5);
  });
});

describe("étude de faisabilité", () => {
  const base = programOn(plot(60, 60, { north: 0, latitude: 50.6 }), RULES);
  const study = studySite(base, 3);

  it("propose des solutions différentes qui respectent toutes les consignes", () => {
    expect(study.options).toHaveLength(3);
    expect(new Set(study.options.map((o) => o.kind)).size).toBe(3);
    for (const option of study.options) {
      const program = applied(base, buildOption(option));
      expect(program.units).toHaveLength(option.totalUnits);
      const measured = measureProgram(program);
      expect(checkRequirements(measured).filter((c) => c.state === "broken")).toEqual([]);
      // Ce qui est annoncé est ce que l'on obtient, après passage par le serveur.
      expect(measured.site!.spaces).toBe(option.measure.spaces);
      expect(measured.site!.green).toBeCloseTo(option.measure.green, 2);
      expect(measured.layout.cages).toHaveLength(option.cages);
      expect(describeChange(base, program)).toContain("mplantation");
    }
  });

  it("garde les proportions du programme et atteint l'objectif sans le dépasser", () => {
    const wanted = studySite({ ...base, requirements: [...RULES, rule("units", 20, 20, "wish")] }, 3);
    expect(wanted.options.map((o) => o.totalUnits)).toEqual([20, 20, 20]);
    const { byTypology: now } = computeMetrics(applied(base, buildOption(wanted.options[0])));
    expect(byTypology((t) => now[t].count)).toEqual({ T1: 0, T2: 8, T3: 7, T4: 5, T5: 0 });
  });

  it("ne donne que des avantages et des inconvénients mesurés", () => {
    const most = [...study.options].sort((a, b) => b.totalUnits - a.totalUnits)[0];
    for (const o of study.options) for (const text of [...o.pros, ...o.cons]) expect(text).toMatch(/\d/);
    const claimed = study.options.filter((o) => o.pros.some((p) => p.startsWith("Le plus de logements")));
    for (const o of claimed) expect(o.totalUnits).toBe(most.totalUnits);
  });

  it("dit pourquoi rien ne tient", () => {
    const { options, notes } = studySite(programOn(newSite({ outline: rectangle(12, 12), assumedShape: false }), RULES));
    expect(options).toEqual([]);
    expect(notes[0]).toContain("Aucune implantation");
  });

  it("complète les règles manquantes par des hypothèses, jamais bloquantes", () => {
    const assumed = workingAssumptions([rule("height", null, 12), rule("green_share", 40, null)]);
    expect(assumed.map((r) => r.subject)).toEqual(["street_setback", "boundary_setback", "building_gap", "parking_per_unit"]);
    expect(assumed.every((r) => r.level === "wish" && r.source.kind === "assumption")).toBe(true);
  });

  it("s'adapte à un terrain qui n'est pas rectangulaire", () => {
    const outline = [{ x: 0, y: 0 }, { x: 70, y: 10 }, { x: 62, y: 60 }, { x: 5, y: 48 }];
    const irregular = programOn(newSite({ outline, assumedShape: false }, RULES), RULES);
    const { options } = studySite(irregular, 3);
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) expect(checkRequirements(measureProgram(applied(irregular, buildOption(o)))).filter((c) => c.state === "broken")).toEqual([]);
  });
});

describe("modifications après l'étude", () => {
  const base = programOn(plot(60, 60, { north: 0 }), RULES);
  const start = applied(base, buildOption(studySite(base, 1).options[0]));

  it("refuse ce qui enfreint une consigne à respecter, en citant la règle", () => {
    const result = apply(start, { action: "set_floor_count", floorCount: 6 });
    expect(result).toMatchObject({ ok: false, code: "requirement" });
    expect(!result.ok && result.message).toContain("4 niveaux (R+3) au plus");
  });

  it("accepte la même demande si la règle n'est qu'un souhait, en signalant l'écart", () => {
    const wish = { ...start, requirements: start.requirements.map((r) => (r.subject === "floors" ? { ...r, level: "wish" as const } : r)) };
    const result = apply(wish, { action: "set_floor_count", floorCount: 5 });
    expect(result.ok && result.notes.some((n) => n.startsWith("Écart avec un souhait"))).toBe(true);
  });

  it("recale un bâtiment qui s'allonge et mord sur un retrait", () => {
    const mix = { T1: 0, T2: 4, T3: 8, T4: 4, T5: 0 };
    const [{ width }] = layoutBuilding(programOn(null, [], mix)).buildings;
    // Juste à quatre mètres de la limite de gauche : le moindre allongement la franchit.
    const x = width / 2 + 4;
    const site: Site = { ...plot(60, 60), buildings: [{ x, y: 40, angle: 0, share: 1 }] };
    const program = programOn(site, [rule("boundary_setback", 4, null)], mix);
    const before = measureProgram(program);
    expect(before.site!.toBoundary!).toBeGreaterThanOrEqual(4);
    const next = applied(program, { action: "update_typology_distribution", changes: { T1: 0, T2: 0, T3: 0, T4: 4, T5: 0 } });
    expect(next.site!.buildings[0].x).toBeGreaterThan(x);
    expect(measureProgram(next).site!.toBoundary!).toBeGreaterThanOrEqual(4 - 0.011);
    expect(settleBuildings(next, layoutBuilding(next))).toEqual(next.site!.buildings);
  });

  it("laisse changer les règles librement, et dit ce qui ne va plus", () => {
    const result = apply(start, { action: "set_requirements", requirements: [...start.requirements, rule("height", null, 6)] });
    expect(result.ok && result.notes.join(" ")).toContain("Hauteur des bâtiments");
  });

  it("n'autorise plus une modification qui aggrave un écart existant, mais accepte celle qui le réduit", () => {
    const strict = { ...start, requirements: [...start.requirements, rule("units", null, 10)] };
    expect(apply(strict, { action: "update_typology_distribution", changes: { T1: 0, T2: 1, T3: 0, T4: 0, T5: 0 } })).toMatchObject({ ok: false, code: "requirement" });
    expect(apply(strict, { action: "update_typology_distribution", changes: { T1: 0, T2: -1, T3: 0, T4: 0, T5: 0 } }).ok).toBe(true);
  });

  it("compare les scénarios sur le terrain", () => {
    const other = applied(base, buildOption(studySite(base, 2).options[1]));
    const rows = compareAll([start, other]);
    for (const key of ["footprint", "green", "spaces", "sun"]) expect(rows.some((r) => r.key === key)).toBe(true);
    expect(compareAll([programOn(null)]).some((r) => r.key === "footprint")).toBe(false);
  });

  it("refuse une implantation sans terrain", () => {
    expect(apply(programOn(null), { action: "build_on_site", kind: "street", floorCount: 2, totalUnits: 8, buildings: [{ x: 0, y: 0, angle: 0, share: 1 }] }).ok).toBe(false);
  });
});
