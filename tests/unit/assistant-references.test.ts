import { describe, expect, it } from "vitest";
import { afterEdit, describeEdit, interpretInterior, nameSubject, usefulInside, type InteriorReply, type OpenUnit, type Subject } from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { planChanges } from "@/domain/design";
import { FACING, FURNITURE, inspectPlan, interiorOf, itemsIn, moveWall, planProblem, resettle, roomsOf, sectionsBetween, type Interior } from "@/domain/interior";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const program = programFromBrief(HORIZON_BRIEF, counterId());
const layout = layoutBuilding(program);
function opened(typology: string): OpenUnit {
  const unit = layout.units.find((u) => u.typology === typology)!;
  const { shell, plan } = interiorOf(program, unit.unitId, layout)!;
  return { saved: { shell, plan }, design: program.design, shell, plan, rooms: roomsOf(plan, shell), roomId: null };
}
const T3 = opened("T3");
const ask = (text: string, open: OpenUnit) => interpretInterior(text, layout.units, open);
type Edit = Extract<InteriorReply, { kind: "edit" }>;
/** Joue des phrases à la suite, et rend le logement après la dernière. */
function play(open: OpenUnit, ...phrases: string[]): { open: OpenUnit; last: Edit } {
  let last: Edit | null = null;
  for (const text of phrases) {
    const reply = ask(text, open);
    expect(reply?.kind, `${text} → ${JSON.stringify(reply && "text" in reply ? reply.text : reply)}`).toBe("edit");
    last = reply as Edit;
    expect(planProblem(last.plan)).toBeNull();
    open = afterEdit(open, last);
  }
  return { open, last: last! };
}
const room = (open: OpenUnit, name: string) => open.rooms.find((r) => r.name === name)!;
const on = (open: OpenUnit, subject: Subject | null): OpenUnit => ({ ...open, subject });
const roomOf = (open: OpenUnit, name: string) => on(open, { type: "room", id: room(open, name).id });
const areaOf = (open: OpenUnit, name: string) => room(open, name).area;

describe("parler de ce que l'on a choisi, ou de ce que l'on vient de changer", () => {
  it("une pièce : « peins-la », « agrandis-la », « c'est trop petit »", () => {
    const bedroom = roomOf(T3, "Chambre 1");
    for (const text of ["Peins-la en vert", "peins la en vert"]) expect(room(play(bedroom, text).open, "Chambre 1").paint).toBe("sage");
    for (const text of ["Agrandis-la", "C'est trop petit"]) expect(areaOf(play(bedroom, text).open, "Chambre 1")).toBeGreaterThan(areaOf(T3, "Chambre 1"));
    expect(itemsIn(play(bedroom, "Ajoute un fauteuil ici").open.plan, room(T3, "Chambre 1")).some((i) => i.type === "armchair")).toBe(true);
  });
  it("un meuble : « tourne-le », « remplace-le », « supprime-le »", () => {
    const added = play(T3, "Ajoute un bureau dans la chambre 2");
    const id = added.open.subject?.id;
    expect(added.open.subject?.type).toBe("item");
    const turned = play(added.open, "tourne-le").open;
    expect(turned.plan.items.find((i) => i.id === id)!.rotation).not.toBe(added.open.plan.items.find((i) => i.id === id)!.rotation);
    expect(play(turned, "supprime-le").open.plan.items.some((i) => i.id === id)).toBe(false);
  });
  it("une cloison : « supprime cette cloison », « perce une porte »", () => {
    const [shared] = sectionsBetween(T3.plan, T3.rooms, room(T3, "Chambre 1"), room(T3, "Chambre 2"));
    const wall = on(T3, { type: "wall", id: shared.wallId, along: (shared.section.from + shared.section.to) / 2 });
    expect(play(wall, "Supprime cette cloison").open.rooms).toHaveLength(T3.rooms.length - 1);
    expect(play(wall, "Perce une porte").open.plan.doors).toHaveLength(T3.plan.doors.length + 1);
    expect(nameSubject(wall)).toBe("Cloison chambre 1 / chambre 2");
  });
  it("sans rien de choisi, demande de quoi il s'agit", () => {
    for (const text of ["Peins-la en vert", "tourne-le"]) expect(ask(text, T3), text).toMatchObject({ kind: "message", text: expect.stringContaining("De quoi parlez-vous") });
  });
  it("la pièce que nomme la demande d'avant", () => {
    const { open } = play(T3, "Ferme la cuisine", "Peins-la en vert");
    expect(room(open, "Cuisine").paint).toBe("sage");
    expect(room(open, "Séjour").paint).not.toBe("sage");
  });
  it("« ce T3 » et « ce logement » restent le logement entier", () => {
    for (const text of ["Transforme ce T3 en T4", "Optimise ce logement"]) expect(ask(text, roomOf(T3, "Chambre 1"))?.kind, text).toBe("variants");
  });
});

