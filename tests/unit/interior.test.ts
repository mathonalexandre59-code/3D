import { describe, expect, it } from "vitest";
import { layoutBuilding } from "@/domain/building";
import {
  addDoor,
  addItem,
  defaultPlan,
  divideRoom,
  drawWall,
  emptyPlan,
  findPath,
  fitPlan,
  FURNITURE,
  furnish,
  groundOf,
  inspectPlan,
  interiorOf,
  interiorSchema,
  itemArea,
  itemsIn,
  joinRooms,
  moveBody,
  moveDoor,
  moveItem,
  moveWall,
  overlaps,
  placeDoors,
  planProblem,
  reachableRooms,
  removeWallAt,
  resizeDoor,
  resizeWall,
  roomsOf,
  setRoom,
  snapSpan,
  solidWalls,
  spanOf,
  turnItem,
  unitShell,
  viewpointOf,
  wallRange,
  windowsOf,
  type Interior,
  type Shell,
} from "@/domain/interior";
import { applyChange, describeChange, describeUnitChanges, unitChanges } from "@/domain/changes";
import { buildProgram, programSchema, TYPOLOGIES, type Program } from "@/domain/program";
import { counterId, randomSpec, seededRandom } from "./helpers";

const program = buildProgram(
  { mix: { T1: 2, T2: 4, T3: 4, T4: 2, T5: 2 }, floorCount: 2, areas: { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 } },
  counterId(),
);
const layout = layoutBuilding(program);
const shells = layout.units.map((u) => unitShell(layout, u));
/** Un logement de chaque type, séjour à droite. */
const shellOf = (typology: string) =>
  [program, buildProgram({ mix: { T1: 3, T2: 3, T3: 5, T4: 5, T5: 3 }, floorCount: 3, areas: { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 } })]
    .flatMap((p) => { const l = layoutBuilding(p); return l.units.map((u) => unitShell(l, u)); })
    .find((s) => s.typology === typology && !s.flipped)!;
const names = (plan: Interior, shell: Shell) => roomsOf(plan, shell).map((r) => r.name).sort();
const sum = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100;
const warnings = (plan: Interior, shell: Shell) => inspectPlan(plan, shell).filter((i) => i.level === "warning").map((i) => i.message);

