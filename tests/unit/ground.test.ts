import { describe, expect, it } from "vitest";
import { startFromSite, startWithProgram } from "@/domain/assistant";
import { conflictsIn, describeFound, goalsFrom, readBrief } from "@/domain/brief";
import { applyChange, placeProgram, studySite, workingAssumptions } from "@/domain/changes";
import { computeMetrics } from "@/domain/program";
import { programFromBrief, projectBriefSchema } from "@/domain/projects";
import { checkRequirements, measureProgram } from "@/domain/requirements";
import {
  addBuilding,
  distanceToSegment,
  insertVertex,
  insidePolygon,
  latitudeOfCommune,
  moveBuilding,
  moveVertex,
  nearestOnOutline,
  newSite,
  normalAngle,
  polygonArea,
  rectangle,
  rectangleSize,
  removeBuilding,
  removeVertex,
  setEdgeLength,
  setShare,
  siteSchema,
  startClearances,
  toggleStreet,
  type Site,
} from "@/domain/site";
import { joinLines } from "@/features/documents/plan-file";
import {
  INITIAL_BRIEF,
  otherRequirements,
  previewProgram,
  requirementsOf,
  siteOf,
  toBriefInput,
  validateBrief,
  withReading,
  type BriefFormState,
} from "@/features/project-creation/brief-form-state";
import { fitFrame } from "@/features/viewer3d/geometry";
import { groundOf } from "@/features/viewer3d/ground";

const plot = (width = 50, depth = 40): Site => newSite({ outline: rectangle(width, depth), assumedShape: true });
/** L'opération doit avoir réussi, et donner un terrain que le serveur accepte. */
const valid = (site: Site | null): Site => {
  expect(site && siteSchema.safeParse(site).success).toBe(true);
  return site!;
};

describe("dessiner le terrain", () => {
  it("déplace un sommet, et la forme n'est plus supposée", () => {
    const moved = valid(moveVertex(plot(), 0, { x: 10, y: 0 }));
    expect(polygonArea(moved.outline)).toBe(1800);
    expect(moved.assumedShape).toBe(false);
    // Des côtés qui se croisent : l'écran garde le terrain précédent.
    expect(moveVertex(plot(), 0, { x: 60, y: 20 })).toBeNull();
  });

  it("coupe un côté sans perdre la rue ni les accès", () => {
    const site: Site = { ...plot(), vehicleAccess: { edge: 2, at: 0.75 }, pedestrianAccess: { edge: 3, at: 0.2 } };
    const cut = valid(insertVertex(site, 2));
    expect(cut.outline).toHaveLength(5);
    expect(cut.streets).toEqual([2, 3]);
    expect(cut.vehicleAccess).toEqual({ edge: 3, at: 0.5 });
    expect(cut.pedestrianAccess).toEqual({ edge: 4, at: 0.2 });
    // Retirer le sommet ajouté rend le terrain de départ.
    const back = valid(removeVertex(cut, 3));
    expect(back.outline).toEqual(site.outline);
    expect(back.streets).toEqual([2]);
    expect(back.pedestrianAccess).toEqual({ edge: 3, at: 0.2 });
  });

  it("garde les rues au bon endroit quel que soit le sommet retiré", () => {
    const cut = valid(insertVertex(plot(), 0));
    for (let i = 0; i < cut.outline.length; i++) {
      const site = removeVertex(cut, i);
      if (site) expect(site.streets.every((e) => e < site.outline.length)).toBe(true);
    }
    expect(removeVertex({ ...plot(), outline: rectangle(50, 40).slice(0, 3) }, 0)).toBeNull();
  });

  it("donne à un côté sa longueur exacte : un rectangle reste un rectangle", () => {
    const wider = valid(setEdgeLength(plot(), 0, 62.5));
    expect(rectangleSize(wider.outline)).toEqual({ width: 62.5, depth: 40 });
    const bent = valid(moveVertex(plot(), 0, { x: 10, y: 5 }));
    expect(rectangleSize(bent.outline)).toBeNull();
    expect(setEdgeLength(plot(), 0, 0)).toBeNull();
  });

  it("trouve le point du contour le plus proche, pour y poser un accès", () => {
    expect(nearestOnOutline(plot(), { x: 12.5, y: 60 })).toEqual({ edge: 2, at: 0.75 });
    expect(toggleStreet(plot(), 0).streets).toEqual([0, 2]);
    expect(toggleStreet(plot(), 2).streets).toEqual([]);
    expect([370, -190, 180].map(normalAngle)).toEqual([10, 170, -180]);
  });

  it("ajoute, déplace et retire des bâtiments : leurs parts font toujours un tout", () => {
    const whole = (site: Site) => site.buildings.reduce((sum, b) => sum + b.share, 0);
    let site = plot(80, 80);
    for (let n = 2; n <= 6; n++) {
      site = valid(addBuilding(site, startClearances([])));
      expect(site.buildings).toHaveLength(n);
      expect(whole(site)).toBeCloseTo(1, 6);
    }
    expect(addBuilding(site, startClearances([]))).toBeNull();
    expect(whole(setShare(site, 1, 0.5))).toBeCloseTo(1, 6);
    expect(setShare(site, 1, 0.5).buildings[1].share).toBe(0.5);
    expect(whole(valid(removeBuilding(site, 0)))).toBeCloseTo(1, 6);
    const moved = moveBuilding(site, 0, { x: 12.3456, angle: 200 });
    expect(moved.buildings[0]).toMatchObject({ x: 12.35, angle: -160 });
    expect(moved.kind).toBe("custom");
    expect(removeBuilding(plot(), 0)).toBeNull();
  });

  it("connaît la latitude d'une commune, outre-mer et Corse compris", () => {
    expect(["59350", "2A004", "97411", null].map(latitudeOfCommune)).toEqual([50.6, 41.9, -21.1, null]);
  });
});

