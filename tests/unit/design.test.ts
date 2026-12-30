import { describe, expect, it } from "vitest";
import { layoutBuilding } from "@/domain/building";
import { applyChange, describeChange, type ChangeRequest } from "@/domain/changes";
import {
  analyse,
  compareAreas,
  costOf,
  DEFAULT_DESIGN,
  designSettingsSchema,
  inventoryOf,
  newBlocking,
  proposeVariants,
  removedSpans,
  RULE_IDS,
  RULES,
  scanProgram,
  worksBetween,
  type DesignSettings,
  type Dwelling,
  type Goal,
  type Rule,
} from "@/domain/design";
import {
  addDoor,
  addFixture,
  fitPlan,
  interiorOf,
  isBearing,
  itemArea,
  itemsIn,
  joinRooms,
  moveFixture,
  moveWall,
  overlaps,
  planProblem,
  removeFixture,
  removeWallAt,
  roomsOf,
  sectionsBetween,
  setWallNature,
  spanOf,
  updateFixture,
  wallLock,
  wallRange,
  type Interior,
} from "@/domain/interior";
import { computeMetrics, programSchema, type Program, type Typology } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const program = programFromBrief(HORIZON_BRIEF, counterId());
const layout = layoutBuilding(program);
/** Le programme de démonstration n'a ni T1 ni T5 : un second programme contient tous les types. */
const every = programFromBrief({ ...HORIZON_BRIEF, mix: { T1: 4, T2: 8, T3: 8, T4: 8, T5: 4 } }, counterId());
function dwelling(typology: Typology, from: Program = program): Dwelling {
  const own = layoutBuilding(from);
  const { shell, plan } = interiorOf(from, own.units.find((u) => u.typology === typology)!.unitId, own)!;
  return { shell, plan };
}
const named = (d: Dwelling, name: string) => roomsOf(d.plan, d.shell).find((r) => r.name === name)!;
/** Le mur qui sépare deux pièces. */
const wallBetween = (d: Dwelling, a: string, b: string) => {
  const rooms = roomsOf(d.plan, d.shell);
  const [from, to] = [a, b].map((name) => rooms.find((r) => r.name === name)!);
  return sectionsBetween(d.plan, rooms, from, to)[0].wallId;
};
const design = (rules: DesignSettings["rules"], prices = DEFAULT_DESIGN.prices): DesignSettings => ({ rules, prices });
const rulesOf = (d: Dwelling, settings = DEFAULT_DESIGN, before: Dwelling | null = null) => analyse(d, settings, before).map((f) => `${f.level}:${f.rule}`);

const T3 = dwelling("T3");
const WALL = wallBetween(T3, "Chambre 1", "Chambre 2");

