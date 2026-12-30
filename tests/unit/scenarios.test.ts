import { describe, expect, it } from "vitest";
import {
  interpretLocally,
  interpretationSchema,
  parseEntries,
  reconcileEntries,
  replyToScenario,
  replyToVariants,
  type Entry,
  type Interpretation,
} from "@/domain/assistant";
import { applyChange, compareAll, isDifferent, proposeVariants } from "@/domain/changes";
import { TYPOLOGIES, buildProgram, checkProgram, computeMetrics, type Program } from "@/domain/program";
import {
  HORIZON_BRIEF,
  MAX_SCENARIOS,
  MemoryScenarioStore,
  newScenarioRecord,
  nextScenarioNames,
  programFromBrief,
  scenarioService,
  type Scenario,
} from "@/domain/projects";
import { randomSpec, seededRandom } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF);
const mixOf = (program: Program) => TYPOLOGIES.map((t) => computeMetrics(program).byTypology[t].count);
const apply = (program: Program, request: Parameters<typeof applyChange>[1]) => {
  const result = applyChange(program, request);
  if (!result.ok) throw new Error(result.message);
  return result.program;
};
const scenario = (name: string, program: Program, isMain = false): Scenario => {
  const record = newScenarioRecord({ id: crypto.randomUUID(), name, summary: "Création", prompt: null, program });
  return { id: record.id, name, isMain, revision: record.revisions[0] };
};

const [a, b, family] = [
  scenario("Scénario A", horizon, true),
  scenario("Scénario B", apply(horizon, proposeVariants(horizon, 1)[0].request)),
  scenario("Option familiale", apply(horizon, proposeVariants(horizon, 2)[1].request)),
];
const scenarios = [a, b, family];
const known = scenarios.map((s) => ({ name: s.name, isMain: s.isMain, isActive: s.id === a.id }));
const understand = (text: string) => {
  const result = interpretLocally(text, horizon, known);
  if (result) expect(interpretationSchema.parse(result)).toEqual(result);
  return result;
};

describe("variantes proposées par le moteur", () => {
  it("donne trois pistes contrastées pour la Résidence Horizon", () => {
    const ideas = proposeVariants(horizon, 3);
    expect(ideas.map((i) => i.title)).toEqual(["Davantage de T3", "Davantage de T4", "Davantage de T2"]);
    expect(ideas.map((i) => mixOf(apply(horizon, i.request)))).toEqual([
      [0, 5, 25, 10, 0],
      [0, 10, 15, 15, 0],
      [0, 15, 15, 10, 0],
    ]);
  });

  it("ne propose jamais une piste déjà enregistrée", () => {
    const first = proposeVariants(horizon, 3).map((i) => apply(horizon, i.request));
    const next = proposeVariants(horizon, 3, first).map((i) => mixOf(apply(horizon, i.request)).join());
    expect(next).toHaveLength(3);
    for (const program of first) expect(next).not.toContain(mixOf(program).join());
  });

  it("reste valable pour 400 programmes au hasard", () => {
    const random = seededRandom(4);
    for (let i = 0; i < 400; i++) {
      const program = buildProgram(randomSpec(random));
      const total = program.units.length;
      const ideas = proposeVariants(program, 4);
      expect(ideas.length).toBeGreaterThanOrEqual(1);
      const results = ideas.map((idea) => apply(program, idea.request));
      for (const result of results) {
        expect(result.units).toHaveLength(total);
        expect(result.floorCount).toBe(program.floorCount);
        // Une piste ne crée pas de nouveau point de vigilance sur les étages.
        const floors = (p: Program) => checkProgram(computeMetrics(p)).filter((w) => w.ruleId.includes("floor")).length;
        expect(floors(result)).toBeLessThanOrEqual(floors(program));
      }
      expect(new Set([program, ...results].map((p) => mixOf(p).join())).size).toBe(ideas.length + 1);
    }
  });

  it("respecte un total de logements fixé", () => {
    expect(proposeVariants({ ...horizon, lockedTotalUnits: 40 }, 3)).toHaveLength(3);
  });
});