describe("maquette du terrain", () => {
  const rules = workingAssumptions([]);
  const base = { T1: 0, T2: 25, T3: 50, T4: 25, T5: 0 };
  const areas = { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 };
  const input = (site: Site, more = {}) =>
    projectBriefSchema.parse({ name: "Essai", city: "Lille", brief: "", floorCount: 1, mix: base, areas, commonArea: null, pricePerSqm: null, budget: null, site, requirements: rules, ...more });
  const start = startFromSite(programFromBrief(input(newSite({ outline: rectangle(48, 66), assumedShape: true }, rules), { toStudy: true })));
  if (!start.ok) throw new Error(start.message);

  it("ne pose aucun arbre sur un bâtiment, une place ou hors de la parcelle", () => {
    const { site, layout } = measureProgram(start.program);
    const ground = groundOf(start.program.site!, layout, site!);
    expect(ground.trees.length).toBeGreaterThan(0);
    for (const tree of ground.trees) {
      const p = { x: tree.x, y: tree.z };
      expect(insidePolygon(start.program.site!.outline, p)).toBe(true);
      for (const { points, width } of site!.lanes) points.slice(1).forEach((b, i) => expect(distanceToSegment(p, points[i], b)).toBeGreaterThan(width / 2));
    }
    // Une rue reste sur le socle de la maquette.
    const { plate, roads } = ground;
    for (const road of roads) expect(Math.abs(road.position[0] - plate.x) + road.size[0] / 2).toBeLessThanOrEqual(plate.width / 2 + 0.01);
  });

  it("cadre toute la boîte, quel que soit le côté regardé", () => {
    for (const direction of [[1, 0.8, 1], [-1, 0.6, 0.4], [0, 0.1, 1]] as [number, number, number][]) {
      const { distance, offset } = fitFrame([30, 6, 40], direction, 32, 1.6);
      expect(distance).toBeGreaterThan(40);
      expect(offset.every(Number.isFinite)).toBe(true);
    }
  });

  it("crée un projet à partir du seul terrain : ce qui est annoncé est ce qui est créé", () => {
    const [entry] = start.welcome;
    const text = entry.kind === "message" ? entry.text : "";
    expect(text).toContain(`${start.program.units.length} logements`);
    expect(checkRequirements(measureProgram(start.program)).filter((c) => c.state === "broken")).toEqual([]);
    expect(start.drafts.length).toBeGreaterThan(0);
    for (const { name, request } of start.drafts) {
      const result = applyChange(start.program, request!);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const line = text.split("\n").find((l) => l.startsWith(name))!;
      expect(line).toContain(` ${result.program.units.length} logements`);
      expect(checkRequirements(measureProgram(result.program)).filter((c) => c.state === "broken")).toEqual([]);
    }
  });

  it("pose un programme connu sans y toucher, ou dit que rien ne convient", () => {
    const known = (T3: number, floorCount: number) => programFromBrief(input(newSite({ outline: rectangle(48, 66), assumedShape: false }, rules), { mix: { ...base, T2: 0, T4: 4, T3 }, floorCount }));
    const program = known(20, 3);
    const placed = placeProgram(program)!;
    expect(computeMetrics(placed.program).byTypology).toEqual(computeMetrics(program).byTypology);
    expect(placed.program.floorCount).toBe(3);
    expect(checkRequirements(measureProgram(placed.program)).filter((c) => c.state === "broken")).toEqual([]);
    // Plus de niveaux que la règle : l'application ne « corrige » pas le programme, elle le dit.
    expect(placeProgram(known(20, 6))).toBeNull();
    const tooMany = startWithProgram(known(120, 4));
    expect(tooMany.program.units).toHaveLength(124);
    expect(tooMany.welcome[0]).toMatchObject({ text: expect.stringContaining("Je n'ai pas trouvé d'implantation") });
    expect(startWithProgram({ ...program, site: null })).toMatchObject({ drafts: [], welcome: [] });
  });

  it("dit pourquoi un terrain trop petit ne permet rien", () => {
    const small = programFromBrief(input(newSite({ outline: rectangle(8, 9), assumedShape: false }, rules), { toStudy: true }));
    expect(startFromSite(small)).toMatchObject({ ok: false, message: expect.stringContaining("Aucune implantation") });
    expect(studySite(small, 3).options).toEqual([]);
  });

  it("refuse une étude sans terrain ou sans répartition", () => {
    const parse = (more: object) => projectBriefSchema.safeParse({ name: "Essai", city: "Lille", floorCount: 1, mix: base, areas, toStudy: true, brief: "", commonArea: null, pricePerSqm: null, budget: null, ...more });
    expect(parse({}).success).toBe(false);
    const site = plot();
    expect(parse({ site }).success).toBe(true);
    expect(parse({ site, mix: { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0 } }).success).toBe(false);
  });
});

