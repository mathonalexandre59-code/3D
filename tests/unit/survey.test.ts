import { describe, expect, it } from "vitest";
import { layoutBuilding } from "@/domain/building";
import { applyChange, describeChange, type ChangeRequest } from "@/domain/changes";
import { analyse, inventoryOf, newBlocking, noVariantReason, proposeVariants, scanProgram, type Dwelling } from "@/domain/design";
import {
  addDoor,
  addVoid,
  drawWall,
  edgeArea,
  edgesOf,
  facesOf,
  findPath,
  fitPlan,
  furnish,
  groundOf,
  interiorOf,
  isProject,
  isTracing,
  measuredArea,
  metersPerUnit,
  openingPoint,
  outlineCells,
  placeOpening,
  planProblem,
  reachableRooms,
  reframe,
  removeOpening,
  removeVoid,
  roomsOf,
  setOpeningHeights,
  setOpeningKind,
  setOutline,
  setRoom,
  setWallNature,
  shellFor,
  startSurvey,
  stretchOpening,
  tiltOf,
  toDwelling,
  toPage,
  viewpointOf,
  type Interior,
  type Span,
  type Surveyed,
  type SurveyFrame,
} from "@/domain/interior";
import { programSchema, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

/** 100 unités de la page valent 2 mètres. */
const frame: SurveyFrame = {
  document: { id: "plan-1", name: "Plan T3" },
  page: 1,
  rotation: 0,
  scale: { a: { x: 100, y: 100 }, b: { x: 500, y: 100 }, meters: 8 },
  angle: 0,
};
const opened = (result: ReturnType<typeof placeOpening>) => {
  if (!result.ok) throw new Error(result.message);
  return result.plan;
};
const drawn = (plan: Interior, span: Span) => drawWall(plan, span)!;
/** Un T3 de 9 × 7 m : séjour à droite, deux chambres à gauche, bains, entrée en bas. */
function traced(): Surveyed {
  let plan = startSurvey(frame, { x: 100, y: 100 }, { x: 550, y: 450 })!;
  plan = opened(placeOpening(plan, "window", { x: 0.8, y: -0.1 }, { x: 2.2, y: -0.1 }));
  plan = opened(placeOpening(plan, "window", { x: 3.2, y: -0.1 }, { x: 4.4, y: -0.1 }));
  plan = opened(placeOpening(plan, "french", { x: 6, y: 0 }, { x: 8.4, y: 0 }));
  plan = opened(placeOpening(plan, "entrance", { x: 3.2, y: 7.1 }, { x: 4.13, y: 7.1 }));
  let next: Interior = plan;
  const wall = (span: Span) => {
    const result = drawn(next, span);
    next = result.plan;
    return result.wallId;
  };
  const night = wall({ vertical: true, line: 5, from: 0, to: 7 });
  const top = wall({ vertical: false, line: 3.8, from: 0, to: 5 });
  wall({ vertical: true, line: 2.6, from: 0, to: 3.8 });
  const bath = wall({ vertical: true, line: 2.4, from: 3.8, to: 7 });
  for (const [id, along] of [[night, 5.5], [top, 2], [top, 4], [bath, 6]] as const) next = addDoor(next, id, along)!.plan;
  const labels = [
    ["bedroom", 1.3, 1.9], ["bedroom", 3.8, 1.9], ["living", 7, 2], ["kitchen", 7, 6], ["bathroom", 1.2, 5.4], ["entrance", 3.7, 5.4],
  ] as const;
  next = { ...next, rooms: labels.map(([kind, x, y], i) => ({ id: `r${i}`, kind, name: null, x, y, floor: null, paint: null })) };
  return next as Surveyed;
}
const finish = (plan: Surveyed): Surveyed => ({ ...plan, survey: { ...plan.survey, finished: true } });

const program = (): Program => programFromBrief({ ...HORIZON_BRIEF, floorCount: 3, mix: { T1: 0, T2: 3, T3: 6, T4: 0, T5: 0 } }, counterId());
const saveAs = (plan: Interior | null, unitIds: string[], extra: object = {}): ChangeRequest => ({
  operations: [{ action: "set_unit_plan", unitIds, plan, ...extra }],
  preserveTotalUnits: false,
});
const apply = (base: Program, request: ChangeRequest) => {
  const result = applyChange(base, request);
  if (!result.ok) throw new Error(result.message);
  return result;
};
const unitOf = (base: Program, typology = "T3") => base.units.find((u) => u.typology === typology)!;

describe("l'échelle", () => {
  it("vient de deux points et de leur distance", () => {
    expect(metersPerUnit(frame.scale)).toBeCloseTo(0.02);
    const plan = startSurvey(frame, { x: 550, y: 450 }, { x: 100, y: 100 })!;
    expect([plan.width, plan.depth]).toEqual([9, 7]);
    expect(toDwelling(plan.survey, { x: 200, y: 150 })).toEqual({ x: 2, y: 1 });
    expect(toPage(plan.survey, { x: 2, y: 1 })).toEqual({ x: 200, y: 150 });
  });

  it("redresse un plan numérisé de travers", () => {
    const angle = tiltOf({ x: 0, y: 0 }, { x: 1000, y: 35 });
    expect(angle).toBeCloseTo(2, 1);
    expect(tiltOf({ x: 0, y: 0 }, { x: -35, y: 1000 })).toBeCloseTo(2, 1);
    const turned = { ...frame, angle: 30 };
    const plan = startSurvey(turned, { x: 300, y: 300 }, { x: 400, y: 800 })!;
    for (const p of [{ x: 0, y: 0 }, { x: plan.width, y: plan.depth }, { x: 1.2, y: 3 }]) {
      const back = toDwelling(plan.survey, toPage(plan.survey, p));
      expect(back.x).toBeCloseTo(p.x, 6);
      expect(back.y).toBeCloseTo(p.y, 6);
    }
    // Les deux coins cliqués sont bien deux coins opposés du logement.
    const corners = [[0, 0], [plan.width, 0], [0, plan.depth], [plan.width, plan.depth]].map(([x, y]) => toPage(plan.survey, { x, y }));
    for (const clicked of [{ x: 300, y: 300 }, { x: 400, y: 800 }]) {
      expect(corners.some((c) => Math.hypot(c.x - clicked.x, c.y - clicked.y) < 1)).toBe(true);
    }
  });

  it("refuse un logement impossible", () => {
    expect(startSurvey(frame, { x: 100, y: 100 }, { x: 150, y: 450 })).toBeNull();
    expect(startSurvey({ ...frame, scale: { ...frame.scale, meters: 200 } }, { x: 100, y: 100 }, { x: 550, y: 450 })).toBeNull();
  });

  it("corrigée, agrandit tout ce qui est tracé sans le déplacer sur la page", () => {
    const plan = traced();
    const next = reframe(plan, { ...frame, scale: { ...frame.scale, meters: 8.8 } })!;
    expect([next.width, next.depth]).toEqual([9.9, 7.7]);
    expect(next.walls).toHaveLength(4);
    expect(next.doors).toHaveLength(4);
    expect(next.survey.openings).toHaveLength(4);
    const [a, b] = [toPage(plan.survey, { x: 5, y: 7 }), toPage(next.survey, { x: next.walls[0].x1, y: next.walls[0].y2 })];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1);
    expect(planProblem(next)).toBeNull();
    // Et l'aller-retour revient au point de départ, à l'arrondi près.
    const back = reframe(next, frame)!;
    back.walls.forEach((w, i) => expect(Math.abs(w.x1 - plan.walls[i].x1) + Math.abs(w.y1 - plan.walls[i].y1)).toBeLessThan(0.03));
  });
});