describe("comparaison de plusieurs programmes", () => {
  it("aligne les valeurs de chaque scénario", () => {
    const rows = compareAll(scenarios.map((s) => s.revision.program));
    const row = (key: string) => rows.find((r) => r.key === key)!;
    expect(row("T2").values).toEqual([10, 5, 10]);
    expect(row("area").values).toEqual([2590, 2680, 2675]);
    expect(isDifferent(row("total"))).toBe(false);
    expect(isDifferent(row("T3"))).toBe(true);
    expect(row("amount").values).toEqual([null, null, null]);
  });
  it("calcule le montant de chacun quand le prix est renseigné", () => {
    const [p, q] = [horizon, b.revision.program].map((program) => ({ ...program, pricePerSqm: 1000 }));
    expect(compareAll([p, q]).find((r) => r.key === "amount")!.values).toEqual([2_590_000, 2_680_000]);
  });
});

describe("noms des scénarios", () => {
  it("prend la lettre suivante, sans doublon", () => {
    expect(nextScenarioNames(["Scénario A"], 3)).toEqual(["Scénario B", "Scénario C", "Scénario D"]);
    expect(nextScenarioNames(["Programme initial", "scénario b"], 1)).toEqual(["Scénario C"]);
    expect(nextScenarioNames(["Scénario A", "Scénario B", "Option familiale"], 1)).toEqual(["Scénario C"]);
    expect(nextScenarioNames(["Scénario Z"], 1)).toEqual(["Scénario A"]);
    expect(nextScenarioNames(["Scénario A", "Scénario C"], 2)).toEqual(["Scénario D", "Scénario E"]);
  });
});