describe("murs porteurs, poteaux et gaines", () => {
  it("rien n'est porteur ni certain tant que personne ne l'a indiqué", () => {
    expect(T3.plan.walls.some(isBearing)).toBe(false);
    expect(T3.plan.walls.every((w) => w.certainty === undefined)).toBe(true);
    expect(T3.plan.fixtures).toEqual([]);
    const groups = inventoryOf(T3, roomsOf(T3.plan, T3.shell));
    const group = (id: string) => groups.find((g) => g.id === id)!.elements;
    expect(group("bearing")).toEqual([expect.objectContaining({ absent: true, origin: "missing" })]);
    expect(group("shafts")[0]).toMatchObject({ absent: true });
    expect(group("partitions").every((e) => e.origin === "assumed")).toBe(true);
    // Les murs du bâtiment : l'application ne sait pas s'ils portent, et le dit.
    expect(group("outer").every((e) => e.origin === "missing")).toBe(true);
    expect(group("commons").find((e) => e.id === "lift")).toMatchObject({ origin: "missing" });
  });
  it("un mur porteur ne bouge pas, ne disparaît pas, et garde sa nature", () => {
    const plan = setWallNature(T3.plan, T3.shell, WALL, "bearing");
    const wall = plan.walls.find((w) => w.id === WALL)!;
    expect(wall).toMatchObject({ role: "bearing", certainty: "declared" });
    const { line, from } = spanOf(wall);
    expect(wallLock(plan, WALL)).toBe("bearing");
    expect(wallRange(plan, T3.shell, WALL)).toEqual([line, line]);
    expect(spanOf(moveWall(plan, T3.shell, WALL, line + 0.4).walls.find((w) => w.id === WALL)!).line).toBe(line);
    expect(removeWallAt(plan, WALL, from + 0.1)).toBe(plan);
    expect(joinRooms(plan, T3.shell, named(T3, "Chambre 1").id, named(T3, "Chambre 2").id)).toBeNull();
    // Le logement change de dimensions : la nature du mur suit.
    expect(fitPlan(plan, { ...T3.shell, width: T3.shell.width + 0.5 }).walls.find((w) => w.id === WALL)).toMatchObject({ role: "bearing", certainty: "declared" });
    // Plus épais, il repousse les meubles qui le touchaient.
    for (const item of plan.items) expect(overlaps(itemArea(item), { x0: line - 0.09, x1: line + 0.09, y0: from, y1: spanOf(wall).to }, 0.01), item.type).toBe(false);
  });
  it("un poteau et une gaine se posent, se règlent et restent dans le logement", () => {
    const added = addFixture(T3.plan, T3.shell, "shaft", { x: -3, y: 2 })!;
    const fixture = () => added.plan.fixtures[0];
    expect(fixture()).toMatchObject({ kind: "shaft", certainty: "declared", x: 0.3 });
    const larger = updateFixture(added.plan, T3.shell, added.fixtureId, { width: 1, certainty: "confirmed" });
    expect(larger.fixtures[0]).toMatchObject({ width: 1, certainty: "confirmed", x: 0.5 });
    expect(planProblem(larger)).toBeNull();
    expect(moveFixture(larger, T3.shell, added.fixtureId, { x: 99, y: 99 }).fixtures[0].x).toBeCloseTo(T3.shell.width - 0.5);
    expect(planProblem({ ...larger, fixtures: [{ ...larger.fixtures[0], x: 99 }] })).not.toBeNull();
  });
});

describe("moteur de contraintes", () => {
  it("chaque règle a un niveau, et un seuil tiré d'un texte cite ce texte", () => {
    for (const id of RULE_IDS) {
      const rule: Rule = RULES[id];
      expect(rule.help, id).not.toBe("");
      if (rule.source) expect(rule.source.url, id).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\//);
    }
  });
  it("aucun plan de départ n'est bloqué, et rien n'est annoncé conforme", () => {
    for (const unit of layout.units) {
      const { shell, plan } = interiorOf(program, unit.unitId, layout)!;
      const findings = analyse({ shell, plan }, DEFAULT_DESIGN);
      expect(findings.filter((f) => f.level === "blocking"), unit.label).toEqual([]);
      for (const f of findings) expect(f.message).not.toMatch(/conforme|aux normes/i);
    }
  });
  it("signale les pièces trop petites, avec le seuil du projet", () => {
    const small = design({ bedroom: { value: 10 } });
    const messages = analyse(T3, small).filter((f) => f.rule === "bedroom").map((f) => f.message);
    expect(messages).toEqual(["« Chambre 1 » mesure 9,4 m², moins que les 10 m² fixés pour ce projet."]);
    expect(rulesOf(T3, design({ bedroom: { value: 10, level: "blocking" } }))).toContain("blocking:bedroom");
    expect(rulesOf(T3, design({ bedroom: { value: 10, level: "off" } })).some((r) => r.endsWith("bedroom"))).toBe(false);
  });
  it("mesure la distance entre une pièce d'eau et la gaine la plus proche, seulement si une gaine est renseignée", () => {
    expect(rulesOf(T3)).not.toContain("warning:wet-distance");
    const far = { ...T3, plan: addFixture(T3.plan, T3.shell, "shaft", { x: T3.shell.width - 0.3, y: 0.3 })!.plan };
    expect(analyse(far, DEFAULT_DESIGN).filter((f) => f.rule === "wet-distance").length).toBeGreaterThan(0);
    const bath = named(T3, "Salle de bains").center;
    const near = { ...T3, plan: addFixture(T3.plan, T3.shell, "shaft", bath)!.plan };
    expect(analyse(near, DEFAULT_DESIGN).some((f) => f.rule === "wet-distance" && f.message.includes("Salle de bains"))).toBe(false);
  });
  it("une porte dans un mur porteur demande une étude", () => {
    const bearing = { ...T3, plan: setWallNature(T3.plan, T3.shell, WALL, "bearing") };
    const { from, to } = spanOf(bearing.plan.walls.find((w) => w.id === WALL)!);
    const door = addDoor(bearing.plan, WALL, (from + to) / 2)!;
    expect(rulesOf({ ...T3, plan: door.plan }, DEFAULT_DESIGN, bearing)).toContain("warning:bearing-opening");
  });
  it("supprimer un mur porteur ou une gaine confirmée bloque ; corriger une saisie avertit seulement", () => {
    const shaft = addFixture(setWallNature(T3.plan, T3.shell, WALL, "bearing"), T3.shell, "shaft", { x: 0.3, y: 5 })!;
    const before = { ...T3, plan: shaft.plan };
    const without = { ...T3, plan: { ...shaft.plan, walls: shaft.plan.walls.filter((w) => w.id !== WALL), doors: shaft.plan.doors.filter((d) => d.wallId !== WALL) } };
    expect(newBlocking(before, without, DEFAULT_DESIGN).map((f) => f.rule)).toEqual(["bearing-wall"]);
    const gone = { ...T3, plan: removeFixture(shaft.plan, shaft.fixtureId) };
    expect(newBlocking(before, gone, DEFAULT_DESIGN)).toEqual([]);
    expect(rulesOf(gone, DEFAULT_DESIGN, before)).toContain("warning:shaft");
    const sure = { ...T3, plan: updateFixture(shaft.plan, T3.shell, shaft.fixtureId, { certainty: "confirmed" }) };
    expect(newBlocking(sure, gone, DEFAULT_DESIGN).map((f) => f.rule)).toEqual(["shaft"]);
    // Le mur devient une cloison : c'est un choix explicite, signalé et non bloqué.
    const corrected = { ...T3, plan: setWallNature(before.plan, T3.shell, WALL, "partition") };
    expect(newBlocking(before, corrected, DEFAULT_DESIGN)).toEqual([]);
    expect(rulesOf(corrected, DEFAULT_DESIGN, before)).toContain("info:wall-nature");
  });
});