describe("une pièce numérotée", () => {
  it("« la chambre 1 » d'un T2 est sa seule chambre", () => {
    const T2 = opened("T2");
    expect(areaOf(play(T2, "Agrandis la chambre 1").open, "Chambre")).toBeGreaterThan(areaOf(T2, "Chambre"));
    expect(ask("Peins la chambre 2 en vert", T2)).toMatchObject({ kind: "message", text: "Il n'y a pas de chambre 2 ici : la chambre seulement.", suggestions: ["Peins la chambre en vert"] });
  });
  it("une pièce qui n'existe pas est dite, avec celles qui existent", () => {
    const reply = ask("Agrandis la chambre 3", T3);
    expect(reply).toMatchObject({ kind: "message", text: "Il n'y a pas de chambre 3 ici : la chambre 1 et la chambre 2 seulement." });
    for (const text of (reply as { suggestions: string[] }).suggestions) expect(ask(text, T3)?.kind, text).toBe("edit");
  });
});

describe("les mots de tous les jours", () => {
  const living = (open: OpenUnit) => areaOf(open, "Séjour · Cuisine");
  it("« trop petite », « plus grande », « au détriment de » : changent la surface", () => {
    for (const text of ["La chambre 1 est trop petite", "La chambre 1 me semble un peu trop petite", "Rends la chambre 1 plus grande", "Je voudrais la chambre 1 plus grande"]) {
      expect(areaOf(play(T3, text).open, "Chambre 1"), text).toBeGreaterThan(areaOf(T3, "Chambre 1"));
    }
    expect(living(play(T3, "Le séjour est trop petit").open)).toBeGreaterThan(living(T3));
    expect(living(play(T3, "Le séjour est trop grand").open)).toBeLessThan(living(T3));
    for (const text of ["Agrandis la chambre 1 au détriment du séjour", "Agrandis la chambre 1 en prenant sur le séjour"]) expect(living(play(T3, text).open), text).toBeLessThan(living(T3));
    expect(ask("Je veux une plus grande chambre", T3)).toMatchObject({ kind: "message", suggestions: ["Agrandis la chambre 1", "Agrandis la chambre 2"] });
  });
  it("une couleur ou un meuble à préciser : la question, avec des réponses qui marchent", () => {
    for (const text of ["Change la couleur du séjour", "Tourne le lit"]) {
      const reply = ask(text, T3) as { kind: string; suggestions: string[] };
      expect(reply.kind, text).toBe("message");
      expect(reply.suggestions.length).toBeGreaterThan(1);
      for (const suggestion of reply.suggestions) play(T3, suggestion);
    }
    expect(room(play(T3, "Change la couleur de la chambre 1 en vert").open, "Chambre 1").paint).toBe("sage");
    const id = play(T3, "Tourne le lit de la chambre 1").open.subject!.id;
    expect(itemsIn(T3.plan, room(T3, "Chambre 1")).some((i) => i.id === id)).toBe(true);
  });
  it("« plus de rangements » cherche où en mettre", () => {
    for (const text of ["Plus de rangements", "Il n'y a pas assez de rangements"]) expect(ask(text, T3)?.kind, text).toBe(ask("Ajoute des rangements", T3)!.kind);
    expect(ask("Plus de rangements", T3)).not.toMatchObject({ text: expect.stringContaining("De quoi") });
  });
});