describe("texte d'un PDF", () => {
  const line = (text: string, y: number, height = 10) => ({ text, endsLine: true, y, height });
  it("recolle les lignes d'une phrase et les mots coupés, et sépare les paragraphes", () => {
    expect(joinLines([line("Il est exigé une place de station-", 700), line("nement par logement.", 688), line("Autre sujet.", 640)])).toBe(
      "Il est exigé une place de stationnement par logement.\n\nAutre sujet.",
    );
  });

  it("ne se trompe pas de position quand le PDF glisse des morceaux vides entre les lignes", () => {
    const empty = (y: number) => ({ text: "", endsLine: true, y, height: 0 });
    const text = joinLines([
      { ...line("Article 4 : limites", 640, 14), endsLine: false }, empty(620),
      line("Le retrait ne peut être inférieur à 4", 620), { ...line("mètres.", 608), endsLine: false }, empty(580),
      { ...line("Article 5", 580, 14), endsLine: false },
    ]);
    expect(text).toBe("Article 4 : limites :\nLe retrait ne peut être inférieur à 4\nmètres.\n\nArticle 5");
  });

  it("garde le titre d'un article avec sa phrase : il dit de quoi l'on parle", () => {
    const text = joinLines([line("Implantation par rapport aux voies", 700, 14), line("Les constructions doivent être implantées à 5 mètres au moins.", 680)]);
    const { readings } = readBrief(text, { source: { kind: "document" } });
    expect(readings.map((r) => describeFound(r.found))).toEqual(["Retrait par rapport à la rue : au moins 5 m"]);
  });
});

