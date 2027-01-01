import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startFromSite, type Entry } from "@/domain/assistant";
import { applyChange, workingAssumptions, type Operation } from "@/domain/changes";
import { DEFAULT_DESIGN, proposeVariants } from "@/domain/design";
import { divideRoom, drawWall, interiorOf, measuredArea, placeOpening, roomsOf, startSurvey, type Interior, type Surveyed } from "@/domain/interior";
import type { Program } from "@/domain/program";
import { scenarioService, toBackup, type NewScenario } from "@/domain/projects";
import { newSite, rectangle } from "@/domain/site";
import { LocalUsageStore, SupabaseUsageStore } from "@/server/ai/usage";
import { LocalProjectRepository } from "@/server/projects/local-repository";
import type { ProjectRepository } from "@/server/projects/repository";
import { SupabaseProjectRepository } from "@/server/projects/supabase-repository";
import { anonymous, hasSupabase, horizon, newColleague, newUser } from "./helpers";

const call = { model: "test", inputTokens: 1000, cachedInputTokens: 200, outputTokens: 50, costUsd: 0.0005 };
const draft = (name: string): NewScenario => ({
  id: crypto.randomUUID(), name, summary: `Création de ${name}`, prompt: "Propose-moi trois variantes", program: horizon().program,
});
const talk = (text: string): Entry[] => [{ id: 0, kind: "user", text }];