describe("travaux et coûts", () => {
  const moved = { ...T3, plan: moveWall(T3.plan, T3.shell, WALL, spanOf(T3.plan.walls.find((w) => w.id === WALL)!).line + 0.3) };
  it("compte les mètres créés et déposés", () => {
    const works = worksBetween(T3.plan, moved.plan);
    const length = spanOf(T3.plan.walls.find((w) => w.id === WALL)!);
    expect(works).toMatchObject({ built: Math.round((length.to - length.from) * 100) / 100, removed: Math.round((length.to - length.from) * 100) / 100, unconfirmed: 1 });
    expect(removedSpans(T3.plan, moved.plan)).toEqual([expect.objectContaining({ line: length.line })]);
    expect(worksBetween(T3.plan, { ...T3.plan, items: [] })).toMatchObject({ built: 0, removed: 0, doorsAdded: 0 });
  });
  it("aucun coût sans les prix de l'utilisateur", () => {
    const works = { built: 4, removed: 2, doorsAdded: 1, doorsRemoved: 0, unconfirmed: 0 };
    expect(costOf(works, DEFAULT_DESIGN.prices)).toBeNull();
    expect(costOf(works, { partition: 100, removal: 50, door: null })).toBeNull();
    expect(costOf(works, { partition: 100, removal: 50, door: 400 })).toBe(900);
    expect(analyse(moved, DEFAULT_DESIGN, T3).find((f) => f.rule === "works")!.message).toContain("Donnez vos prix");
  });
});