describe("du brief au formulaire de création", () => {
  const TEXT = "Résidence à Lille, terrain de 40 m sur 62 m, rue au sud. 10 T2 et 20 T3 en R+3, T3 de 63 m². Hauteur maximale 13 m, 30 % d'espaces verts, 1 place par logement. Budget 6 000 000 €. Les arbres doivent être conservés.";
  const reading = readBrief(TEXT, { source: { kind: "brief" } });
  const all = { readings: new Set(reading.readings.map((_, i) => i)), notes: new Set(reading.unread.map((_, i) => i)) };
  const filled = withReading({ ...INITIAL_BRIEF, name: "Essai" }, reading, all, { kind: "brief", label: "Brief de départ" });

  it("remplit les cases avec ce qui est écrit", () => {
    expect(filled).toMatchObject({ city: "Lille", floorCount: "4", mix: { T2: "10", T3: "20" }, areas: { T3: "63" }, land: { width: "40", depth: "62", street: "180" }, rules: { height: "13", green_share: "30", parking_per_unit: "1" } });
    expect(filled.shares).toMatchObject({ T1: "0", T2: "33", T3: "67" });
    expect(validateBrief(filled)).toEqual({});
  });

  it("garde chaque consigne avec sa phrase, jusque dans le programme créé", () => {
    const parsed = projectBriefSchema.parse(toBriefInput(filled));
    const program = programFromBrief(parsed);
    expect(program.units).toHaveLength(30);
    expect(program.site?.north).toBe(0);
    const height = program.requirements.find((r) => r.subject === "height")!;
    expect(height).toMatchObject({ max: 13, level: "required", source: { kind: "brief", label: "Brief de départ", quote: expect.stringContaining("Hauteur maximale 13 m") } });
    expect(program.requirements.find((r) => r.subject === "units")).toMatchObject({ min: 30, max: 30, level: "wish" });
    expect(program.requirements.some((r) => r.subject === "note" && r.text.includes("arbres"))).toBe(true);
  });

  it("sans nombre de logements par type, un terrain lance l'étude, avec les parts demandées", () => {
    const text = "Terrain de 2 500 m² à Lille. 30 % de T2, 50 % de T3 et 20 % de T4. Retrait de 5 m sur rue et de 4 m en limite.";
    const read = readBrief(text, { source: { kind: "brief" } });
    const state = withReading(INITIAL_BRIEF, read, { readings: new Set(read.readings.map((_, i) => i)), notes: new Set() }, { kind: "brief", label: "Brief de départ" });
    expect(state).toMatchObject({ toStudy: true, shares: { T1: "0", T2: "30", T3: "50", T4: "20", T5: "0" }, rules: { street_setback: "5", boundary_setback: "4" } });
    expect(filled.toStudy).toBe(false);
  });

  it("une case corrigée à la main n'a plus la source du texte, une case vidée retire la consigne", () => {
    const edited: BriefFormState = { ...filled, rules: { ...filled.rules, height: "15", green_share: "" } };
    const rules = requirementsOf(edited);
    expect(rules.find((r) => r.subject === "height")).toMatchObject({ max: 15, source: { kind: "user", quote: "" } });
    expect(rules.some((r) => r.subject === "green_share")).toBe(false);
    expect(otherRequirements(edited).every((r) => r.subject !== "height")).toBe(true);
  });

  it("dit quelle case du terrain ou des règles est à corriger", () => {
    const land = (change: Partial<BriefFormState["land"]>) => validateBrief({ ...filled, land: { ...INITIAL_BRIEF.land, ...change } });
    expect(land({ area: "abc" })).toMatchObject({ "land.area": "Indiquez un nombre." });
    expect(land({ width: "40" })).toMatchObject({ "land.depth": expect.stringContaining("profondeur") });
    expect(land({ area: "12" })).toMatchObject({ "land.area": expect.stringContaining("50 m²") });
    expect(validateBrief({ ...filled, rules: { ...filled.rules, floors: "2,5" } })).toMatchObject({ "rules.floors": "Indiquez un nombre entier." });
    expect(validateBrief({ ...filled, toStudy: true, land: INITIAL_BRIEF.land })).toMatchObject({ "land.area": expect.stringContaining("surface") });
    expect(siteOf({ ...filled, land: { ...INITIAL_BRIEF.land, area: "abc" } })).toBeNull();
  });

  it("ajoute les hypothèses seulement pour une étude, et seulement si on le veut", () => {
    const assumed = (state: BriefFormState) => toBriefInput(state).requirements.filter((r) => r.source.kind === "assumption").length;
    expect(assumed(filled)).toBe(0);
    expect(assumed({ ...filled, toStudy: true })).toBeGreaterThan(0);
    expect(assumed({ ...filled, toStudy: true, completes: false })).toBe(0);
    expect(previewProgram({ ...filled, toStudy: true })).toBeNull();
  });

  it("peut garder les chiffres saisis comme objectifs, sans écraser une règle", () => {
    const typed: BriefFormState = { ...INITIAL_BRIEF, name: "a", city: "b", mix: { ...INITIAL_BRIEF.mix, T3: "12" }, rules: { ...INITIAL_BRIEF.rules, floors: "5" }, keepsGoals: true };
    const goals = requirementsOf(typed);
    expect(goals.map((r) => [r.subject, r.typology, r.min, r.max, r.level])).toEqual([
      ["units", null, 12, 12, "wish"],
      ["typology_units", "T3", 12, 12, "wish"],
      ["floors", null, null, 5, "required"],
    ]);
    expect(projectBriefSchema.safeParse(toBriefInput(typed)).success).toBe(true);
    expect(requirementsOf({ ...typed, keepsGoals: false })).toHaveLength(1);
  });

  it("repère deux valeurs pour une même règle, et laisse l'utilisateur choisir", () => {
    const { readings } = readBrief("Zone UA : hauteur maximale 12 m. Zone UB : hauteur maximale 18 m. 30 % d'espaces verts.", { source: { kind: "document" } });
    expect(conflictsIn(readings)).toEqual(new Set([0, 1]));
    expect(goalsFrom({ kind: "price", value: 3000 }, { kind: "brief", label: "", quote: "", page: null, date: null })).toEqual([]);
  });
});