/** Les deux stockages doivent se comporter exactement de la même façon. */
function repositoryContract(open: () => Promise<ProjectRepository>) {
  let repository: ProjectRepository;
  beforeAll(async () => {
    repository = await open();
  });

  it("enregistre un projet et le relit à l'identique", async () => {
    const project = horizon();
    const id = await repository.create(project);
    const saved = await repository.get(id);
    expect(saved).toMatchObject({
      id,
      name: "Résidence Horizon",
      city: "Ville fictive",
      isDemo: false,
      lastOpenedAt: null,
      mainScenario: { name: "Scénario A", isMain: true, revision: { number: 1 } },
      scenarioCount: 1,
    });
    expect(saved!.mainScenario.revision.program).toEqual(project.program);
    expect((await repository.list()).map((p) => p.id)).toContain(id);
  });

  it("enregistre un projet étudié à partir de son terrain : consignes, sources et scénarios", async () => {
    const requirements = [
      { id: "h", subject: "height" as const, typology: null, min: null, max: 13, text: "", level: "required" as const, source: { kind: "document" as const, label: "Essai zone U1", quote: "Hauteur maximale 13 m", page: 2, date: "2025-03-14" } },
      ...workingAssumptions([]).filter((r) => r.subject !== "floors"),
    ];
    const start = startFromSite({ ...horizon().program, requirements, site: newSite({ outline: rectangle(48, 66), assumedShape: false, latitude: 50.6 }, requirements) });
    if (!start.ok) throw new Error(start.message);
    const id = await repository.create({ ...horizon(), program: start.program });
    const main = (await repository.get(id))!.mainScenario;
    expect(main.revision.program).toEqual(start.program);
    expect(main.revision.program.requirements.find((r) => r.id === "h")).toEqual(requirements[0]);

    const service = scenarioService(repository, id);
    const created = await service.create({ scenarioId: main.id, revisionId: main.revision.id, drafts: start.drafts, prompt: "Étude du terrain" });
    expect(created.status).toBe("saved");
    const scenarios = await repository.scenarios(id);
    expect(scenarios).toHaveLength(start.drafts.length + 1);
    expect(new Set(scenarios.map((s) => s.revision.program.site!.kind)).size).toBe(scenarios.length);

    // Une demande qui enfreint une consigne obligatoire est refusée par le serveur aussi.
    const refused = await service.commit({
      scenarioId: main.id, baseRevisionId: main.revision.id, prompt: null,
      action: { type: "change", request: { operations: [{ action: "set_floor_count", floorCount: 9 }], preserveTotalUnits: true } },
    });
    expect(refused).toMatchObject({ status: "error", message: expect.stringMatching(/hauteur/i) });
  });

  it("retrouve les démonstrations de l'utilisateur, et elles seules", async () => {
    const project = await repository.create(horizon());
    const demo = await repository.create({ ...horizon(), isDemo: true });
    const demos = await repository.ownDemos();
    expect(demos).toContain(demo);
    expect(demos).not.toContain(project);
    await repository.delete(demo);
  });

  it("retient la dernière ouverture sans changer la date de modification", async () => {
    const id = await repository.create(horizon());
    const before = (await repository.get(id))!;
    await repository.markOpened(id);
    await repository.markOpened(id);
    const after = (await repository.get(id))!;
    expect(after.lastOpenedAt).not.toBeNull();
    expect(after.updatedAt).toBe(before.updatedAt);
  });

  describe("nouvelle version du programme", () => {
    const change = (program: Program, area: number) => {
      const result = applyChange(program, {
        operations: [{ action: "set_typology_area", typology: "T2", area }],
        preserveTotalUnits: true,
      });
      if (!result.ok) throw new Error(result.message);
      return { summary: `T2 à ${area} m²`, prompt: `Passe les T2 à ${area} m²`, program: result.program };
    };
    const open = async () => (await repository.get(await repository.create(horizon())))!;

    it("ajoute une version et la rend courante", async () => {
      const project = await open();
      const { id: scenarioId, revision } = project.mainScenario;
      const input = change(revision.program, 45);
      const saved = await repository.addRevision(project.id, scenarioId, { baseRevisionId: revision.id, ...input });
      if (saved.status !== "saved") throw new Error(saved.status);
      expect(saved.revision).toMatchObject({ number: 2, ...input });
      const reloaded = (await repository.get(project.id))!;
      expect(reloaded.mainScenario.revision).toEqual(saved.revision);
      expect(reloaded.updatedAt > project.updatedAt).toBe(true);
    });

    it("n'en garde qu'une si deux personnes valident en même temps", async () => {
      const project = await open();
      const { id: scenarioId, revision } = project.mainScenario;
      const attempts = [44, 45, 46].map((area) =>
        repository.addRevision(project.id, scenarioId, { baseRevisionId: revision.id, ...change(revision.program, area) }),
      );
      // Une ouverture simultanée ne doit pas faire perdre la version enregistrée.
      const [results] = await Promise.all([Promise.all(attempts), repository.markOpened(project.id)]);
      expect(results.map((r) => r.status).sort()).toEqual(["conflict", "conflict", "saved"]);
      const reloaded = (await repository.get(project.id))!;
      expect(reloaded.mainScenario.revision.number).toBe(2);
      expect(reloaded.lastOpenedAt).not.toBeNull();
    });

    it("enregistre l'aménagement d'un logement et le relit à l'identique", async () => {
      const project = await open();
      const { id: scenarioId, revision } = project.mainScenario;
      const [unit, other] = revision.program.units;
      const { shell, plan } = interiorOf(revision.program, unit.id)!;
      const kitchen = roomsOf(plan, shell).find((r) => r.labels.length > 1)!;
      const custom = divideRoom(plan, shell, kitchen.id)!.plan;
      const save = (unitIds: string[], baseRevisionId = revision.id) =>
        scenarioService(repository, project.id).commit({
          scenarioId, baseRevisionId, prompt: null,
          action: { type: "change", request: { operations: [{ action: "set_unit_plan", unitIds, plan: custom }], preserveTotalUnits: false } },
        });
      expect(await save([unit.id, other.id])).toMatchObject({ status: "saved" });
      const { program } = (await repository.get(project.id))!.mainScenario.revision;
      expect(program.plans).toMatchObject([{ unitIds: [unit.id, other.id] }]);
      expect(interiorOf(program, unit.id)!.plan).toEqual(custom);
      expect(program.units).toEqual(revision.program.units);
      expect(await save(["logement-inconnu"], (await repository.get(project.id))!.mainScenario.revision.id)).toMatchObject({ status: "error" });
    });

    it("transforme un T2 en T3, garde les règles du projet et refuse un plan bloqué", async () => {
      const project = await open();
      const { id: scenarioId, revision } = project.mainScenario;
      const commit = async (operation: Operation) => {
        const current = (await repository.get(project.id))!.mainScenario.revision;
        return scenarioService(repository, project.id).commit({
          scenarioId, baseRevisionId: current.id, prompt: null,
          action: { type: "change", request: { operations: [operation], preserveTotalUnits: false } },
        });
      };
      const unit = revision.program.units.find((u) => u.typology === "T2")!;
      const { shell, plan } = interiorOf(revision.program, unit.id)!;
      const goal = { kind: "convert", typology: "T3" } as const;
      const [variant] = proposeVariants({ shell, plan }, goal, revision.program.design);
      const convert: Operation = { action: "set_unit_plan", unitIds: [unit.id], plan: variant.plan, typology: "T3", envelope: variant.shell.envelope };

      // Avec des chambres de 9 m² obligatoires, le serveur refuse ; avec un simple avertissement, il enregistre.
      const strict = { ...DEFAULT_DESIGN, rules: { bedroom: { level: "blocking" as const } } };
      expect(await commit({ action: "set_design_rules", design: strict })).toMatchObject({ status: "saved" });
      expect(await commit(convert)).toMatchObject({ status: "error" });
      const priced = { rules: {}, prices: { partition: 90, removal: 40, door: 350 } };
      expect(await commit({ action: "set_design_rules", design: priced })).toMatchObject({ status: "saved" });
      expect(await commit(convert)).toMatchObject({ status: "saved" });

      const { program } = (await repository.get(project.id))!.mainScenario.revision;
      expect(program.design).toEqual(priced);
      expect(program.units.find((u) => u.id === unit.id)).toMatchObject({ typology: "T3", area: unit.area });
      expect(interiorOf(program, unit.id)!.plan).toEqual(variant.plan);
    });

    it("mesure lui-même un logement redessiné sur un plan importé, puis lui rend sa surface", async () => {
      const project = await open();
      const { id: scenarioId, revision } = project.mainScenario;
      const unit = revision.program.units.find((u) => u.typology === "T3")!;
      const commit = async (plan: Interior | null) => {
        const current = (await repository.get(project.id))!.mainScenario.revision;
        return scenarioService(repository, project.id).commit({
          scenarioId, baseRevisionId: current.id, prompt: null,
          action: { type: "change", request: { operations: [{ action: "set_unit_plan", unitIds: [unit.id], plan }], preserveTotalUnits: false } },
        });
      };
      const outline = startSurvey(
        { document: { id: "plan", name: "Plan T3" }, page: 1, rotation: 0, scale: { a: { x: 0, y: 0 }, b: { x: 400, y: 0 }, meters: 8 }, angle: 0 },
        { x: 0, y: 0 }, { x: 450, y: 350 },
      )!;
      // Sans porte d'entrée, le relevé est refusé.
      expect(await commit(outline)).toMatchObject({ status: "error" });
      const entrance = placeOpening(outline, "entrance", { x: 3, y: 7 }, { x: 4, y: 7 });
      if (!entrance.ok) throw new Error(entrance.message);
      const survey = drawWall(entrance.plan, { vertical: true, line: 5, from: 0, to: 7 })!.plan as Surveyed;
      expect(await commit(survey)).toMatchObject({ status: "saved" });

      const saved = (await repository.get(project.id))!.mainScenario.revision;
      expect(interiorOf(saved.program, unit.id)!.plan).toEqual(survey);
      // La surface est calculée par le serveur à partir des tracés : le navigateur ne l'envoie pas.
      expect(saved.program.units.find((u) => u.id === unit.id)).toMatchObject({ area: measuredArea(survey), plannedArea: unit.area });
      expect(measuredArea(survey)).toBeCloseTo(9 * 7 - 7 * 0.07, 1);

      expect(await commit(null)).toMatchObject({ status: "saved" });
      expect((await repository.get(project.id))!.mainScenario.revision.program.units).toEqual(revision.program.units);
    });

    it("refuse un scénario inconnu", async () => {
      const project = await open();
      const { revision } = project.mainScenario;
      const input = { baseRevisionId: revision.id, ...change(revision.program, 45) };
      expect(await repository.addRevision(project.id, crypto.randomUUID(), input)).toEqual({ status: "forbidden" });
    });
  });

  describe("annuler, rétablir, revenir", () => {
    /** Un projet à trois versions : v1 → v2 → v3. */
    async function openWithHistory() {
      const project = (await repository.get(await repository.create(horizon())))!;
      const { id: scenarioId, revision: v1 } = project.mainScenario;
      const add = async (baseRevisionId: string, summary: string) => {
        const program = { ...v1.program, budget: summary.length * 1000 };
        const saved = await repository.addRevision(project.id, scenarioId, { baseRevisionId, summary, prompt: null, program });
        if (saved.status !== "saved") throw new Error(saved.status);
        return saved.revision;
      };
      const v2 = await add(v1.id, "Deuxième");
      const v3 = await add(v2.id, "La troisième");
      const move = (from: string, to: string) => repository.moveTo(project.id, scenarioId, from, to);
      const current = async () => (await repository.get(project.id))!.mainScenario.revision;
      return { project, scenarioId, v1, v2, v3, add, move, current };
    }

    it("change de version courante sans rien créer ni effacer", async () => {
      const { project, scenarioId, v1, v2, v3, move, current } = await openWithHistory();
      expect([v1.parentId, v2.parentId, v3.parentId]).toEqual([null, v1.id, v2.id]);
      expect(await move(v3.id, v2.id)).toEqual({ status: "saved", revision: v2 });
      expect(await move(v2.id, v1.id)).toEqual({ status: "saved", revision: v1 });
      expect(await current()).toEqual(v1);
      expect(await move(v1.id, v2.id)).toEqual({ status: "saved", revision: v2 });
      expect(await current()).toEqual(v2);
      const history = await repository.history(project.id, scenarioId);
      expect(history.map((r) => [r.number, r.parentId, r.summary])).toEqual([
        [3, v2.id, "La troisième"], [2, v1.id, "Deuxième"], [1, null, "Création du projet"],
      ]);
      expect(history[0]).not.toHaveProperty("program");
      expect((await repository.list()).find((p) => p.id === project.id)!.mainScenario.revision).toEqual(v2);
    });

    it("numérote à la suite après une annulation et garde la version annulée", async () => {
      const { project, scenarioId, v2, v3, add, move } = await openWithHistory();
      await move(v3.id, v2.id);
      const v4 = await add(v2.id, "La quatrième");
      expect(v4).toMatchObject({ number: 4, parentId: v2.id });
      expect(await repository.getRevision(project.id, scenarioId, v3.id)).toEqual(v3);
    });

    it("refuse de sauter à une version lointaine ou de partir d'une version dépassée", async () => {
      const { v1, v2, v3, move, current } = await openWithHistory();
      expect(await move(v3.id, v1.id)).toEqual({ status: "conflict" });
      expect(await move(v2.id, v1.id)).toEqual({ status: "conflict" });
      expect(await move(v3.id, crypto.randomUUID())).toEqual({ status: "conflict" });
      expect(await current()).toEqual(v3);
    });

    it("n'annule qu'une fois si deux personnes annulent en même temps", async () => {
      const { v2, v3, move, current } = await openWithHistory();
      const results = await Promise.all([move(v3.id, v2.id), move(v3.id, v2.id)]);
      expect(results.map((r) => r.status).sort()).toEqual(["conflict", "saved"]);
      expect(await current()).toEqual(v2);
    });

    it("ne trouve pas la version d'un autre projet", async () => {
      const [a, b] = await Promise.all([openWithHistory(), openWithHistory()]);
      expect(await repository.getRevision(a.project.id, a.scenarioId, b.v2.id)).toBeNull();
      expect(await a.move(a.v3.id, b.v2.id)).toEqual({ status: "conflict" });
    });
  });

  describe("scénarios", () => {
    const open = async () => (await repository.get(await repository.create(horizon())))!;
    const names = async (id: string) => (await repository.scenarios(id)).map((s) => s.name + (s.isMain ? " *" : ""));

    it("crée plusieurs scénarios, dans l'ordre, sans toucher au principal", async () => {
      const project = await open();
      expect(await repository.scenarios(project.id)).toEqual([project.mainScenario]);
      const [b, c, d] = [draft("Scénario B"), draft("Scénario C"), draft("Scénario D")];
      expect(await repository.createScenarios(project.id, [b, c, d])).toBe("saved");
      // La même demande reçue deux fois ne crée pas de doublon.
      expect(await repository.createScenarios(project.id, [b, c, d])).toBe("saved");
      expect(await names(project.id)).toEqual(["Scénario A *", "Scénario B", "Scénario C", "Scénario D"]);
      const [main, second] = await repository.scenarios(project.id);
      expect(main).toEqual(project.mainScenario);
      expect(second).toMatchObject({
        id: b.id,
        revision: { number: 1, parentId: null, summary: b.summary, prompt: b.prompt, program: b.program },
      });
      expect(await repository.get(project.id)).toMatchObject({ mainScenario: { name: "Scénario A" }, scenarioCount: 4 });
    });

    it("donne à chaque scénario son propre historique", async () => {
      const project = await open();
      const b = draft("Scénario B");
      await repository.createScenarios(project.id, [b]);
      const [, { revision }] = await repository.scenarios(project.id);
      const saved = await repository.addRevision(project.id, b.id, {
        baseRevisionId: revision.id, summary: "Deuxième", prompt: null, program: horizon().program,
      });
      expect(saved).toMatchObject({ status: "saved", revision: { number: 2, parentId: revision.id } });
      expect((await repository.history(project.id, b.id)).map((r) => r.number)).toEqual([2, 1]);
      expect((await repository.history(project.id, project.mainScenario.id)).map((r) => r.number)).toEqual([1]);
      expect(await repository.getRevision(project.id, project.mainScenario.id, revision.id)).toBeNull();
    });

    it("change de scénario principal, et la liste des projets suit", async () => {
      const project = await open();
      const b = draft("Scénario B");
      await repository.createScenarios(project.id, [b]);
      expect(await repository.setMainScenario(project.id, b.id)).toBe(true);
      expect(await names(project.id)).toEqual(["Scénario A", "Scénario B *"]);
      expect((await repository.list()).find((p) => p.id === project.id)!.mainScenario.id).toBe(b.id);
      // Deux choix simultanés : il reste toujours un seul principal.
      await Promise.all([
        repository.setMainScenario(project.id, project.mainScenario.id),
        repository.setMainScenario(project.id, b.id),
      ]);
      expect((await repository.scenarios(project.id)).filter((s) => s.isMain)).toHaveLength(1);
      expect(await repository.setMainScenario(project.id, crypto.randomUUID())).toBe(false);
      expect((await repository.scenarios(project.id)).filter((s) => s.isMain)).toHaveLength(1);
    });

    it("renomme et supprime une variante, jamais le scénario principal", async () => {
      const project = await open();
      const b = draft("Scénario B");
      await repository.createScenarios(project.id, [b]);
      expect(await repository.renameScenario(project.id, b.id, "Option familiale")).toBe(true);
      expect(await names(project.id)).toEqual(["Scénario A *", "Option familiale"]);
      expect(await repository.deleteScenario(project.id, project.mainScenario.id)).toBe(false);
      expect(await repository.deleteScenario(project.id, b.id)).toBe(true);
      expect(await repository.deleteScenario(project.id, b.id)).toBe(false);
      expect(await names(project.id)).toEqual(["Scénario A *"]);
    });

    it("limite le nombre de scénarios, en refusant toute la demande", async () => {
      const project = await open();
      await repository.createScenarios(project.id, Array.from({ length: 6 }, (_, i) => draft(`Variante ${i}`)));
      expect(await repository.createScenarios(project.id, [draft("Huitième"), draft("Neuvième")])).toBe("limit");
      expect(await repository.scenarios(project.id)).toHaveLength(7);
      const results = await Promise.all([draft("Huitième"), draft("Neuvième")].map((d) => repository.createScenarios(project.id, [d])));
      expect(results.sort()).toEqual(["limit", "saved"]);
    });

    it("ne touche pas aux scénarios d'un autre projet", async () => {
      const [p1, p2] = await Promise.all([open(), open()]);
      const b = draft("Scénario B");
      await repository.createScenarios(p1.id, [b]);
      expect(await repository.renameScenario(p2.id, b.id, "Volé")).toBe(false);
      expect(await repository.deleteScenario(p2.id, b.id)).toBe(false);
      expect(await repository.setMainScenario(p2.id, b.id)).toBe(false);
      expect(await repository.createScenarios(crypto.randomUUID(), [draft("X")])).toBe("forbidden");
      expect(await names(p1.id)).toEqual(["Scénario A *", "Scénario B"]);
      expect(await names(p2.id)).toEqual(["Scénario A *"]);
    });

    it("recalcule un scénario créé, à partir de la version demandée", async () => {
      const project = await open();
      const service = scenarioService(repository, project.id);
      const { id: scenarioId, revision: v1 } = project.mainScenario;
      const lessT2 = {
        operations: [{ action: "set_typology_area" as const, typology: "T2" as const, area: 45 }],
        preserveTotalUnits: true,
      };
      await service.commit({ scenarioId, baseRevisionId: v1.id, action: { type: "change", request: lessT2 }, prompt: null });
      const id = crypto.randomUUID();
      const created = await service.create({
        scenarioId, revisionId: v1.id, prompt: null,
        drafts: [{ id, name: "Scénario A", request: lessT2 }, { id: crypto.randomUUID(), name: "Copie", request: null }],
      });
      if (created.status !== "saved") throw new Error(created.message);
      // « Scénario A » est déjà pris : le suivant est utilisé.
      expect(created.scenarios.map((s) => s.name)).toEqual(["Scénario A", "Scénario B", "Copie"]);
      const [a, b, copy] = created.scenarios;
      expect(a.revision.number).toBe(2);
      expect(b.revision).toMatchObject({ number: 1, summary: "À partir de « Scénario A » : T2 de 47 m² à 45 m²" });
      expect(copy.revision.program).toEqual(v1.program);
      expect(await service.rename(b.id, " scénario a ")).toMatchObject({ status: "error" });
      expect(await service.remove(a.id)).toMatchObject({ status: "error" });
    });
  });

  it("conserve la conversation, sans modifier la date du projet", async () => {
    const id = await repository.create(horizon());
    const before = (await repository.get(id))!;
    expect(await repository.getConversation(id)).toEqual([]);
    await repository.saveConversation(id, talk("Ajoute 3 T4"));
    await repository.saveConversation(id, talk("Ajoute 2 T4"));
    expect(await repository.getConversation(id)).toEqual(talk("Ajoute 2 T4"));
    await repository.markOpened(id);
    expect(await repository.getConversation(id)).toEqual(talk("Ajoute 2 T4"));
    expect((await repository.get(id))!.updatedAt).toBe(before.updatedAt);
    await repository.saveConversation(id, []);
    expect(await repository.getConversation(id)).toEqual([]);
  });

  it("rattache un projet à une commune, à la création ou plus tard", async () => {
    const id = await repository.create({ ...horizon(), communeCode: "59512" });
    expect(await repository.get(id)).toMatchObject({ communeCode: "59512", city: "Ville fictive" });
    expect(await repository.setCommune(id, "2A004")).toBe(true);
    expect((await repository.get(id))!.communeCode).toBe("2A004");
    const other = await repository.create(horizon());
    expect((await repository.get(other))!.communeCode).toBeNull();
    expect(await repository.setCommune(crypto.randomUUID(), "59512")).toBe(false);
  });

  it("renomme un projet et change sa ville", async () => {
    const id = await repository.create({ ...horizon(), communeCode: "59512" });
    expect(await repository.setDetails(id, { name: "Les Tilleuls", city: "Ailleurs", communeCode: null })).toBe(true);
    expect(await repository.get(id)).toMatchObject({ name: "Les Tilleuls", city: "Ailleurs", communeCode: null, scenarioCount: 1 });
    expect(await repository.setDetails(crypto.randomUUID(), { name: "X", city: "Y", communeCode: null })).toBe(false);
  });

  it("restaure une sauvegarde : mêmes scénarios, même ordre, même principal", async () => {
    const id = await repository.create(horizon());
    const service = scenarioService(repository, id);
    const [first] = await repository.scenarios(id);
    const extra = ["Scénario B", "Plus dense"].map((name) => ({ id: crypto.randomUUID(), name, request: { operations: [{ action: "set_floor_count" as const, floorCount: 5 }], preserveTotalUnits: true } }));
    await service.create({ scenarioId: first.id, revisionId: first.revision.id, drafts: extra, prompt: null });
    await service.setMain(extra[0].id);
    const saved = toBackup((await repository.get(id))!, await repository.scenarios(id));
    expect(saved.scenarios.map((s) => s.isMain)).toEqual([false, true, false]);

    const copy = await repository.create({ ...saved, program: saved.scenarios[0].program });
    expect((await scenarioService(repository, copy).restore(saved.scenarios)).status).toBe("saved");
    expect(toBackup((await repository.get(copy))!, await repository.scenarios(copy))).toEqual(saved);
    // L'original n'a pas bougé.
    expect(toBackup((await repository.get(id))!, await repository.scenarios(id))).toEqual(saved);
  });

  it("supprime un projet", async () => {
    const id = await repository.create(horizon());
    expect(await repository.delete(id)).toBe(true);
    expect(await repository.get(id)).toBeNull();
    expect(await repository.delete(id)).toBe(false);
  });

  it("ne crée la démonstration qu'une fois, même après suppression", async () => {
    const demos = async () => (await repository.list()).filter((p) => p.isDemo);
    // Deux pages ouvertes ensemble : chacune voit la démo, créée une seule fois.
    const seen = await Promise.all([1, 2].map(async () => (await repository.seedDemo(horizon()), (await demos()).length)));
    expect(seen).toEqual([1, 1]);
    const [demo, ...others] = await demos();
    expect(others).toEqual([]);
    await repository.delete(demo.id);
    await repository.seedDemo(horizon());
    expect(await demos()).toEqual([]);
  });

  it("ignore un identifiant invalide", async () => {
    expect(await repository.get("../../etc/passwd")).toBeNull();
    expect(await repository.delete("../../etc/passwd")).toBe(false);
    expect(await repository.get(crypto.randomUUID())).toBeNull();
  });
}