describe("plan de départ", () => {
  it("donne à chaque type ses pièces, avec une fenêtre par pièce de vie", () => {
    expect(names(emptyPlan(shellOf("T1")), shellOf("T1"))).toEqual(["Salle de bains", "Séjour · Cuisine"]);
    expect(names(emptyPlan(shellOf("T3")), shellOf("T3"))).toEqual([
      "Chambre 1", "Chambre 2", "Entrée", "Salle de bains", "Séjour · Cuisine", "WC",
    ]);
    for (const shell of shells) {
      const plan = defaultPlan(shell);
      expect(plan.rooms.filter((r) => r.kind === "bedroom")).toHaveLength(Number(shell.typology[1]) - 1);
    }
  });

  it("reste cohérent pour des centaines de logements de toutes tailles", { timeout: 60_000 }, () => {
    const random = seededRandom(7);
    let checked = 0;
    for (let i = 0; i < 25; i++) {
      const p = buildProgram(randomSpec(random, 4), counterId());
      const l = layoutBuilding(p);
      for (const unit of l.units) {
        const shell = unitShell(l, unit);
        const plan = defaultPlan(shell);
        const context = `${unit.label} ${unit.typology} ${unit.area} m², largeur ${shell.width}`;
        expect(interiorSchema.safeParse(plan).success, context).toBe(true);
        expect(planProblem(plan), context).toBeNull();
        expect(sum(roomsOf(plan, shell).map((r) => r.area)), context).toBe(shell.area);
        expect(warnings(plan, shell), context).toEqual([]);
        // Le mobilier indispensable tient toujours.
        const has = (...types: string[]) => plan.items.some((item) => types.includes(item.type));
        const missing = [["toilet"], ["shower", "bathtub"], ["kitchen_large", "kitchen", "kitchen_small"]].filter((types) => !has(...types));
        expect(missing, context).toEqual([]);
        // Sous 3,20 m de large, un studio n'a pas la place d'un lit en plus de sa cuisine.
        if (shell.width > 3.2) expect(has("bed_double", "bed_single"), context).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(150);
  });

  it("place les fenêtres au même endroit que la maquette", () => {
    for (const unit of layout.units) {
      const shell = unitShell(layout, unit);
      for (const window of windowsOf(shell)) {
        const at = window.side === "front" ? { x: window.at, y: 0 } : { x: window.side === "left" ? 0 : shell.width, y: window.at };
        const { x, z } = shell.toBuilding(at);
        expect(Math.abs(x - unit.x)).toBeLessThanOrEqual(unit.width / 2 + 0.02);
        const direction = unit.side === "front" ? 1 : -1;
        if (window.side === "front") expect(z).toBeCloseTo(unit.z + (direction * unit.depth) / 2);
        else expect(unit.gables.left || unit.gables.right).toBe(true);
      }
    }
  });

  it("gère un immeuble sans couloir, dont la porte donne sur l'escalier", () => {
    for (const typology of TYPOLOGIES) {
      const mix = { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0, [typology]: 2 };
      const areas = { T1: 30, T2: 45, T3: 65, T4: 80, T5: 95 };
      const small = layoutBuilding(buildProgram({ mix, floorCount: 2, areas }));
      const shell = unitShell(small, small.units[0]);
      expect(shell.openings.find((o) => o.kind === "entrance")!.side).not.toBe("back");
      expect(shell.exterior.back).toBe(true);
      expect(warnings(defaultPlan(shell), shell), typology).toEqual([]);
    }
  });
});

describe("pièces", () => {
  const shell = shellOf("T3");
  const plan = emptyPlan(shell);

  it("réunit deux pièces quand on supprime la cloison, et garde la surface totale", () => {
    const rooms = roomsOf(plan, shell);
    const [a, b] = [rooms.find((r) => r.name === "Chambre 1")!, rooms.find((r) => r.name === "Chambre 2")!];
    const joined = joinRooms(plan, shell, a.id, b.id)!;
    const after = roomsOf(joined, shell);
    expect(after).toHaveLength(rooms.length - 1);
    expect(sum(after.map((r) => r.area))).toBe(shell.area);
    const [bath, living] = [rooms.find((r) => r.kind === "bathroom")!, rooms.find((r) => r.kind === "living")!];
    expect(joinRooms(plan, shell, bath.id, living.id)).toBeNull();
  });

  it("ferme la cuisine, avec une porte si elle est nécessaire", () => {
    const living = roomsOf(plan, shell).find((r) => r.kind === "living")!;
    const closed = divideRoom(plan, shell, living.id)!;
    expect(names(closed.plan, shell)).toContain("Cuisine");
    const rooms = roomsOf(closed.plan, shell);
    expect(reachableRooms(closed.plan, shell, rooms).size).toBe(rooms.length);
    expect(sum(rooms.map((r) => r.area))).toBe(shell.area);
    const [kitchen, salon] = [rooms.find((r) => r.kind === "kitchen")!, rooms.find((r) => r.kind === "living")!];
    expect(names(joinRooms(closed.plan, shell, kitchen.id, salon.id)!, shell)).toEqual(names(plan, shell));
  });

  it("partage une grande pièce en deux", () => {
    const big = shellOf("T5");
    const furnished = defaultPlan(big);
    const living = roomsOf(furnished, big).find((r) => r.kind === "living")!;
    const cut = divideRoom(furnished, big, living.id, "office")!;
    expect(roomsOf(cut.plan, big)).toHaveLength(roomsOf(furnished, big).length + 1);
    expect(warnings(cut.plan, big).filter((m) => m.includes("traverse"))).toEqual([]);
  });

  it("renomme une pièce, change son usage et son sol", () => {
    const room = roomsOf(plan, shell).find((r) => r.name === "Chambre 2")!;
    const office = setRoom(plan, room, { kind: "office", floor: "walnut" });
    const after = roomsOf(office, shell).find((r) => r.kind === "office")!;
    expect(after).toMatchObject({ name: "Bureau", floor: "walnut", area: room.area });
    expect(roomsOf(setRoom(plan, room, { name: "Chambre d'amis" }), shell).map((r) => r.name)).toContain("Chambre d'amis");
    expect(inspectPlan(office, shell).map((i) => i.message).join()).toContain("Un T3 compte habituellement 2 chambres ; ce plan en a 1.");
  });
});

describe("cloisons et portes", () => {
  const shell = shellOf("T3");
  const plan = defaultPlan(shell);
  const between = plan.walls.find((w) => spanOf(w).vertical && spanOf(w).from === 0 && spanOf(w).to < 5)!;

  it("déplace une cloison sans jamais ouvrir un trou ni croiser une autre", () => {
    const rooms = roomsOf(plan, shell);
    for (const wall of plan.walls) {
      const [low, high] = wallRange(plan, shell, wall.id)!;
      for (const target of [-10, low, (low + high) / 2, high, 50]) {
        const moved = moveWall(plan, shell, wall.id, target);
        expect(planProblem(moved), `${wall.id} à ${target}`).toBeNull();
        expect(roomsOf(moved, shell).map((r) => r.name).sort(), `${wall.id} à ${target}`).toEqual(rooms.map((r) => r.name).sort());
        expect(sum(roomsOf(moved, shell).map((r) => r.area))).toBe(shell.area);
      }
    }
  });

  it("pousse les meubles qu'elle rencontre", () => {
    const { line } = spanOf(between);
    const moved = moveWall(plan, shell, between.id, line + 0.4);
    const area = moved.walls.find((w) => w.id === between.id)!;
    expect(spanOf(area).line).toBeCloseTo(line + 0.4);
    expect(warnings(moved, shell).filter((m) => m.includes("traverse"))).toEqual([]);
  });

  it("supprime une seule portion, entre deux jonctions", () => {
    const corridor = plan.walls.find((w) => !spanOf(w).vertical && plan.doors.filter((d) => d.wallId === w.id).length === 2)!;
    const cut = removeWallAt(plan, corridor.id, 0.5);
    expect(cut.doors).toHaveLength(plan.doors.length - 1);
    expect(planProblem(cut)).toBeNull();
    expect(names(cut, shell).join()).toMatch(/Chambre · Entrée/);
  });

  it("aligne un tracé sur les murs, et refuse une cloison trop courte ou en double", () => {
    const span = snapSpan(plan, shell, { x: 0.2, y: 2.03 }, { x: spanOf(between).line - 0.2, y: 2.2 });
    expect(span).toMatchObject({ vertical: false, from: 0 });
    expect(span.to).toBeCloseTo(spanOf(between).line);
    expect(roomsOf(drawWall(plan, span)!.plan, shell)).toHaveLength(roomsOf(plan, shell).length + 1);
    expect(drawWall(plan, { ...span, to: 0.1 })).toBeNull();
    expect(drawWall(plan, { ...spanOf(between) })).toBeNull();
  });

  it("allonge une cloison jusqu'au mur voisin, sans couper ses portes", () => {
    const shorter = resizeWall(plan, shell, between.id, "to", 2);
    expect(spanOf(shorter.walls.find((w) => w.id === between.id)!).to).toBeCloseTo(2);
    const again = resizeWall(shorter, shell, between.id, "to", spanOf(between).to - 0.1);
    expect(spanOf(again.walls.find((w) => w.id === between.id)!).to).toBeCloseTo(spanOf(between).to);
  });

  it("ajoute et déplace une porte, sans quitter la cloison ni en chevaucher une autre", () => {
    const { plan: withDoor, doorId } = addDoor(plan, between.id, 1)!;
    const at = (p: Interior) => placeDoors(p).find((d) => d.door.id === doorId)!;
    expect(at(withDoor).from).toBeGreaterThan(0);
    for (const target of [-3, 0, 2, 99]) {
      const moved = moveDoor(withDoor, doorId, target);
      expect(at(moved).from).toBeGreaterThanOrEqual(spanOf(between).from);
      expect(at(moved).to).toBeLessThanOrEqual(spanOf(between).to);
    }
    expect(at(resizeDoor(withDoor, doorId, 9)).door.width).toBeLessThanOrEqual(4);
    expect(at(resizeDoor(withDoor, doorId, 0.1)).door.width).toBe(0.6);
    expect(planProblem(resizeDoor(withDoor, doorId, 9))).toBeNull();
  });

  it("signale une pièce sans porte, sans fenêtre, ou un passage bloqué", () => {
    const door = placeDoors(plan).find((d) => d.wall.id !== between.id && d.door.kind === "hinged")!;
    const closed = { ...plan, doors: plan.doors.filter((d) => d.id !== door.door.id) };
    expect(warnings(closed, shell).join()).toContain("n'a pas d'accès");
    const bath = roomsOf(plan, shell).find((r) => r.kind === "bathroom")!;
    expect(warnings(setRoom(plan, bath, { kind: "bedroom" }), shell).join()).toContain("n'a pas de fenêtre");
    const sofa = plan.items.find((i) => i.type === "sofa")!;
    const blocked = moveItem(plan, shell, sofa.id, door.center);
    expect(warnings(blocked, shell).join()).toMatch(/traverse une cloison|gênent le passage/);
  });
});

describe("meubles", () => {
  const shell = shellOf("T4");
  const plan = defaultPlan(shell);

  it("ajoute un meuble là où il tient, dans la pièce demandée", () => {
    const rooms = roomsOf(plan, shell);
    const bedroom = rooms.find((r) => r.kind === "bedroom")!;
    const added = addItem(plan, shell, "plant", bedroom.id)!;
    expect(added).toMatchObject({ placed: true, room: { id: bedroom.id } });
    expect(warnings(added.plan, shell)).toEqual([]);
    expect(addItem(plan, shell, "washbasin")!.room.kind).toBe("bathroom");
  });

  it("colle un meuble au mur sans jamais le laisser sortir", () => {
    const bed = plan.items.find((i) => i.type === "bed_double")!;
    for (const point of [{ x: -5, y: -5 }, { x: 99, y: 99 }, { x: 1.1, y: 1.2 }]) {
      const area = itemArea(moveItem(plan, shell, bed.id, point).items.find((i) => i.id === bed.id)!);
      expect(Math.min(area.x0, area.y0)).toBeGreaterThanOrEqual(-0.01);
      expect(area.x1).toBeLessThanOrEqual(shell.width + 0.01);
      expect(area.y1).toBeLessThanOrEqual(shell.depth + 0.01);
    }
    const turned = turnItem(plan, shell, bed.id).items.find((i) => i.id === bed.id)!;
    expect(turned.rotation).toBe((bed.rotation + 90) % 360);
  });

  it("remeuble une seule pièce sans toucher aux autres", () => {
    const rooms = roomsOf(plan, shell);
    const living = rooms.find((r) => r.kind === "living")!;
    const emptied = { ...plan, items: plan.items.filter((i) => !itemsIn(plan, living).includes(i)) };
    const again = furnish(emptied, shell, [living.id]);
    expect(itemsIn(again, living).length).toBeGreaterThan(5);
    expect(again.items.filter((i) => !itemsIn(again, living).includes(i))).toEqual(emptied.items);
  });

  it("donne une emprise réelle à chaque meuble", () => {
    for (const [type, model] of Object.entries(FURNITURE)) {
      expect(Math.min(model.width, model.depth, model.height), type).toBeGreaterThan(0);
      expect(model.width, type).toBeLessThanOrEqual(3);
      expect(model.words.length, type).toBeGreaterThan(0);
    }
  });
});

describe("visite", () => {
  const shell = shellOf("T3");
  const plan = defaultPlan(shell);
  const walls = solidWalls(plan);

  it("mène à pied de l'entrée à chaque pièce, par les portes", () => {
    const rooms = roomsOf(plan, shell);
    const entrance = rooms.find((r) => r.kind === "entrance")!;
    for (const room of rooms) {
      const path = findPath(groundOf(plan, shell), entrance.center, room.center);
      expect(path, room.name).not.toBeNull();
      const inside = (p: { x: number; y: number }) => walls.some((w) => overlaps(w, { x0: p.x - 0.05, x1: p.x + 0.05, y0: p.y - 0.05, y1: p.y + 0.05 }));
      expect(path!.some(inside), room.name).toBe(false);
    }
  });

  it("empêche de traverser un mur, et laisse glisser le long", () => {
    const random = seededRandom(3);
    let at = roomsOf(plan, shell).find((r) => r.kind === "living")!.center;
    for (let i = 0; i < 4000; i++) {
      at = moveBody(walls, shell, at, (random() - 0.5) * 0.3, (random() - 0.5) * 0.3);
      expect(walls.some((w) => at.x > w.x0 && at.x < w.x1 && at.y > w.y0 && at.y < w.y1)).toBe(false);
    }
  });
});

describe("enregistrement dans le programme", () => {
  const unit = layout.units.find((u) => u.typology === "T3")!;
  const { shell, plan } = interiorOf(program, unit.unitId)!;
  const living = roomsOf(plan, shell).find((r) => r.kind === "living")!;
  const custom = divideRoom(plan, shell, living.id)!.plan;
  const save = (base: Program, unitIds: string[], value: Interior | null) =>
    applyChange(base, { operations: [{ action: "set_unit_plan", unitIds, plan: value }], preserveTotalUnits: false }, counterId());
  const ok = (result: ReturnType<typeof applyChange>) => {
    if (!result.ok) throw new Error(result.message);
    return result;
  };
  const saved = ok(save(program, [unit.unitId], custom)).program;

  it("garde le plan, le raconte dans l'historique et signale le logement", () => {
    expect(interiorOf(saved, unit.unitId)).toMatchObject({ plan: custom, customised: true });
    expect(describeChange(program, saved)).toBe(`Aménagement intérieur : ${unit.label}`);
    expect(unitChanges(program, saved)).toMatchObject({ arranged: [unit.unitId], changed: [] });
    expect(describeUnitChanges(unitChanges(program, saved))).toBe("1 réaménagé");
    expect(programSchema.parse(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
    const reset = ok(save(saved, [unit.unitId], null)).program;
    expect(reset.plans).toEqual([]);
    expect(describeChange(saved, reset)).toBe(`Retour au plan de départ : ${unit.label}`);
    expect(save(program, [unit.unitId], null)).toMatchObject({ ok: false, code: "no_change" });
  });

  it("lit les programmes enregistrés avant l'arrivée des plans", () => {
    const old = { ...program, plans: undefined };
    expect(programSchema.parse(old).plans).toEqual([]);
  });

  it("partage un même plan entre logements identiques, puis les distingue", () => {
    const others = layout.units.filter((u) => u.typology === "T3").map((u) => u.unitId);
    const shared = ok(save(program, others, custom)).program;
    expect(shared.plans).toHaveLength(1);
    const split = ok(save(shared, [others[0]], plan)).program;
    expect(split.plans.map((p) => p.unitIds.length)).toEqual([others.length - 1, 1]);
    // Le même plan convient des deux côtés du couloir : il est retourné comme dans un miroir.
    for (const id of others) {
      const interior = interiorOf(shared, id)!;
      expect(interior.plan.flipped).toBe(interior.shell.flipped);
      expect(names(interior.plan, interior.shell)).toContain("Cuisine");
      expect(planProblem(interior.plan)).toBeNull();
    }
  });

  it("adapte le plan quand la surface change, et l'abandonne quand le type change", () => {
    const larger = applyChange(saved, { operations: [{ action: "set_typology_area", typology: "T3", area: 72 }], preserveTotalUnits: false });
    const adapted = interiorOf(ok(larger).program, unit.unitId)!;
    expect(adapted.customised).toBe(true);
    expect(adapted.plan.width).toBeCloseTo(adapted.shell.width);
    expect(names(adapted.plan, adapted.shell)).toEqual(names(custom, shell));
    expect(sum(roomsOf(adapted.plan, adapted.shell).map((r) => r.area))).toBe(72);
    expect(warnings(adapted.plan, adapted.shell).filter((m) => m.includes("traverse"))).toEqual([]);

    const all = layout.units.filter((u) => u.typology === "T3").length;
    const swap = ok(
      applyChange(saved, {
        operations: [{ action: "update_typology_distribution", changes: { T1: 0, T2: 0, T3: -all, T4: all, T5: 0 } }],
        preserveTotalUnits: true,
      }),
    );
    expect(swap.program.plans).toEqual([]);
    expect(swap.notes.join()).toContain("reprend le plan de départ");
  });

  it("refuse un plan incohérent ou un logement inconnu", () => {
    const outside = { ...custom, walls: [{ id: "w1", x1: 40, y1: 0, x2: 40, y2: 3 }], doors: [] };
    expect(save(program, [unit.unitId], outside)).toMatchObject({ ok: false, code: "invalid_plan" });
    expect(save(program, [unit.unitId], { ...custom, walls: [] })).toMatchObject({ ok: false, code: "invalid_plan" });
    expect(save(program, ["inconnu"], custom)).toMatchObject({ ok: false, code: "invalid_plan" });
  });

  it("garde le même plan après un aller-retour de dimensions", () => {
    const wider = fitPlan(custom, { width: shell.width * 1.1, depth: shell.depth, flipped: !shell.flipped });
    const back = fitPlan(wider, shell);
    expect(back.walls.map((w) => w.x1)).toEqual(custom.walls.map((w) => expect.closeTo(w.x1, 1)));
    expect(back.doors).toHaveLength(custom.doors.length);
  });
});

describe("visite", () => {
  it("on se tient dans la pièce, à un endroit accessible, et l'on regarde vers la fenêtre", () => {
    for (const { unitId, label } of layout.units.slice(0, 14)) {
      const { shell, plan } = interiorOf(program, unitId, layout)!;
      const walls = solidWalls(plan);
      for (const room of roomsOf(plan, shell)) {
        const { at, heading, pitch } = viewpointOf(plan, shell, room);
        const where = `${label}, ${room.name}`;
        expect(room.cells.some((c) => at.x >= c.x0 && at.x <= c.x1 && at.y >= c.y0 && at.y <= c.y1), where).toBe(true);
        // Personne ne se retrouve dans un mur : rester sur place ne repousse pas le visiteur.
        const still = moveBody(walls, shell, at, 0, 0);
        expect(Math.hypot(still.x - at.x, still.y - at.y), where).toBeLessThan(0.01);
        expect(Math.abs(pitch), where).toBeLessThan(0.5);
        const window = room.openings.find((o) => o.side === "front");
        if (window && room.openings.length === 1) expect(Math.cos(heading), where).toBeGreaterThan(0);
      }
    }
  });
});