describe("le contour", () => {
  it("d'un rectangle a quatre côtés", () => {
    const edges = edgesOf({ width: 9, depth: 7, voids: [] });
    expect(edges.map((e) => [e.side, e.line, e.to])).toEqual([["front", 0, 9], ["back", 7, 9], ["left", 0, 7], ["right", 9, 7]]);
  });

  it("se découpe quand une partie n'est pas dans le logement", () => {
    const plan = addVoid(traced(), { x: 6.98, y: 4.5 }, { x: 9.3, y: 7.2 })!;
    expect(plan.survey.voids).toEqual([{ x0: 6.98, y0: 4.5, x1: 9, y1: 7 }]);
    const outline = { width: 9, depth: 7, voids: plan.survey.voids };
    const edges = edgesOf(outline);
    expect(edges).toHaveLength(6);
    expect(edges.filter((e) => e.side === "back").map((e) => [e.line, e.from, e.to])).toEqual([[4.5, 6.98, 9], [7, 0, 6.98]]);
    // L'angle rentrant n'est pas rempli, l'angle sortant l'est.
    const inner = edges.find((e) => e.side === "back" && e.line === 4.5)!;
    expect(inner.corners).toEqual({ from: false, to: true });
    expect(edgeArea(inner, 0.22)).toEqual({ x0: 6.98, x1: 9.22, y0: 4.5, y1: 4.72 });
    const surface = outlineCells(outline).reduce((sum, c) => sum + (c.x1 - c.x0) * (c.y1 - c.y0), 0);
    expect(surface).toBeCloseTo(63 - 2.02 * 2.5, 6);
    expect(edgesOf({ ...outline, voids: removeVoid(plan, 0).survey.voids })).toHaveLength(4);
  });

  it("ne remplit pas le mur au-delà de la partie retirée", () => {
    const [thin] = edgesOf({ width: 9, depth: 7, voids: [{ x0: 4, x1: 4.1, y0: 0, y1: 2 }] }).filter((e) => e.side === "right" && e.line === 4);
    expect(edgeArea(thin, 0.22).x1).toBeCloseTo(4.1);
  });

  it("agrandi, garde les tracés à leur place sur la page", () => {
    const plan = traced();
    const next = setOutline(plan, { x0: -0.5, y0: 0, x1: 9, y1: 7.4 })!;
    expect([next.width, next.depth]).toEqual([9.5, 7.4]);
    expect(next.walls[0].x1).toBeCloseTo(5.5);
    // La cloison qui rejoignait le mur du bas le rejoint encore.
    expect(next.walls[0].y2).toBe(7.4);
    expect(next.survey.openings.find((o) => o.kind === "entrance")).toMatchObject({ side: "back", inset: 0, at: 4.17 });
    expect(planProblem(next)).toBeNull();
    const [a, b] = [toPage(plan.survey, { x: 1.5, y: 0 }), toPage(next.survey, { x: next.survey.openings[0].at, y: 0 })];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1);
  });

  it("élargi, emporte le décrochement qui touchait son bord", () => {
    const notched = addVoid(traced(), { x: 7, y: 5 }, { x: 9, y: 7 })!;
    const { x1, y1 } = notched.survey.voids[0];
    expect([x1, y1]).toEqual([9, 7]);
    const [notch] = setOutline(notched, { x0: 0, y0: 0, x1: 9.2, y1: 7.4 })!.survey.voids;
    expect(notch).toEqual({ x0: 7, y0: 5, x1: 9.2, y1: 7.4 });
  });
});