describe("stockage local (fichiers)", () => {
  let directory: string;
  repositoryContract(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "archi-"));
    return new LocalProjectRepository(directory);
  });
  it("ne perd aucune version, même annulée", async () => {
    const records = await Promise.all(
      (await readdir(directory))
        .filter((f) => f.endsWith(".json"))
        .map(async (f) => JSON.parse(await readFile(path.join(directory, f), "utf8"))),
    );
    const numbers = records.flatMap(({ scenarios }) =>
      scenarios.map((s: { revisions: { number: number }[] }) => s.revisions.map((r) => r.number).sort((a, b) => a - b)),
    ) as number[][];
    expect(numbers.some((n) => n.length === 4)).toBe(true);
    for (const n of numbers) expect(n).toEqual(n.map((_, i) => i + 1));
  });
  it("relit les fichiers créés avant l'historique ou avant les scénarios", async () => {
    const repository = new LocalProjectRepository(directory);
    const id = await repository.create(horizon());
    const file = path.join(directory, `${id}.json`);
    const { conversation: _, scenarios: [scenario], ...project } = JSON.parse(await readFile(file, "utf8"));
    const { parentId: __, prompt: ___, ...v1 } = scenario.revisions[0];
    const v2 = { ...v1, id: crypto.randomUUID(), number: 2, summary: "Deuxième" };
    const mainScenario = { id: scenario.id, name: "Programme initial", isMain: true, revision: v2 };
    await writeFile(file, JSON.stringify({ ...project, mainScenario, history: [v1] }));
    expect((await repository.get(id))!.mainScenario).toMatchObject({ name: "Programme initial", revision: { id: v2.id } });
    expect((await repository.history(id, scenario.id)).map((r) => r.parentId)).toEqual([v1.id, null]);
    expect(await repository.getConversation(id)).toEqual([]);
    expect(await repository.createScenarios(id, [draft("Scénario B")])).toBe("saved");
    expect((await repository.scenarios(id)).map((s) => s.revision.number)).toEqual([2, 1]);
  });
  it("compte les appels à l'IA du mois et de la dernière minute", async () => {
    const store = new LocalUsageStore(path.join(directory, "usage", "ai-usage.jsonl"));
    expect(await store.status()).toEqual({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: true });
    await store.record("projet", call);
    await store.record("projet", call);
    expect(await store.status()).toEqual({ monthCalls: 2, monthCostUsd: 0.001, recentCalls: 2, allowed: true });
  });
  afterAll(async () => {
    expect((await readdir(directory)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    await rm(directory, { recursive: true });
  });
});