describe("demandes sur les scénarios, sans IA", () => {
  const generate = (count: number): Interpretation => ({ kind: "variants", count, items: [] });
  const copy: Interpretation = { kind: "variants", count: 1, items: [{ title: null, request: null }] };
  const command = (action: "open" | "compare" | "set_main" | "manage", ...names: string[]): Interpretation => ({
    kind: "scenario", action, names,
  });

  it.each<[string, Interpretation]>([
    ["Propose-moi trois variantes de programmation.", generate(3)],
    ["Propose-moi trois variantes", generate(3)],
    ["Peux-tu me proposer 2 autres scénarios ?", generate(2)],
    ["Génère plusieurs scénarios", generate(3)],
    ["Donne-moi des variantes pour ce projet", generate(3)],
    ["Trois variantes s'il te plaît", generate(3)],
    ["Propose une autre variante", generate(1)],
    ["Crée trois scénarios", generate(3)],
    ["Crée un scénario", copy],
    ["Crée un nouveau scénario", copy],
    ["Nouvelle variante", copy],
    ["Duplique ce scénario", copy],
    ["Copie le programme actuel", copy],
    ["Compare les scénarios", command("compare")],
    ["Compare tous les scénarios entre eux", command("compare")],
    ["Montre-moi les scénarios", command("compare")],
    ["Quels sont les scénarios de ce projet ?", command("compare")],
    ["Compare les trois variantes", command("compare")],
    ["Compare les scénarios A et B", command("compare", "a", "b")],
    ["Compare le scénario A avec le scénario B", command("compare", "a", "b")],
    ["Compare avec le scénario B", command("compare", "b")],
    ["Compare les scénarios A, B et option familiale", command("compare", "a", "b", "option familiale")],
    ["Ouvre le scénario B", command("open", "b")],
    ["Passe au scénario B.", command("open", "b")],
    ["Montre-moi la variante B", command("open", "b")],
    ["Reviens au scénario A", command("open", "a")],
    ["Affiche le scénario option familiale", command("open", "option familiale")],
    ["Reviens au scénario principal", command("open", "principal")],
    ["Définis le scénario B comme principal", command("set_main", "b")],
    ["Choisis la variante B comme scénario principal", command("set_main", "b")],
    ["Le scénario B devient le principal", command("set_main", "b")],
    ["Définis ce scénario comme principal", command("set_main")],
    ["Retiens le scénario B", command("set_main", "b")],
    ["Supprime le scénario B", command("manage")],
    ["Renomme ce scénario en Option 2", command("manage")],
  ])("%s", (text, expected) => expect(understand(text)).toEqual(expected));

  it.each<[string, number[]]>([
    ["Crée un scénario avec 8 T2, 22 T3 et 10 T4", [0, 8, 22, 10, 0]],
    ["Crée un scénario C avec 8 T2, 22 T3 et 10 T4", [0, 8, 22, 10, 0]],
    ["Prépare une variante où on remplace cinq T2 par cinq T3", [0, 5, 25, 10, 0]],
    ["Crée un scénario avec 5 T4 de plus", [0, 10, 20, 15, 0]],
    ["Remplace 2 T2 par 2 T3 dans un nouveau scénario", [0, 8, 22, 10, 0]],
    ["Crée un scénario : ajoute 5 T4", [0, 10, 20, 15, 0]],
  ])("décrit un scénario précis : %s", (text, mix) => {
    const result = understand(text);
    if (result?.kind !== "variants") throw new Error(JSON.stringify(result));
    expect(mixOf(apply(horizon, result.items[0].request!))).toEqual(mix);
  });

  it.each([
    ["Crée un scénario avec 5 T4", "variants"],
    ["Crée un scénario avec plus de T4", "variants"],
    ["Dans le scénario B, remplace 2 T2 par 2 T3", "scenario"],
    ["Quelle est la surface du scénario B ?", "scenario"],
    ["Propose-moi 12 variantes", "variants"],
    ["Crée un scénario B avec 8 T2, 22 T3 et 10 T4", "variants"],
  ])("demande une précision, avec des pistes comprises : %s", (text, kind) => {
    const result = understand(text);
    if (result?.kind !== "clarify") throw new Error(JSON.stringify(result));
    expect(result.suggestions.length).toBeGreaterThan(0);
    for (const s of result.suggestions) expect(understand(s)?.kind).toBe(kind);
  });

  it("comprend les demandes qui citent le scénario affiché", () => {
    expect(understand("Dans ce scénario, remplace 5 T2 par 5 T3")?.kind).toBe("change");
    expect(understand("Dans le scénario A, ajoute 3 T4")?.kind).toBe("change");
    expect(understand("Quelle est la surface habitable de ce scénario ?")?.kind).toBe("question");
    expect(understand("Quelle est la surface habitable du scénario A ?")?.kind).toBe("question");
  });

  it.each(["Passe le scénario B à 4 niveaux", "Propose trois variantes avec des balcons", "Crée un scénario plus beau"])(
    "ne devine pas : %s",
    (text) => expect(["clarify", undefined]).toContain(understand(text)?.kind),
  );
});

describe("variantes orientées vers une typologie, sans IA", () => {
  it.each([
    ["Propose-moi trois variantes avec plus de T4", "T4", 3],
    ["Propose des variantes avec davantage de logements familiaux", "T4", 3],
    ["Propose-moi une variante avec plus de T2", "T2", 1],
  ] as const)("%s", (text, target, count) => {
    const result = interpretLocally(text, horizon);
    if (result?.kind !== "variants") throw new Error(JSON.stringify(result));
    expect(result.items).toHaveLength(count);
    const programs = result.items.map((item) => apply(horizon, item.request!));
    for (const program of programs) {
      expect(program.units).toHaveLength(40);
      expect(computeMetrics(program).byTypology[target].count).toBeGreaterThan(10);
      expect(checkProgram(computeMetrics(program))).toEqual([]);
    }
    // Toutes différentes les unes des autres.
    expect(new Set(programs.map((program) => mixOf(program).join())).size).toBe(count);
  });
});

