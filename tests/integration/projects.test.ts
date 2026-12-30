import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyChange } from "@/domain/changes";
import type { Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { LocalUsageStore, SupabaseUsageStore } from "@/server/ai/usage";
import { LocalProjectRepository } from "@/server/projects/local-repository";
import type { NewProject, ProjectRepository } from "@/server/projects/repository";
import { SupabaseProjectRepository } from "@/server/projects/supabase-repository";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;

const horizon = (): NewProject => ({ ...HORIZON_BRIEF, program: programFromBrief(HORIZON_BRIEF) });
const call = { model: "test", inputTokens: 1000, cachedInputTokens: 200, outputTokens: 50, costUsd: 0.0005 };
const anonymous = () => createClient(url!, key!, { auth: { persistSession: false } });

async function newUser(organization: string): Promise<SupabaseClient> {
  const client = anonymous();
  const { error } = await client.auth.signUp({
    email: `${crypto.randomUUID()}@example.com`,
    password: "un-mot-de-passe-de-test",
    options: { data: { organization_name: organization } },
  });
  if (error) throw error;
  return client;
}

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
      mainScenario: { name: "Programme initial", isMain: true, revision: { number: 1 } },
    });
    expect(saved!.mainScenario.revision.program).toEqual(project.program);
    expect((await repository.list()).map((p) => p.id)).toContain(id);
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

    it("refuse un scénario inconnu", async () => {
      const project = await open();
      const { revision } = project.mainScenario;
      const input = { baseRevisionId: revision.id, ...change(revision.program, 45) };
      expect(await repository.addRevision(project.id, crypto.randomUUID(), input)).toEqual({ status: "forbidden" });
    });
  });

  it("supprime un projet", async () => {
    const id = await repository.create(horizon());
    expect(await repository.delete(id)).toBe(true);
    expect(await repository.get(id)).toBeNull();
    expect(await repository.delete(id)).toBe(false);
  });

  it("ne crée la démonstration qu'une fois, même après suppression", async () => {
    const demos = async () => (await repository.list()).filter((p) => p.isDemo);
    await repository.seedDemo(horizon());
    await repository.seedDemo(horizon());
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
  it("conserve les versions précédentes", async () => {
    const records = await Promise.all(
      (await readdir(directory))
        .filter((f) => f.endsWith(".json"))
        .map(async (f) => JSON.parse(await readFile(path.join(directory, f), "utf8"))),
    );
    const modified = records.filter((r) => r.mainScenario.revision.number === 2);
    expect(modified.length).toBeGreaterThan(0);
    for (const record of modified) expect(record.history).toMatchObject([{ number: 1, summary: "Création du projet" }]);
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

describe.skipIf(!url || !key)("stockage Supabase", () => {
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

    it("empêche Bob d'ajouter une version au programme d'Alice", async () => {
      const { program } = horizon();
      const input = { baseRevisionId: revisionId, summary: "X", prompt: null, program };
      expect(await new SupabaseProjectRepository(bob).addRevision(projectId, scenarioId, input)).toEqual({
        status: "forbidden",
      });
      expect((await new SupabaseProjectRepository(alice).get(projectId))!.mainScenario.revision.id).toBe(revisionId);
    });

    it("laisse un lecteur consulter, sans modifier ni utiliser l'IA", async () => {
      const viewer = await newUser("Bailleur C");
      const { data: org } = await alice.from("organizations").select("id").single();
      expect((await viewer.rpc("test_join", { p_organization_id: org!.id, p_role: "viewer" })).error).toBeNull();
      const repository = new SupabaseProjectRepository(viewer);
      expect((await repository.get(projectId))!.mainScenario.revision.id).toBe(revisionId);
      const input = { baseRevisionId: revisionId, summary: "X", prompt: null, program: horizon().program };
      expect(await repository.addRevision(projectId, scenarioId, input)).toEqual({ status: "forbidden" });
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
      for (const table of ["organizations", "memberships", "projects", "scenarios", "program_revisions", "ai_usage"]) {
        expect((await visitor.from(table).select("*")).error?.code).toBe("42501");
      }
      const { error } = await visitor.rpc("create_project", {
        p_name: "X", p_city: "X", p_brief: "", p_program: horizon().program,
      });
      expect(error?.code).toBe("42501");
      expect((await visitor.rpc("ai_usage_status")).error?.code).toBe("42501");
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