describe("continuer et corriger", () => {
  it("« encore » refait le même geste, « comme avant » le défait", () => {
    const once = play(T3, "Agrandis le séjour");
    const twice = play(once.open, "encore");
    const living = (open: OpenUnit) => areaOf(open, "Séjour · Cuisine");
    expect(living(once.open)).toBeGreaterThan(living(T3));
    expect(living(twice.open)).toBeGreaterThan(living(once.open));
    for (const text of ["non remets comme avant", "C'était mieux avant", "Annule"]) expect(ask(text, once.open), text).toEqual({ kind: "undo" });
  });
  it("« plutôt … » repart du plan d'avant la demande", () => {
    const blue = play(T3, "Peins la chambre 1 en vert", "Plutôt en bleu");
    expect(room(blue.open, "Chambre 1").paint).toBe("sky");
    expect(blue.last.base).toBe(T3.plan);
    const first = play(T3, "Agrandis le séjour");
    const other = first.last.suggestions!.find((s) => s.startsWith("Plutôt"))!;
    const corrected = play(first.open, other);
    expect(corrected.last.base).toBe(T3.plan);
    expect(areaOf(corrected.open, "Séjour · Cuisine")).toBeGreaterThan(areaOf(T3, "Séjour · Cuisine"));
  });
  it("« pareil pour la chambre 2 »", () => {
    const { open } = play(T3, "Peins la chambre 1 en vert", "pareil pour la chambre 2");
    expect(["Chambre 1", "Chambre 2"].map((n) => room(open, n).paint)).toEqual(["sage", "sage"]);
  });
});

describe("agrandir une pièce", () => {
  const warnings = (plan: Interior) => inspectPlan(plan, T3.shell).filter((i) => i.level === "warning");
  it("préfère le déplacement qui ne dégrade rien", () => {
    const { open, last } = play(T3, "Agrandis la chambre 1");
    expect(last.text).toMatch(/^La chambre 1 gagne .* m² : la cloison avec .* recule de \d+ cm\./);
    expect(describeEdit(T3, last).alerts).toEqual([]);
    expect(warnings(open.plan).length).toBeLessThanOrEqual(warnings(T3.plan).length);
  });
  it("« réduis » réduit toujours, même une pièce en L", () => {
    for (const typology of ["T2", "T3", "T4"]) {
      const open = opened(typology);
      for (const { name, kind } of open.rooms.filter((r) => r.kind === "entrance" || r.kind === "bedroom")) {
        const said = kind === "entrance" ? "l'entrée" : `la ${name.toLowerCase()}`;
        for (const [order, sign] of [["Agrandis", 1], ["Réduis", -1]] as const) {
          const reply = ask(`${order} ${said}`, open);
          if (reply?.kind !== "edit") continue;
          expect(Math.sign(areaOf(afterEdit(open, reply), name) - areaOf(open, name)), `${typology}, ${order} ${said}`).toBe(sign);
        }
      }
    }
  });
  it("les meubles gênés suivent, sans changer de pièce ni disparaître", () => {
    const [shared] = sectionsBetween(T3.plan, T3.rooms, room(T3, "Chambre 1"), room(T3, "Entrée"));
    const moved = moveWall(T3.plan, T3.shell, shared.wallId, shared.section.line - 0.4);
    const settled = resettle(T3.plan, moved, T3.shell);
    const furniture = (plan: Interior) => inspectPlan(plan, T3.shell).filter((i) => i.code === "furniture").length;
    expect([furniture(moved), furniture(settled)]).toEqual([2, 0]);
    expect(settled.items.map((i) => `${i.id} ${i.type}`)).toEqual(T3.plan.items.map((i) => `${i.id} ${i.type}`));
    expect(settled.walls).toBe(moved.walls);
    // Rien ne gênait : rien ne bouge.
    expect(resettle(T3.plan, T3.plan, T3.shell)).toBe(T3.plan);
  });
  it("un meuble adossé à la cloison qui recule la suit", () => {
    const followed: string[] = [];
    for (const typology of ["T2", "T3", "T4"]) {
      const before = opened(typology);
      const after = play(before, "Agrandis la chambre 1").open;
      for (const wall of before.plan.walls.filter((w) => w.x1 === w.x2)) {
        const shift = after.plan.walls.find((w) => w.id === wall.id)!.x1 - wall.x1;
        if (shift === 0) continue;
        for (const item of before.plan.items.filter((i) => FACING[i.rotation].x * shift < 0 && Math.min(wall.y1, wall.y2) < i.y && i.y < Math.max(wall.y1, wall.y2))) {
          const gap = (wall.x1 - item.x) / -FACING[item.rotation].x - FURNITURE[item.type].depth / 2;
          if (Math.abs(gap) > 0.06 || /^(?:dining|plant|lamp|rug)/.test(item.type)) continue;
          expect(after.plan.items.find((i) => i.id === item.id)!.x - item.x, `${typology}, ${item.type}`).toBeCloseTo(shift, 1);
          followed.push(`${typology} ${item.type}`);
        }
      }
    }
    expect(followed).toEqual(expect.arrayContaining(["T2 wardrobe", "T2 console"]));
  });
});