describe("variantes", () => {
  const goals: Goal[] = [
    { kind: "optimise" },
    { kind: "optimise", focus: "living" },
    { kind: "optimise", focus: "bedrooms" },
    { kind: "optimise", focus: "storage" },
    { kind: "optimise", focus: "circulation" },
    { kind: "kitchen" },
    { kind: "bathroom" },
    { kind: "corridor" },
  ];
  it.each(["T1", "T2", "T3", "T4", "T5"] as const)("%s : des plans valables, jamais bloqués, chacun avec un avantage mesuré", (typology) => {
    const current = dwelling(typology, every);
    const conversions = (["T1", "T2", "T3", "T4", "T5"] as const).filter((t) => t !== typology).map((t): Goal => ({ kind: "convert", typology: t }));
    for (const goal of [...goals, ...conversions]) {
      const variants = proposeVariants(current, goal, DEFAULT_DESIGN);
      expect(variants.length).toBeLessThanOrEqual(4);
      expect(new Set(variants.map((v) => v.title)).size).toBe(variants.length);
      for (const v of variants) {
        const label = `${typology} ${JSON.stringify(goal)} ${v.title}`;
        expect(planProblem(v.plan), label).toBeNull();
        expect(newBlocking(current, v, DEFAULT_DESIGN), label).toEqual([]);
        expect(v.pros.length, label).toBeGreaterThan(0);
        expect([...v.pros, ...v.cons, ...v.notes].join(" "), label).not.toMatch(/NaN|Infinity|∞|undefined|conforme/);
        expect(v.shell.typology, label).toBe(goal.kind === "convert" ? goal.typology : typology);
        // La surface du logement ne change pas : seule sa répartition change.
        expect(roomsOf(v.plan, v.shell).reduce((sum, r) => sum + r.area, 0), label).toBeCloseTo(current.shell.area, 1);
        const bedrooms = roomsOf(v.plan, v.shell).filter((r) => r.kind === "bedroom").length;
        if (goal.kind === "convert") expect(bedrooms, label).toBe(Number(goal.typology[1]) - 1);
      }
    }
  });
  it("tient compte de l'objectif demandé", () => {
    const area = (d: Dwelling, kind: string) => roomsOf(d.plan, d.shell).filter((r) => r.kind === kind).reduce((sum, r) => sum + r.area, 0);
    const T2 = dwelling("T2");
    const [living] = proposeVariants(T2, { kind: "optimise", focus: "living" }, DEFAULT_DESIGN);
    expect(area(living, "living")).toBeGreaterThan(area(T2, "living") + 0.9);
    const [wide] = proposeVariants(T3, { kind: "corridor" }, DEFAULT_DESIGN);
    expect(wide.pros[0]).toMatch(/^Couloir plus large : 1,\d+ m, au lieu de 1,03 m$/);
    const [shower] = proposeVariants(T3, { kind: "bathroom" }, DEFAULT_DESIGN);
    expect(itemsIn(shower.plan, named(shower, "Salle de bains")).map((i) => i.type)).toContain("shower");
  });
  it("ne déplace jamais un mur porteur, un poteau ni une gaine", () => {
    let plan = setWallNature(T3.plan, T3.shell, WALL, "bearing");
    plan = addFixture(plan, T3.shell, "column", { x: 0.15, y: 0.15 })!.plan;
    const current = { ...T3, plan };
    for (const goal of goals) {
      for (const v of proposeVariants(current, goal, DEFAULT_DESIGN)) {
        expect(v.plan.walls.find((w) => w.id === WALL), v.title).toEqual(plan.walls.find((w) => w.id === WALL));
        expect(v.plan.fixtures, v.title).toEqual(plan.fixtures);
      }
    }
    for (const v of proposeVariants(current, { kind: "convert", typology: "T2" }, DEFAULT_DESIGN)) {
      expect(v.plan.fixtures, v.title).toEqual(plan.fixtures);
      expect(v.plan.walls.some(isBearing), v.title).toBe(true);
    }
  });
  it("respecte les règles du projet", () => {
    // Avec des chambres d'au moins 9 m² obligatoires, un T2 de 47 m² ne peut pas devenir un T3.
    const strict = design({ bedroom: { level: "blocking" } });
    expect(proposeVariants(dwelling("T2"), { kind: "convert", typology: "T3" }, strict)).toEqual([]);
  });
  it("un logement vide reste vide", () => {
    const empty = { ...T3, plan: { ...T3.plan, items: [] } };
    for (const v of proposeVariants(empty, { kind: "optimise" }, DEFAULT_DESIGN)) expect(v.plan.items, v.title).toEqual([]);
  });
  it("met les surfaces avant et après côte à côte", () => {
    const [big] = proposeVariants(T3, { kind: "convert", typology: "T2" }, DEFAULT_DESIGN);
    const rows = compareAreas(T3, big);
    expect(rows.find((r) => r.label === "Chambre 2")).toMatchObject({ after: null });
    expect(rows[0]).toMatchObject({ label: "Séjour avec cuisine", before: 28 });
    expect(rows[0].after!).toBeGreaterThan(30);
  });
});

