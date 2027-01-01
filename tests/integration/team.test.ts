import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { type Entry } from "@/domain/assistant";
import { scenarioService } from "@/domain/projects";
import { MAX_GUESTS, fingerprint } from "@/domain/team";
import { SupabaseUsageStore } from "@/server/ai/usage";
import { SupabaseDocumentStore } from "@/server/documents/supabase-store";
import { SupabaseProjectRepository } from "@/server/projects/supabase-repository";
import { SupabaseTeamStore } from "@/server/team/store";
import { anonymous, hasSupabase, horizon, newUser } from "./helpers";

const call = { model: "test", inputTokens: 1000, cachedInputTokens: 200, outputTokens: 50, costUsd: 0.0005 };
const talk = (text: string): Entry[] => [{ id: 0, kind: "user", text }];

/** Une personne, et tout ce qu'elle peut appeler. */
class User {
  readonly team: SupabaseTeamStore;
  readonly projects: SupabaseProjectRepository;
  constructor(readonly client: SupabaseClient, readonly id: string) {
    this.team = new SupabaseTeamStore(client);
    this.projects = new SupabaseProjectRepository(client);
  }
  static async open(organization: string): Promise<User> {
    const client = await newUser(organization);
    return new User(client, (await client.auth.getUser()).data.user!.id);
  }
}
const invited = async (owner: User, projectId: string, guest = "Léa Martin") => {
  const invitation = await owner.team.invite(projectId, guest);
  if (typeof invitation === "string") throw new Error(invitation);
  return invitation.token;
};