describe("réponses sur les scénarios", () => {
  const ask = (text: string, active = a, all: Scenario[] = scenarios) => {
    const result = interpretLocally(text, active.revision.program, all.map((s) => ({ name: s.name, isMain: s.isMain, isActive: s.id === active.id })));
    if (result?.kind === "variants") return replyToVariants(result, { scenarios: all, active });
    if (result?.kind === "scenario") return replyToScenario(result, { scenarios: all, active });
    throw new Error(JSON.stringify(result));
  };

  it("chiffre trois variantes sans rien créer", () => {
    const reply = ask("Propose-moi trois variantes", a, [a]);
    if (reply.kind !== "variants") throw new Error(reply.kind);
    expect(reply.items.map((i) => [i.name, i.title, i.summary, i.totalUnits, i.habitableArea])).toEqual([
      ["Scénario B", "Davantage de T3", "5 T2 en moins, 5 T3 en plus", 40, 2680],
      ["Scénario C", "Davantage de T4", "5 T3 en moins, 5 T4 en plus", 40, 2675],
      ["Scénario D", "Davantage de T2", "5 T2 en plus, 5 T3 en moins", 40, 2500],
    ]);
  });

  it("écarte une variante impossible en expliquant pourquoi", () => {
    const zero = { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0 };
    const change = (T2: number) => ({ operations: [{ action: "update_typology_distribution" as const, changes: { ...zero, T2 } }], preserveTotalUnits: false });
    const reply = replyToVariants(
      { kind: "variants", count: 2, items: [{ title: "Sans T2", request: change(-12) }, { title: "Plus de T2", request: change(2) }] },
      { scenarios: [a], active: a },
    );
    if (reply.kind !== "variants") throw new Error(reply.kind);
    expect(reply.items.map((i) => [i.name, i.title])).toEqual([["Scénario B", "Plus de T2"]]);
    expect(reply.notes[0]).toContain("« Sans T2 » est écartée. Impossible de retirer 12 T2");
  });

  it("s'arrête au nombre maximal de scénarios", () => {
    const full = [a, ...Array.from({ length: MAX_SCENARIOS - 1 }, (_, i) => scenario(`Variante ${i}`, horizon))];
    expect(ask("Propose-moi trois variantes", a, full)).toMatchObject({ kind: "message", text: expect.stringContaining("le maximum") });
    const almost = ask("Propose-moi trois variantes", a, full.slice(0, -1));
    if (almost.kind !== "variants") throw new Error(almost.kind);
    expect(almost.items).toHaveLength(1);
    expect(almost.notes).toContain("1 piste sur les 3 demandées : un projet est limité à 8 scénarios.");
  });

  it("ouvre, compare et explique", () => {
    expect(ask("Ouvre le scénario B")).toMatchObject({ kind: "navigate", to: { type: "scenario", id: b.id } });
    expect(ask("Ouvre le scénario A")).toMatchObject({ kind: "message", text: "« Scénario A » est déjà affiché." });
    expect(ask("Ouvre le scénario Z")).toMatchObject({ kind: "message", text: expect.stringContaining("Je ne trouve pas de scénario « Z »") });
    expect(ask("Compare les scénarios")).toMatchObject({ kind: "navigate", to: { type: "comparison" } });
    expect(ask("Compare les scénarios", a, [a])).toMatchObject({ kind: "message" });
    expect(ask("Compare avec le scénario B")).toMatchObject({
      kind: "message",
      text: "De « Scénario A » à « Scénario B » : 5 T2 en moins, 5 T3 en plus.",
      table: { before: "Scénario A", after: "Scénario B" },
    });
  });

  it("propose de changer de scénario principal, sans l'appliquer", () => {
    expect(ask("Retiens le scénario B")).toMatchObject({
      kind: "proposal",
      proposal: { action: { type: "main", scenarioId: b.id }, summary: "« Scénario B » devient le scénario principal" },
    });
    expect(ask("Définis ce scénario comme principal", b)).toMatchObject({ kind: "proposal" });
    expect(ask("Définis ce scénario comme principal")).toMatchObject({ kind: "message" });
  });

  it("retrouve des variantes créées que la conversation n'avait pas notées", () => {
    const reply = ask("Propose-moi trois variantes", a, [a]);
    if (reply.kind !== "variants") throw new Error(reply.kind);
    const entry: Entry = {
      id: 0, ...reply, prompt: "Propose-moi trois variantes", scenarioId: a.id, baseRevisionId: a.revision.id,
      status: "pending", created: [], applied: null, byAi: false,
    };
    expect(parseEntries(JSON.parse(JSON.stringify([entry])))).toEqual([entry]);
    expect(reconcileEntries([entry], [], [{ id: reply.items[1].id }])).toMatchObject([{ status: "accepted", created: [reply.items[1].id] }]);
    expect(reconcileEntries([entry], [], [a])).toEqual([entry]);
  });
});