describe.skipIf(!hasSupabase)("stockage Supabase", () => {
  repositoryContract(async () => new SupabaseProjectRepository(await newUser("Contrat")));

  describe("isolation entre organisations", () => {
    let alice: SupabaseClient, bob: SupabaseClient;
    let projectId: string, scenarioId: string, revisionId: string;

    beforeAll(async () => {
      [alice, bob] = await Promise.all([newUser("Bailleur A"), newUser("Bailleur B")]);
      const repository = new SupabaseProjectRepository(alice);
      projectId = await repository.create(horizon());
      const { mainScenario } = (await repository.get(projectId))!;
      scenarioId = mainScenario.id;
      revisionId = mainScenario.revision.id;
    });

    it("crée une organisation au nom saisi à l'inscription", async () => {
      const { data } = await alice.from("organizations").select("name");
      expect(data).toEqual([{ name: "Bailleur A" }]);
    });

    it("cache le projet d'Alice à Bob, qui ne peut ni le lire ni le supprimer", async () => {
      const repository = new SupabaseProjectRepository(bob);
      expect(await repository.get(projectId)).toBeNull();
      expect((await repository.list()).map((p) => p.id)).not.toContain(projectId);
      expect(await repository.delete(projectId)).toBe(false);
      await expect(repository.markOpened(projectId)).rejects.toMatchObject({ code: "42501" });
      for (const table of ["projects", "scenarios", "program_revisions"]) {
        expect((await bob.from(table).select("id")).data).toEqual([]);
      }
      expect(await new SupabaseProjectRepository(alice).get(projectId)).not.toBeNull();
    });

    it("empêche Bob d'écrire dans l'organisation ou le projet d'Alice", async () => {
      const { data: org } = await alice.from("organizations").select("id").single();
      const { program } = horizon();
      const attempts = await Promise.all([
        bob.rpc("create_project", {
          p_name: "Intrus", p_city: "X", p_brief: "", p_program: program, p_organization_id: org!.id,
        }),
        bob.from("projects").insert({ organization_id: org!.id, name: "Intrus", city: "X" }),
        bob.from("scenarios").insert({ project_id: projectId, name: "Intrus" }),
        bob.from("program_revisions").insert({ scenario_id: scenarioId, number: 2, summary: "X", program }),
      ]);
      for (const { error } of attempts) expect(error?.code).toBe("42501");
      const { data } = await bob.from("projects").update({ name: "Volé" }).eq("id", projectId).select();
      expect(data).toEqual([]);
    });

    it("réserve le choix de la commune aux éditeurs du projet, avec un code bien formé", async () => {
      const [a, b] = [new SupabaseProjectRepository(alice), new SupabaseProjectRepository(bob)];
      const viewer = new SupabaseProjectRepository(await newColleague(alice, "viewer"));
      const editor = new SupabaseProjectRepository(await newColleague(alice, "editor"));
      expect(await b.setCommune(projectId, "59512")).toBe(false);
      expect(await viewer.setCommune(projectId, "59512")).toBe(false);
      expect((await a.get(projectId))!.communeCode).toBeNull();
      expect(await editor.setCommune(projectId, "59512")).toBe(true);
      expect((await viewer.get(projectId))!.communeCode).toBe("59512");
      for (const code of ["", "5951", "Roubaix", "59512 "]) {
        await expect(a.setCommune(projectId, code)).rejects.toMatchObject({ code: "23514" });
      }
      const { error } = await anonymous().from("projects").update({ commune_code: "59512" }).eq("id", projectId).select("id");
      expect(error?.code).toBe("42501");
    });

    it("réserve le nom et la ville aux éditeurs du projet", async () => {
      const details = { name: "Nouveau nom", city: "Nouvelle ville", communeCode: null };
      const viewer = new SupabaseProjectRepository(await newColleague(alice, "viewer"));
      const editor = new SupabaseProjectRepository(await newColleague(alice, "editor"));
      expect(await new SupabaseProjectRepository(bob).setDetails(projectId, details)).toBe(false);
      expect(await viewer.setDetails(projectId, details)).toBe(false);
      expect((await viewer.get(projectId))!.name).not.toBe("Nouveau nom");
      expect(await editor.setDetails(projectId, details)).toBe(true);
      expect(await viewer.get(projectId)).toMatchObject({ name: "Nouveau nom", city: "Nouvelle ville" });
    });

    it("empêche Bob d'ajouter une version au programme d'Alice", async () => {
      const { program } = horizon();
      const input = { baseRevisionId: revisionId, summary: "X", prompt: null, program };
      expect(await new SupabaseProjectRepository(bob).addRevision(projectId, scenarioId, input)).toEqual({
        status: "forbidden",
      });
      expect((await new SupabaseProjectRepository(alice).get(projectId))!.mainScenario.revision.id).toBe(revisionId);
    });

    it("empêche Bob d'annuler, de lire l'historique ou une version d'Alice", async () => {
      const [a, b] = [new SupabaseProjectRepository(alice), new SupabaseProjectRepository(bob)];
      const id = await a.create(horizon());
      const { id: scenario, revision } = (await a.get(id))!.mainScenario;
      const input = { baseRevisionId: revision.id, summary: "Version 2", prompt: null, program: horizon().program };
      const saved = await a.addRevision(id, scenario, input);
      if (saved.status !== "saved") throw new Error(saved.status);
      expect(await b.moveTo(id, scenario, saved.revision.id, revision.id)).toEqual({ status: "forbidden" });
      expect(await b.history(id, scenario)).toEqual([]);
      expect(await b.getRevision(id, scenario, revision.id)).toBeNull();
      expect((await a.get(id))!.mainScenario.revision.number).toBe(2);
    });

    it("empêche Bob de voir, créer, renommer, choisir ou supprimer un scénario d'Alice", async () => {
      const [a, b] = [new SupabaseProjectRepository(alice), new SupabaseProjectRepository(bob)];
      const id = await a.create(horizon());
      const variant = draft("Scénario B");
      await a.createScenarios(id, [variant]);
      expect(await b.scenarios(id)).toEqual([]);
      expect(await b.createScenarios(id, [draft("Intrus")])).toBe("forbidden");
      expect(await b.renameScenario(id, variant.id, "Volé")).toBe(false);
      expect(await b.setMainScenario(id, variant.id)).toBe(false);
      expect(await b.deleteScenario(id, variant.id)).toBe(false);
      // Réutiliser l'identifiant d'un scénario d'Alice dans son propre projet ne donne accès à rien.
      const own = await b.create(horizon());
      await expect(b.createScenarios(own, [{ ...draft("Piège"), id: variant.id }])).rejects.toMatchObject({ code: "23505" });
      expect((await a.scenarios(id)).map((s) => [s.name, s.isMain])).toEqual([["Scénario A", true], ["Scénario B", false]]);
    });

    it("garde toujours un scénario principal, même en passant directement par l'API", async () => {
      const a = new SupabaseProjectRepository(alice);
      const id = await a.create(horizon());
      const { id: main } = (await a.get(id))!.mainScenario;
      expect((await alice.from("scenarios").update({ is_main: false }).eq("id", main)).error?.code).toBe("23514");
      expect((await alice.from("scenarios").delete().eq("id", main).select()).data).toEqual([]);
      expect(await a.get(id)).not.toBeNull();
      expect(await a.delete(id)).toBe(true);
    });

    it("garde chaque conversation privée, même entre collègues", async () => {
      const colleague = await newColleague(alice, "editor");
      const [a, b, c] = [alice, bob, colleague].map((client) => new SupabaseProjectRepository(client));
      await a.saveConversation(projectId, talk("Message d'Alice"));
      expect(await c.getConversation(projectId)).toEqual([]);
      await c.saveConversation(projectId, talk("Message du collègue"));
      expect(await a.getConversation(projectId)).toEqual(talk("Message d'Alice"));

      expect(await b.getConversation(projectId)).toEqual([]);
      await expect(b.saveConversation(projectId, talk("Intrus"))).rejects.toMatchObject({ code: "42501" });
      const { data: user } = await alice.auth.getUser();
      const forged = { project_id: projectId, user_id: user.user!.id, entries: [] };
      expect((await colleague.from("conversations").upsert(forged)).error?.code).toBe("42501");
      await bob.from("conversations").delete().eq("project_id", projectId);
      expect(await a.getConversation(projectId)).toEqual(talk("Message d'Alice"));
    });

    it("ne propose jamais de remettre à zéro la démonstration d'un collègue", async () => {
      const [a, c] = [alice, await newColleague(alice, "editor")].map((client) => new SupabaseProjectRepository(client));
      const demo = await a.create({ ...horizon(), isDemo: true });
      expect((await c.get(demo))?.isDemo).toBe(true);
      expect(await c.ownDemos()).toEqual([]);
      expect(await a.ownDemos()).toContain(demo);
    });

    it("refuse une conversation démesurée", async () => {
      const row = (entries: unknown) => ({ project_id: projectId, entries });
      expect((await alice.from("conversations").upsert(row(Array(61).fill({})))).error?.code).toBe("23514");
      expect((await alice.from("conversations").upsert(row(["x".repeat(300_000)]))).error?.code).toBe("23514");
    });

    it("laisse un lecteur consulter, sans modifier ni utiliser l'IA", async () => {
      const viewer = await newColleague(alice, "viewer");
      const repository = new SupabaseProjectRepository(viewer);
      expect((await repository.get(projectId))!.mainScenario.revision.id).toBe(revisionId);
      const input = { baseRevisionId: revisionId, summary: "X", prompt: null, program: horizon().program };
      expect(await repository.addRevision(projectId, scenarioId, input)).toEqual({ status: "forbidden" });
      expect(await repository.moveTo(projectId, scenarioId, revisionId, revisionId)).toEqual({ status: "forbidden" });
      expect(await repository.scenarios(projectId)).toHaveLength(1);
      expect(await repository.createScenarios(projectId, [draft("X")])).toBe("forbidden");
      expect(await repository.renameScenario(projectId, scenarioId, "X")).toBe(false);
      expect(await repository.setMainScenario(projectId, scenarioId)).toBe(false);
      expect((await repository.history(projectId, scenarioId)).map((r) => r.number)).toEqual([1]);
      await repository.saveConversation(projectId, talk("Combien de T2 ?"));
      expect(await repository.getConversation(projectId)).toEqual(talk("Combien de T2 ?"));
      const usage = new SupabaseUsageStore(viewer);
      expect((await usage.status(projectId)).allowed).toBe(false);
      await expect(usage.record(projectId, call)).rejects.toMatchObject({ code: "42501" });
    });

    it("garde l'ancienne version, toujours lisible", async () => {
      const repository = new SupabaseProjectRepository(alice);
      const id = await repository.create(horizon());
      const { mainScenario } = (await repository.get(id))!;
      const { program } = horizon();
      await repository.addRevision(id, mainScenario.id, {
        baseRevisionId: mainScenario.revision.id, summary: "Version 2", prompt: null, program,
      });
      const { data } = await alice
        .from("program_revisions").select("number, summary").eq("scenario_id", mainScenario.id).order("number");
      expect(data).toEqual([{ number: 1, summary: "Création du projet" }, { number: 2, summary: "Version 2" }]);
    });

    it("compte les appels à l'IA par organisation, sans que Bob voie ceux d'Alice", async () => {
      const [a, b] = [new SupabaseUsageStore(alice), new SupabaseUsageStore(bob)];
      expect(await a.status(projectId)).toEqual({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: true });
      await a.record(projectId, call);
      await a.record(projectId, call);
      const used = { monthCalls: 2, monthCostUsd: 0.001, recentCalls: 2 };
      expect(await a.status(projectId)).toEqual({ ...used, allowed: true });
      expect(await a.status()).toEqual({ ...used, allowed: false });

      expect(await b.status(projectId)).toEqual({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: false });
      expect((await bob.from("ai_usage").select("id")).data).toEqual([]);
      await expect(b.record(projectId, call)).rejects.toMatchObject({ code: "42501" });
    });

    it("empêche de truquer la consommation", async () => {
      const { data: org } = await alice.from("organizations").select("id").single();
      const row = {
        organization_id: org!.id, project_id: projectId, model: "test",
        input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, cost_usd: 0,
      };
      expect((await alice.from("ai_usage").insert({ ...row, cost_usd: -5 })).error?.code).toBe("23514");
      expect((await alice.from("ai_usage").insert({ ...row, created_at: "2020-01-01" })).error?.code).toBe("42501");
      expect((await alice.from("ai_usage").update({ cost_usd: 0 }).eq("model", "test")).error?.code).toBe("42501");
      expect((await alice.from("ai_usage").delete().eq("model", "test")).error?.code).toBe("42501");
      expect((await bob.from("ai_usage").insert(row)).error?.code).toBe("42501");
    });

    it("empêche de s'attribuer des droits", async () => {
      const [{ data: org }, { data: user }] = await Promise.all([
        alice.from("organizations").select("id").single(),
        bob.auth.getUser(),
      ]);
      const membership = { organization_id: org!.id, user_id: user.user!.id, role: "owner" };
      expect((await bob.from("memberships").insert(membership)).error?.code).toBe("42501");
      const update = await bob.from("memberships").update({ role: "viewer" }).eq("user_id", user.user!.id);
      expect(update.error?.code).toBe("42501");
    });

    it("rend l'historique inaltérable, même pour son propriétaire", async () => {
      const update = await alice.from("program_revisions").update({ summary: "X" }).eq("id", revisionId);
      expect(update.error?.code).toBe("42501");
      const remove = await alice.from("program_revisions").delete().eq("id", revisionId);
      expect(remove.error?.code).toBe("42501");
    });

    it("refuse tout à un visiteur non connecté", async () => {
      const visitor = anonymous();
      for (const table of ["organizations", "memberships", "projects", "scenarios", "program_revisions", "ai_usage", "conversations"]) {
        expect((await visitor.from(table).select("*")).error?.code).toBe("42501");
      }
      const { error } = await visitor.rpc("create_project", {
        p_name: "X", p_city: "X", p_brief: "", p_program: horizon().program,
      });
      expect(error?.code).toBe("42501");
      expect((await visitor.rpc("ai_usage_status")).error?.code).toBe("42501");
      expect((await visitor.rpc("create_scenarios", { p_project_id: projectId, p_scenarios: [] })).error?.code).toBe("42501");
      expect((await visitor.rpc("set_main_scenario", { p_project_id: projectId, p_scenario_id: scenarioId })).error?.code).toBe("42501");
    });

    it("refuse de rattacher à un scénario la version d'un autre", async () => {
      const repository = new SupabaseProjectRepository(alice);
      const other = (await repository.get(await repository.create(horizon())))!;
      const { error } = await alice
        .from("scenarios")
        .update({ current_revision_id: other.mainScenario.revision.id })
        .eq("id", scenarioId);
      expect(error?.code).toBe("23503");
    });
  });
});