describe("montrer ce qui a changé", () => {
  const changed = (open: OpenUnit, plan: Interior) => planChanges({ shell: open.shell, plan: open.plan }, { shell: open.shell, plan });
  it("les surfaces des pièces touchées, et elles seules", () => {
    const { last } = play(T3, "Agrandis le séjour de 2 m²");
    const { rows, text, unit, finishes } = describeEdit(T3, last);
    expect(unit).toBe(T3.shell.label);
    expect(text).toBe(last.text);
    expect(finishes).toBe(false);
    const living = rows.find((r) => r.label === "Séjour · Cuisine")!;
    expect(living.after! - living.before!).toBeCloseTo(2, 0);
    for (const r of rows) expect(Math.abs(r.after! - r.before!)).toBeGreaterThan(0.04);
  });
  it("une couleur ne change aucune surface, et se regarde en 3D", () => {
    const { last } = play(T3, "Peins la chambre 1 en vert");
    expect(describeEdit(T3, last)).toMatchObject({ rows: [], alerts: [], finishes: true });
    expect(changed(T3, last.plan)).toMatchObject({ walls: [], doorIds: [], itemIds: [], refinishedIds: [room(T3, "Chambre 1").id] });
  });
  it("les cloisons nouvelles et les meubles ajoutés", () => {
    expect(changed(T3, play(T3, "Ferme la cuisine").last.plan).walls.length).toBeGreaterThan(0);
    const { last } = play(T3, "Ajoute un fauteuil dans la chambre 2");
    expect(changed(T3, last.plan).itemIds).toEqual([last.plan.items.find((i) => i.type === "armchair" && !T3.plan.items.some((o) => o.id === i.id))!.id]);
  });
  it("ne répète pas les défauts qui existaient déjà", () => {
    const { open } = play(T3, "Agrandis le séjour", "encore", "encore");
    const { last } = play(open, "Peins la chambre 1 en vert");
    expect(describeEdit(open, last).alerts).toEqual([]);
  });
});

it("les idées proposées dans un logement marchent toutes, quel que soit le choix", () => {
  for (const typology of ["T2", "T3", "T4"]) {
    const open = opened(typology);
    const [section] = sectionsBetween(open.plan, open.rooms, open.rooms[0], open.rooms[1]);
    const subjects: (Subject | null)[] = [
      null,
      ...open.rooms.map((r): Subject => ({ type: "room", id: r.id })),
      { type: "item", id: open.plan.items[0].id },
      { type: "door", id: open.plan.doors[0].id },
      ...(section ? [{ type: "wall" as const, id: section.wallId, along: (section.section.from + section.section.to) / 2 }] : []),
    ];
    for (const subject of subjects) {
      const ideas = usefulInside(on(open, subject));
      expect(ideas.length, JSON.stringify(subject)).toBeLessThanOrEqual(3);
      for (const text of ideas) expect(ask(text, on(open, subject))?.kind, `${typology} ${JSON.stringify(subject)} : ${text}`).toBe("edit");
    }
  }
});