describe("les ouvertures", () => {
  it("se posent entre deux points, dans l'épaisseur du mur", () => {
    const [window] = traced().survey.openings;
    expect(window).toMatchObject({ kind: "window", side: "front", at: 1.5, width: 1.4, inset: 0, heightGiven: false });
  });

  it("refusent un tracé loin du contour, trop court ou déjà pris", () => {
    const plan = traced();
    expect(placeOpening(plan, "window", { x: 2, y: 3 }, { x: 3, y: 3 }).ok).toBe(false);
    expect(placeOpening(plan, "window", { x: 0, y: 2 }, { x: 0, y: 2.1 }).ok).toBe(false);
    expect(placeOpening(plan, "window", { x: 1, y: 0 }, { x: 3, y: 0 }).ok).toBe(false);
    expect(placeOpening(plan, "entrance", { x: 0, y: 1 }, { x: 0, y: 5 }).ok).toBe(false);
  });

  it("n'ont qu'une porte d'entrée", () => {
    const plan = opened(placeOpening(traced(), "entrance", { x: 0, y: 5 }, { x: 0, y: 5.9 }));
    expect(plan.survey.openings.filter((o) => o.kind === "entrance")).toMatchObject([{ side: "left", at: 5.45, width: 0.9 }]);
    expect(planProblem(removeOpening(plan, plan.survey.openings.at(-1)!.id))).toMatch(/porte d'entrée/);
  });

  it("se corrigent sans chevaucher leurs voisines", () => {
    const plan = traced();
    const wide = stretchOpening(plan, "o1", "to", 9).survey.openings[0];
    expect(wide.at + wide.width / 2).toBeCloseTo(3.2);
    expect(stretchOpening(plan, "o1", "at", -3).survey.openings[0].at).toBeCloseTo(0.7);
    expect(setOpeningKind(plan, "o1", "french").survey.openings[0]).toMatchObject({ kind: "french", bottom: 0, heightGiven: false });
    expect(setOpeningHeights(plan, "o1", 1.1, 1).survey.openings[0]).toMatchObject({ bottom: 1.1, height: 1, heightGiven: true });
  });

  it("se posent aussi dans un décrochement", () => {
    const notched = addVoid(traced(), { x: 7, y: 5 }, { x: 9, y: 7 })!;
    const plan = opened(placeOpening(notched, "window", { x: 7.5, y: 5 }, { x: 8.5, y: 5 }));
    const opening = plan.survey.openings.at(-1)!;
    expect(opening).toMatchObject({ side: "back", inset: 2, at: 8 });
    expect(openingPoint({ width: 9, depth: 7 }, opening, 0.5)).toEqual({ x: 8, y: 4.5 });
    expect(planProblem(plan)).toBeNull();
    // Le mur disparaît avec le décrochement : la fenêtre aussi.
    expect(removeVoid(plan, 0).survey.openings).toHaveLength(4);
  });
});

describe("un logement redessiné", () => {
  const base = program();
  const unit = unitOf(base);
  const saved = apply(base, saveAs(traced(), [unit.id])).program;
  const { shell, plan } = interiorOf(saved, unit.id)!;

  it("a l'enveloppe et la surface du relevé", () => {
    expect([shell.width, shell.depth, shell.openings.length]).toEqual([9, 7, 4]);
    // 63 m², moins les cloisons de 7 cm.
    const walls = 7 * 0.07 + 5 * 0.07 + 3.8 * 0.07 + 3.2 * 0.07;
    expect(shell.area).toBeGreaterThan(63 - walls - 0.05);
    expect(shell.area).toBeLessThan(63 - walls + 0.1);
    expect(saved.units.find((u) => u.id === unit.id)!.area).toBe(shell.area);
    expect(fitPlan(plan, shell)).toEqual(plan);
  });

  it("mesure chaque pièce entre ses murs", () => {
    const rooms = roomsOf(plan, shell);
    expect(rooms.map((r) => r.name).sort()).toEqual(["Chambre 1", "Chambre 2", "Entrée", "Salle de bains", "Séjour · Cuisine"]);
    // La chambre du haut à gauche : 2,6 × 3,8 m d'axe en axe, soit 2,565 × 3,765 m entre les murs.
    expect(rooms.find((r) => r.name === "Chambre 1")!.area).toBeCloseTo(2.565 * 3.765, 1);
    expect(rooms.reduce((sum, r) => sum + r.area, 0)).toBeCloseTo(shell.area, 6);
    expect(reachableRooms(plan, shell, rooms).size).toBe(rooms.length);
  });

  it("se meuble et se visite", () => {
    const furnished = furnish(plan, shell);
    expect(furnished.items.length).toBeGreaterThan(8);
    expect(furnished.survey).toEqual(plan.survey);
    const rooms = roomsOf(furnished, shell);
    const [from, to] = ["entrance", "bedroom"].map((kind) => viewpointOf(furnished, shell, rooms.find((r) => r.kind === kind)!).at);
    expect(findPath(groundOf(furnished, shell), from, to)).not.toBeNull();
  });

  it("reste hors des parties retirées", () => {
    const notched = addVoid(traced(), { x: 7, y: 5 }, { x: 9, y: 7 })!;
    const own = shellFor(shell, notched);
    const rooms = roomsOf(notched, own);
    expect(own.area).toBeCloseTo(measuredArea(notched));
    expect(rooms.reduce((sum, r) => sum + r.area, 0)).toBeCloseTo(own.area, 6);
    for (const item of furnish(notched, own).items) expect(item.x > 7 && item.y > 5).toBe(false);
    const ground = groundOf(notched, own);
    expect(ground.free[60 * ground.columns + 80]).toBe(0);
    // Un meuble se colle au mur du décrochement, sans l'épaisseur d'une cloison.
    const living = rooms.find((r) => r.kind === "living")!;
    expect(facesOf(living, own, notched.walls).some((f) => f.rotation === 180 && f.line === 5 && f.to > 8.9)).toBe(true);
  });

  it("est décrit dans l'historique", () => {
    expect(describeChange(base, saved)).toMatch(/^A00\d redessiné d'après « Plan T3 » \(61,\d+ m²\)$/);
    const done = apply(saved, saveAs(finish(traced()), [unit.id])).program;
    expect(describeChange(saved, done)).toMatch(/^Relevé terminé : A00\d/);
    const inside = apply(done, saveAs(furnish(finish(traced()), shell), [unit.id])).program;
    expect(describeChange(done, inside)).toMatch(/^Aménagement intérieur : A00\d/);
  });
});

describe("le serveur", () => {
  const base = program();
  const unit = unitOf(base);

  it("recalcule la surface et refuse un relevé incohérent", () => {
    const plan = traced();
    const cases: Interior[] = [
      { ...plan, survey: { ...plan.survey, openings: [] } },
      { ...plan, survey: { ...plan.survey, openings: plan.survey.openings.map((o) => ({ ...o, at: 30 })) } },
      { ...plan, survey: { ...plan.survey, voids: [{ x0: 0, y0: 0, x1: 20, y1: 2 }] } },
      { ...plan, survey: { ...plan.survey, voids: [{ x0: 0, y0: 0, x1: 9, y1: 6.8 }] } },
      { ...plan, survey: { ...plan.survey, scale: { ...plan.survey.scale, b: plan.survey.scale.a } } },
    ];
    for (const broken of cases) expect(applyChange(base, saveAs(broken, [unit.id]))).toMatchObject({ ok: false, code: "invalid_plan" });
  });

  it("garde la surface relevée quand on change celle du type", () => {
    const saved = apply(base, saveAs(traced(), [unit.id])).program;
    const area = saved.units.find((u) => u.id === unit.id)!.area;
    const { program: next, notes } = apply(saved, { operations: [{ action: "set_typology_area", typology: "T3", area: 70 }], preserveTotalUnits: false });
    expect(next.units.find((u) => u.id === unit.id)!.area).toBe(area);
    expect(next.units.filter((u) => u.typology === "T3" && u.area === 70)).toHaveLength(5);
    expect(notes.join(" ")).toMatch(/garde sa surface relevée/);
  });

  it("garde la place du logement dans le bâtiment, et sa surface prévue", () => {
    const labels = (from: Program) => new Map(layoutBuilding(from).units.map((u) => [u.unitId, u.label]));
    const saved = apply(base, saveAs(traced(), [unit.id])).program;
    expect(labels(saved)).toEqual(labels(base));
    expect(saved.units.find((u) => u.id === unit.id)!.plannedArea).toBe(unit.area);
    // Enregistré une seconde fois, il se souvient toujours de la surface du programme.
    const twice = apply(saved, saveAs(finish(traced()), [unit.id])).program;
    const { program: back } = apply(twice, saveAs(null, [unit.id]));
    expect(back.units).toEqual(base.units);
    expect(describeChange(twice, back)).toMatch(/^Relevé retiré : A00\d \(65 m²\)$/);
  });

  it("transforme d'abord les logements qui ne sont pas relevés", () => {
    const saved = apply(base, saveAs(traced(), [unit.id])).program;
    const changes = { T1: 0, T2: 5, T3: -5, T4: 0, T5: 0 };
    const { program: next } = apply(saved, { operations: [{ action: "update_typology_distribution", changes }], preserveTotalUnits: true });
    expect(next.plans).toEqual(saved.plans);
    expect(next.units.find((u) => u.id === unit.id)).toEqual(saved.units.find((u) => u.id === unit.id));
  });

  it("donne au logement le type choisi", () => {
    const small = unitOf(base, "T2");
    const saved = apply(base, saveAs(traced(), [small.id], { typology: "T3", envelope: "T3" })).program;
    expect(saved.units.find((u) => u.id === small.id)).toMatchObject({ typology: "T3" });
    expect(describeChange(base, saved)).toMatch(/T2 transformé en T3.*redessiné d'après/);
  });

  it("lit encore les plans enregistrés avant les relevés", () => {
    const { survey: _, ...old } = traced();
    const saved = programSchema.parse({ ...base, plans: [{ unitIds: [unit.id], plan: old }] });
    expect(interiorOf(saved, unit.id)!.shell.survey).toBeNull();
  });
});

describe("les règles et les variantes", () => {
  const base = program();
  const unit = unitOf(base);
  const { design } = base;
  const site = interiorOf(base, unit.id)!;
  const dwelling = (plan: Surveyed): Dwelling => ({ shell: shellFor(site.shell, plan), plan });

  it("ne bloquent pas un relevé en cours", () => {
    const plan = traced();
    // Sans aucune fenêtre, chaque pièce de vie enfreint une règle bloquante.
    const dark: Surveyed = { ...plan, survey: { ...plan.survey, openings: plan.survey.openings.filter((o) => o.kind === "entrance") } };
    const after = dwelling(dark);
    expect(isTracing(after.shell)).toBe(true);
    expect(analyse(after, design).some((f) => f.level === "blocking")).toBe(true);
    expect(newBlocking(site, after, design)).toEqual([]);
    expect(applyChange(base, saveAs(dark, [unit.id])).ok).toBe(true);
  });

  it("contrôlent un projet fait sur un relevé terminé", () => {
    const before = finish(setWallNature(traced(), { width: 9, depth: 7 }, "w1", "bearing") as Surveyed);
    const after: Surveyed = { ...before, walls: before.walls.filter((w) => w.id !== "w1"), doors: before.doors.filter((d) => d.wallId !== "w1") };
    expect(isProject(dwelling(before).shell, dwelling(after).shell)).toBe(true);
    const saved = apply(base, saveAs(before, [unit.id])).program;
    expect(applyChange(saved, saveAs(after, [unit.id]))).toMatchObject({ ok: false, code: "blocked" });
    // Corriger le relevé reste possible : il n'est alors plus terminé.
    expect(applyChange(saved, saveAs({ ...after, survey: { ...after.survey, finished: false } }, [unit.id])).ok).toBe(true);
  });

  it("ne comptent pas de travaux pendant le relevé", () => {
    const [before, after] = [traced(), traced()];
    after.walls = after.walls.slice(0, 2);
    after.doors = [];
    expect(analyse(dwelling(after), design, dwelling(before)).some((f) => f.rule === "works")).toBe(false);
    expect(analyse(dwelling(finish(after)), design, dwelling(finish(before))).some((f) => f.rule === "works")).toBe(true);
  });

  it("proposent des variantes une fois le relevé terminé, sans toucher à l'enveloppe", () => {
    const current = dwelling(traced());
    const goal = { kind: "optimise" } as const;
    expect(proposeVariants(current, goal, design)).toEqual([]);
    expect(noVariantReason(goal, current.shell)).toMatch(/Terminez d'abord le relevé/);
    const done = dwelling(finish(traced()));
    const variants = [...proposeVariants(done, goal, design), ...proposeVariants(done, { kind: "convert", typology: "T2" }, design)];
    expect(variants.length).toBeGreaterThan(1);
    for (const v of variants) {
      expect(v.plan.survey).toEqual(done.plan.survey);
      expect(v.shell.area).toBe(measuredArea(v.plan as Surveyed));
      expect(planProblem(v.plan)).toBeNull();
    }
  });

  it("disent d'où vient chaque élément", () => {
    const { shell, plan } = dwelling(setOpeningHeights(traced(), "o1", 1, 1.2));
    const groups = inventoryOf({ shell, plan }, roomsOf(plan, shell));
    const windows = groups.find((g) => g.id === "windows")!.elements;
    expect(windows.map((w) => w.origin)).toEqual(["declared", "declared", "declared"]);
    expect(windows[0].detail).not.toMatch(/supposée/);
    expect(windows[1].detail).toMatch(/hauteur supposée/);
    expect(groups.find((g) => g.id === "outer")!.elements).toHaveLength(4);
  });

  it("le tableau de bord analyse le relevé, pas le plan type", () => {
    const saved = apply(base, saveAs({ ...traced(), survey: { ...traced().survey, openings: traced().survey.openings.filter((o) => o.kind === "entrance") } }, [unit.id])).program;
    const alert = scanProgram(saved, layoutBuilding(saved)).find((a) => a.rule === "natural-light");
    expect(alert?.units.map((u) => u.unitId)).toContain(unit.id);
  });
});

it("le plan dessiné reste valable après une retouche de pièce", () => {
  const plan = traced();
  const base = program();
  const shell = shellFor(interiorOf(base, unitOf(base).id)!.shell, plan);
  const room = roomsOf(plan, shell)[0];
  expect((setRoom(plan, room, { kind: "office" }) as Surveyed).survey).toEqual(plan.survey);
});