describe("dans le programme", () => {
  const save = (from: Program, unitIds: string[], plan: Interior | null, type: { typology?: Typology; envelope?: Typology } = {}) =>
    applyChange(from, { operations: [{ action: "set_unit_plan", unitIds, plan, ...type }], preserveTotalUnits: false });

  it("un ancien programme, sans règles ni gaines, reste lisible", () => {
    const { design: _, ...old } = JSON.parse(JSON.stringify(program)) as Program;
    expect(programSchema.parse(old).design).toEqual(DEFAULT_DESIGN);
    const { fixtures: __, ...plan } = JSON.parse(JSON.stringify(T3.plan)) as Interior;
    const saved = programSchema.parse({ ...old, plans: [{ unitIds: [T3.shell.unitId], plan }] });
    expect(saved.plans[0].plan.fixtures).toEqual([]);
  });
  it("transforme un T2 en T3 sans toucher aux autres logements", () => {
    const T2 = dwelling("T2");
    const [variant] = proposeVariants(T2, { kind: "convert", typology: "T3" }, DEFAULT_DESIGN);
    const result = save(program, [T2.shell.unitId], variant.plan, { typology: "T3", envelope: variant.shell.envelope });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const [before, after] = [computeMetrics(program), computeMetrics(result.program)];
    expect(after.byTypology.T2.count).toBe(before.byTypology.T2.count - 1);
    expect(after.byTypology.T3.count).toBe(before.byTypology.T3.count + 1);
    expect(after.totalUnits).toBe(before.totalUnits);
    expect(after.habitableArea).toBeCloseTo(before.habitableArea);
    const next = layoutBuilding(result.program);
    const converted = next.units.find((u) => u.unitId === T2.shell.unitId)!;
    expect(converted).toMatchObject({ typology: "T3", area: T2.shell.area });
    expect(describeChange(program, result.program)).toContain(`${T2.shell.label} : T2 transformé en T3`);
    // Ce qui s'ouvre ensuite est bien ce qui a été enregistré.
    const { shell, plan } = interiorOf(result.program, T2.shell.unitId, next)!;
    expect(roomsOf(plan, shell).filter((r) => r.kind === "bedroom")).toHaveLength(2);
    expect(shell.envelope).toBe(variant.shell.envelope);
  });
  it("le serveur refuse un plan bloqué, même si le navigateur l'envoie", () => {
    const bearing = setWallNature(T3.plan, T3.shell, WALL, "bearing", "confirmed");
    const first = save(program, [T3.shell.unitId], bearing);
    if (!first.ok) throw new Error(JSON.stringify(first));
    const { [WALL]: __, ...rest } = Object.fromEntries(bearing.walls.map((w) => [w.id, w]));
    const without = { ...bearing, walls: Object.values(rest), doors: bearing.doors.filter((d) => d.wallId !== WALL) };
    expect(save(first.program, [T3.shell.unitId], without)).toMatchObject({ ok: false, code: "blocked" });
    // La règle devient un avertissement : c'est le choix du projet.
    const softer: ChangeRequest = { operations: [{ action: "set_design_rules", design: design({ "bearing-wall": { level: "warning" } }) }], preserveTotalUnits: false };
    const relaxed = applyChange(first.program, softer);
    if (!relaxed.ok) throw new Error(JSON.stringify(relaxed));
    expect(save(relaxed.program, [T3.shell.unitId], without).ok).toBe(true);
  });
  it("refuse des règles illisibles", () => {
    expect(designSettingsSchema.safeParse({ rules: { bedroom: { level: "interdit" } } }).success).toBe(false);
    expect(designSettingsSchema.safeParse({ prices: { partition: -5 } }).success).toBe(false);
  });
  it("résume les alertes de tout le programme, chaque logement une fois par règle", () => {
    const settings = design({ bedroom: { value: 10 } });
    const alerts = scanProgram({ ...program, design: settings }, layout);
    const bedrooms = alerts.find((a) => a.rule === "bedroom")!;
    expect(new Set(bedrooms.units.map((u) => u.unitId)).size).toBe(bedrooms.units.length);
    for (const { unitId } of bedrooms.units) {
      const { shell, plan } = interiorOf(program, unitId, layout)!;
      expect(analyse({ shell, plan }, settings).some((f) => f.rule === "bedroom")).toBe(true);
    }
    expect(scanProgram({ ...program, design: design({ bedroom: { value: 10, level: "off" } }) }, layout).some((a) => a.rule === "bedroom")).toBe(false);
  });
});