describe("opérations sur les scénarios", () => {
  const start = () => {
    const record = newScenarioRecord({ id: crypto.randomUUID(), name: "Scénario A", summary: "Création du projet", prompt: null, program: horizon }, { isMain: true });
    const store = new MemoryScenarioStore([record]);
    return { record, service: scenarioService(store, crypto.randomUUID()) };
  };

  it("modifie un scénario sans toucher aux autres", async () => {
    const { record, service } = start();
    const [idea] = proposeVariants(horizon, 1);
    const id = crypto.randomUUID();
    const created = await service.create({
      scenarioId: record.id, revisionId: record.currentId, prompt: "Propose une variante",
      drafts: [{ id, name: "Scénario B", request: idea.request }],
    });
    if (created.status !== "saved") throw new Error(created.message);
    expect(created.scenarios.map((s) => mixOf(s.revision.program))).toEqual([[0, 10, 20, 10, 0], [0, 5, 25, 10, 0]]);

    const request = { operations: [{ action: "set_floor_count" as const, floorCount: 4 }], preserveTotalUnits: true };
    const commit = await service.commit({
      scenarioId: id, baseRevisionId: created.scenarios[1].revision.id, action: { type: "change", request }, prompt: null,
    });
    expect(commit).toMatchObject({ status: "saved", revision: { number: 2 } });
    expect(await service.open(record.id)).toMatchObject({ scenario: { revision: { number: 1, program: { floorCount: 3 } } } });
    expect(await service.open(id)).toMatchObject({ scenario: { revision: { number: 2, program: { floorCount: 4 } } } });
  });

  it("explique chaque refus", async () => {
    const { record, service } = start();
    const base = { scenarioId: record.id, revisionId: record.currentId, prompt: null };
    const draft = (name: string) => ({ id: crypto.randomUUID(), name, request: null });
    const message = async (result: Promise<{ status: string; message?: string }>) => (await result).message;
    expect(await message(service.create({ ...base, revisionId: crypto.randomUUID(), drafts: [draft("B")] }))).toContain("version de départ");
    expect(await message(service.create({ ...base, drafts: [{ ...draft("B"), name: " " }] }))).toContain("pas valide");
    expect(await message(service.create({ ...base, drafts: Array.from({ length: 8 }, (_, i) => draft(`V${i}`)) }))).toContain("limité à 8");
    expect(await message(service.remove(record.id))).toContain("principal");
    expect(await message(service.rename(record.id, ""))).toContain("Donnez un nom");
    expect(await message(service.setMain(crypto.randomUUID()))).toContain("n'existe plus");
    expect(await message(service.open(crypto.randomUUID()))).toContain("n'existe plus");
  });
});