describe.skipIf(!hasSupabase)("travailler à plusieurs", () => {
  let alice: User, lea: User, bob: User;
  /** Le projet partagé avec Léa, et un autre projet d'Alice, qui ne l'est pas. */
  let projectId: string, secretId: string;
  let token: string;

  beforeAll(async () => {
    [alice, lea, bob] = await Promise.all([User.open("Bailleur A"), User.open("Léa"), User.open("Bailleur B")]);
    [projectId, secretId] = [await alice.projects.create(horizon()), await alice.projects.create({ ...horizon(), name: "Confidentiel" })];
    await alice.team.setName("Alice Durand");
    token = await invited(alice, projectId);
  });

  it("montre le projet et qui invite à la personne qui a le lien, même sans compte", async () => {
    const visitor = new SupabaseTeamStore(anonymous());
    const preview = { project: "Résidence Horizon", inviter: "Alice Durand", guest: "Léa Martin", joinedProjectId: null };
    expect(await visitor.preview(token)).toEqual(preview);
    expect(await visitor.preview(`${token}x`)).toBeNull();
    expect(await visitor.preview("")).toBeNull();
    // Regarder ne suffit pas à entrer, ni n'use le lien.
    expect(await lea.team.preview(token)).toEqual(preview);
    expect(await lea.projects.get(projectId)).toBeNull();
    await expect(visitor.accept(token, "Intrus")).rejects.toMatchObject({ code: "42501" });
  });

  it("n'use pas le lien quand le propriétaire l'essaie", async () => {
    expect(await alice.team.accept(token, null)).toBe(projectId);
    expect((await alice.team.preview(token))!.joinedProjectId).toBe(projectId);
    expect(await alice.team.invitations(projectId)).toMatchObject([{ guest: "Léa Martin" }]);
  });

  it("fait entrer l'invitée dans ce projet, et dans aucun autre", async () => {
    expect(await lea.team.accept(token, " Léa Martin ")).toBe(projectId);
    expect((await lea.projects.list()).map((p) => p.id)).toEqual([projectId]);
    expect(await lea.projects.get(secretId)).toBeNull();
    expect((await lea.client.from("organizations").select("name")).data).toEqual([{ name: "Léa" }]);
    expect((await lea.client.from("memberships").select("user_id")).data).toEqual([{ user_id: lea.id }]);
    // Rouvrir son lien ramène au projet. Pour toute autre personne, il ne vaut plus rien.
    expect(await lea.team.accept(token, null)).toBe(projectId);
    expect(await bob.team.accept(token, "Bob")).toBeNull();
    expect(await bob.team.preview(token)).toBeNull();
    expect(await bob.projects.get(projectId)).toBeNull();
    expect(await alice.team.invitations(projectId)).toEqual([]);
  });

  it("montre l'équipe à ses membres ; les adresses, au propriétaire seulement", async () => {
    const seen = await alice.team.team(projectId);
    expect(seen).toMatchObject({ me: alice.id, myName: "Alice Durand" });
    expect(seen.people.map((p) => [p.id, p.name, p.role])).toEqual([[alice.id, "Alice Durand", "owner"], [lea.id, "Léa Martin", "editor"]]);
    expect(seen.people.every((p) => p.email?.endsWith("@example.com"))).toBe(true);
    expect((await lea.team.people(projectId)).map((p) => [p.name, p.email === null])).toEqual([["Alice Durand", true], ["Léa Martin", false]]);
    expect(await bob.team.people(projectId)).toEqual([]);

    expect(await alice.team.shared()).toEqual([{ projectId, isGuest: false, ownerName: "Alice Durand", others: 1 }]);
    expect(await lea.team.shared()).toEqual([{ projectId, isGuest: true, ownerName: "Alice Durand", others: 1 }]);
    expect(await bob.team.shared()).toEqual([]);
  });

  it("laisse l'invitée tout modifier dans le projet : versions, scénarios, plans, nom", async () => {
    const service = scenarioService(lea.projects, projectId);
    const [main] = await lea.projects.scenarios(projectId);
    const saved = await service.commit({
      scenarioId: main.id, baseRevisionId: main.revision.id, prompt: "Des T3 de 71 m²",
      action: { type: "change", request: { operations: [{ action: "set_typology_area", typology: "T3", area: 71 }], preserveTotalUnits: false } },
    });
    expect(saved).toMatchObject({ status: "saved", revision: { number: 2, authorId: lea.id } });
    // Alice voit la version de Léa, et qui l'a faite.
    expect((await alice.projects.history(projectId, main.id)).map((r) => [r.number, r.authorId])).toEqual([[2, lea.id], [1, alice.id]]);

    const variant = { id: crypto.randomUUID(), name: "Scénario B" };
    expect(await service.create({ scenarioId: main.id, revisionId: main.revision.id, drafts: [{ ...variant, request: null }], prompt: null })).toMatchObject({ status: "saved" });
    expect(await lea.projects.setMainScenario(projectId, variant.id)).toBe(true);
    expect(await lea.projects.setMainScenario(projectId, main.id)).toBe(true);
    expect(await lea.projects.deleteScenario(projectId, variant.id)).toBe(true);
    expect(await lea.projects.setDetails(projectId, { name: "Résidence des Lilas", city: "Roubaix", communeCode: "59512" })).toBe(true);
    expect(await alice.projects.get(projectId)).toMatchObject({ name: "Résidence des Lilas", communeCode: "59512" });

    const plan = { id: crypto.randomUUID(), name: "Plan du RDC", format: "pdf" as const, size: 1000 };
    expect(await new SupabaseDocumentStore(lea.client).reserve(projectId, plan)).toBe("saved");
    expect((await lea.client.storage.from("documents").createSignedUploadUrl(`${projectId}/${plan.id}`)).error).toBeNull();
    expect(await new SupabaseDocumentStore(bob.client).reserve(projectId, { ...plan, id: crypto.randomUUID() })).toBe("forbidden");
  });

  it("garde chaque conversation privée", async () => {
    await alice.projects.saveConversation(projectId, talk("Message d'Alice"));
    expect(await lea.projects.getConversation(projectId)).toEqual([]);
    await lea.projects.saveConversation(projectId, talk("Message de Léa"));
    expect(await alice.projects.getConversation(projectId)).toEqual(talk("Message d'Alice"));
  });

  it("réserve au propriétaire : supprimer le projet, inviter, retirer, annuler une invitation", async () => {
    expect(await lea.projects.delete(projectId)).toBe(false);
    expect(await new SupabaseDocumentStore(lea.client).clearProject(projectId)).toBe(false);
    expect(await lea.team.invite(projectId, "Bob")).toBe("forbidden");
    expect(await bob.team.invite(projectId, "Bob")).toBe("forbidden");
    expect(await lea.team.remove(projectId, alice.id)).toBe(false);
    expect(await bob.team.remove(projectId, lea.id)).toBe(false);

    await invited(alice, projectId, "Paul");
    const [{ id }] = await alice.team.invitations(projectId);
    expect(await lea.team.invitations(projectId)).toEqual([]);
    expect(await lea.team.cancelInvitation(projectId, id)).toBe(false);
    expect(await alice.team.cancelInvitation(projectId, id)).toBe(true);
  });

  it("empêche de s'ajouter soi-même, de changer de rôle ou de fabriquer une invitation", async () => {
    const members = (client: SupabaseClient) => client.from("project_members");
    expect((await members(bob.client).insert({ project_id: projectId, user_id: bob.id })).error?.code).toBe("42501");
    expect((await members(lea.client).update({ role: "viewer" }).eq("user_id", lea.id)).error?.code).toBe("42501");
    expect((await members(bob.client).select("user_id")).data).toEqual([]);
    const forged = { project_id: projectId, guest: "Bob", token_hash: "0".repeat(64) };
    expect((await bob.client.from("project_invitations").insert(forged)).error?.code).toBe("42501");
    // Même le propriétaire ne choisit ni la durée, ni l'auteur, et ne relit pas l'empreinte du lien.
    expect((await alice.client.from("project_invitations").insert({ ...forged, expires_at: "2099-01-01" })).error?.code).toBe("42501");
    expect((await alice.client.from("project_invitations").insert({ ...forged, created_by: lea.id })).error?.code).toBe("42501");
    expect((await alice.client.from("project_invitations").select("token_hash")).error?.code).toBe("42501");
    for (const name of ["", "  ", "x".repeat(81), "Léa\nMartin"]) await expect(lea.team.setName(name)).rejects.toMatchObject({ code: "23514" });
    const profiles = lea.client.from("profiles");
    expect((await profiles.select("name")).data).toEqual([{ name: "Léa Martin" }]);
    expect((await profiles.update({ name: "Volé" }).eq("user_id", alice.id).select("name")).data).toEqual([]);
  });

  it("refuse un lien annulé ou trop ancien, et limite le nombre d'invités", async () => {
    const id = await alice.projects.create(horizon());
    const cancelled = await invited(alice, id);
    await alice.team.cancelInvitation(id, (await alice.team.invitations(id))[0].id);
    expect(await bob.team.accept(cancelled, "Bob")).toBeNull();

    const old = await invited(alice, id);
    await alice.client.rpc("test_week_later", { p_project_id: id });
    expect(await alice.team.invitations(id)).toEqual([]);
    expect(await bob.team.preview(old)).toBeNull();
    expect(await bob.team.accept(old, "Bob")).toBeNull();
    expect(await bob.projects.get(id)).toBeNull();

    for (let i = 0; i < MAX_GUESTS; i++) await invited(alice, id, `Personne ${i + 1}`);
    expect(await alice.team.invite(id, "Une de trop")).toBe("limit");
    expect(await alice.team.invitations(id)).toHaveLength(MAX_GUESTS);
  });

  it("ne fait entrer qu'une personne par lien, même si deux l'ouvrent en même temps", async () => {
    const id = await alice.projects.create(horizon());
    const link = await invited(alice, id);
    const results = await Promise.all([bob.team.accept(link, "Bob"), lea.team.accept(link, null)]);
    expect(results.filter((r) => r === id)).toHaveLength(1);
    expect((await alice.team.people(id)).filter((p) => p.role !== null)).toHaveLength(2);
    expect(await alice.projects.delete(id)).toBe(true);
  });

  it("applique le budget de l'IA aux invités, sans leur montrer le détail", async () => {
    const [a, l, b] = [alice, lea, bob].map((u) => new SupabaseUsageStore(u.client));
    await a.record(projectId, call);
    await l.record(projectId, call);
    const total = { monthCalls: 2, monthCostUsd: 0.001, allowed: true };
    expect(await a.status(projectId)).toEqual({ ...total, recentCalls: 1 });
    expect(await l.status(projectId)).toEqual({ ...total, recentCalls: 1 });
    expect((await lea.client.from("ai_usage").select("id")).data).toEqual([]);
    // Ses propres projets ont leur propre budget.
    expect(await l.status()).toMatchObject({ monthCalls: 0 });
    expect(await b.status(projectId)).toEqual({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: false });
    await expect(b.record(projectId, call)).rejects.toMatchObject({ code: "42501" });
  });

  it("dit qui est là et sur quel écran, et ce qui est enregistré", async () => {
    expect(await bob.team.pulse(projectId, "Terrain")).toBeNull();
    expect((await alice.team.pulse(projectId, "Terrain"))!.present).toEqual([]);
    const seen = (await lea.team.pulse(projectId, "Logement A104"))!;
    expect(seen.present).toEqual([{ id: alice.id, name: "Alice Durand", place: "Terrain" }]);
    expect((await alice.team.pulse(projectId, "Terrain"))!.present).toEqual([{ id: lea.id, name: "Léa Martin", place: "Logement A104" }]);

    const project = (await alice.projects.get(projectId))!;
    const stateOf = async () =>
      fingerprint({
        name: project.name, city: project.city, documents: [], people: [alice.id, lea.id],
        scenarios: (await alice.projects.scenarios(projectId)).map(({ revision, ...s }) => ({ ...s, revisionId: revision.id })),
      });
    const before = await stateOf();
    expect(fingerprint(seen.saved)).toBe(before);
    const [main] = await alice.projects.scenarios(projectId);
    await alice.projects.addRevision(projectId, main.id, { baseRevisionId: main.revision.id, summary: "X", prompt: null, program: horizon().program });
    const after = fingerprint((await lea.team.pulse(projectId, "Logement A104"))!.saved);
    expect(after).not.toBe(before);
    expect(after).toBe(await stateOf());

    // Partie en le disant, ou sans rien dire.
    await lea.team.pulse(projectId, null);
    expect((await alice.team.pulse(projectId, "Terrain"))!.present).toEqual([]);
    await alice.client.rpc("test_week_later", { p_project_id: projectId });
    expect((await lea.team.pulse(projectId, "Terrain"))!.present).toEqual([]);
  });

  it("ferme le projet à la personne retirée, et garde son nom dans l'historique", async () => {
    await lea.team.pulse(projectId, "Terrain");
    expect(await alice.team.remove(projectId, lea.id)).toBe(true);
    expect(await lea.projects.get(projectId)).toBeNull();
    expect(await lea.team.pulse(projectId, "Terrain")).toBeNull();
    expect(await lea.projects.getConversation(projectId)).toEqual([]);
    const [main] = await alice.projects.scenarios(projectId);
    const input = { baseRevisionId: main.revision.id, summary: "X", prompt: null, program: horizon().program };
    expect(await lea.projects.addRevision(projectId, main.id, input)).toEqual({ status: "forbidden" });
    // Son ancien lien ne la fait pas revenir.
    expect(await lea.team.accept(token, null)).toBeNull();
    expect((await alice.team.pulse(projectId, "Terrain"))!.present).toEqual([]);
    expect((await alice.team.people(projectId)).map((p) => [p.name, p.role, p.email === null])).toEqual([["Alice Durand", "owner", false], ["Léa Martin", null, false]]);
  });

  it("laisse un participant quitter le projet, et le propriétaire le réinviter", async () => {
    expect(await lea.team.accept(await invited(alice, projectId), null)).toBe(projectId);
    expect(await lea.team.remove(projectId, lea.id)).toBe(true);
    expect(await lea.projects.get(projectId)).toBeNull();
  });

  it("accueille un compte créé depuis une invitation : son nom, et pas de démonstration en plus", async () => {
    const client = anonymous();
    const { error } = await client.auth.signUp({
      email: `${crypto.randomUUID()}@example.com`, password: "un-mot-de-passe-de-test", options: { data: { name: " Paul\tRoy " } },
    });
    expect(error).toBeNull();
    const [team, projects] = [new SupabaseTeamStore(client), new SupabaseProjectRepository(client)];
    expect(await team.name()).toBe("Paul Roy");
    expect(await team.accept(await invited(alice, projectId, "Paul"), null)).toBe(projectId);
    await projects.seedDemo(horizon());
    expect((await projects.list()).map((p) => p.id)).toEqual([projectId]);
    // Il peut créer ses propres projets, qu'Alice ne voit pas.
    const own = await projects.create(horizon());
    expect(await alice.projects.get(own)).toBeNull();
  });

  it("refuse tout à un visiteur non connecté", async () => {
    const visitor = anonymous();
    for (const table of ["profiles", "project_members", "project_invitations", "project_presence"]) {
      expect((await visitor.from(table).select("*")).error?.code).toBe("42501");
    }
    expect((await alice.client.from("project_presence").select("*")).error?.code).toBe("42501");
    for (const [name, args] of Object.entries({
      project_people: { p_project_id: projectId }, shared_projects: {}, project_pulse: { p_project_id: projectId, p_place: "X" },
      accept_invitation: { p_token: "x", p_name: "x" },
    })) {
      expect((await visitor.rpc(name, args)).error?.code, name).toBe("42501");
    }
  });
});
