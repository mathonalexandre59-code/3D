import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Invitation, Person, Present, SavedState, SharedProject, Team } from "@/domain/team";

/** Ce que voit la personne qui ouvre un lien d'invitation. */
export interface InvitationPreview {
  project: string;
  inviter: string;
  /** Le nom donné par celui qui invite. */
  guest: string;
  /** Renseigné si le visiteur participe déjà au projet. */
  joinedProjectId: string | null;
}

const roleSchema = z.enum(["owner", "editor", "viewer"]);
const peopleSchema = z.array(z.object({ user_id: z.uuid(), name: z.string(), email: z.string().nullable(), role: roleSchema.nullable() }));
const invitationsSchema = z.array(z.object({ id: z.uuid(), guest: z.string(), expires_at: z.string() }));
const sharedSchema = z.array(z.object({ project_id: z.uuid(), is_guest: z.boolean(), owner_name: z.string().nullable(), others: z.number().int() }));
const previewSchema = z.object({ project: z.string(), inviter: z.string(), guest: z.string(), joined_project_id: z.uuid().nullable() });
const pulseSchema = z.object({
  name: z.string(),
  city: z.string(),
  scenarios: z.array(z.object({ id: z.uuid(), name: z.string(), is_main: z.boolean(), revision_id: z.uuid() })),
  documents: z.array(z.object({ id: z.uuid(), name: z.string() })),
  people: z.array(z.uuid()),
  present: z.array(z.object({ id: z.uuid(), name: z.string(), place: z.string() })),
});

/** Le lien contient 256 bits tirés au hasard ; la base n'en garde que l'empreinte. */
const newToken = () => randomBytes(32).toString("base64url");
const hash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/**
 * Participants, invitations et présence, dans Supabase. Le client agit au nom de l'utilisateur :
 * c'est la base qui vérifie qui peut inviter, entrer ou retirer quelqu'un.
 */
export class SupabaseTeamStore {
  constructor(private readonly client: SupabaseClient) {}

  async me(): Promise<string> {
    const { data, error } = await this.client.auth.getClaims();
    if (error) throw error;
    return z.uuid().parse(data?.claims.sub);
  }

  async people(projectId: string): Promise<Person[]> {
    const { data, error } = await this.client.rpc("project_people", { p_project_id: projectId });
    if (error) throw error;
    return peopleSchema.parse(data).map(({ user_id, ...person }) => ({ id: user_id, ...person }));
  }

  /** Les invitations en attente. Vide pour qui n'est pas le propriétaire. */
  async invitations(projectId: string): Promise<Invitation[]> {
    const { data, error } = await this.client
      .from("project_invitations")
      .select("id, guest, expires_at")
      .eq("project_id", projectId)
      .is("accepted_by", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at");
    if (error) throw error;
    return invitationsSchema.parse(data).map(({ id, guest, expires_at }) => ({ id, guest, expiresAt: expires_at }));
  }

  async team(projectId: string): Promise<Team> {
    const [me, myName, people, invitations] = await Promise.all([this.me(), this.name(), this.people(projectId), this.invitations(projectId)]);
    return { me, myName, people, invitations };
  }

  async shared(): Promise<SharedProject[]> {
    const { data, error } = await this.client.rpc("shared_projects");
    if (error) throw error;
    return sharedSchema.parse(data).map((p) => ({ projectId: p.project_id, isGuest: p.is_guest, ownerName: p.owner_name ?? "", others: p.others }));
  }

  /** Crée une invitation, et rend le secret du lien. Il n'est lisible qu'à ce moment-là. */
  async invite(projectId: string, guest: string): Promise<{ token: string } | "forbidden" | "limit"> {
    const token = newToken();
    const { error } = await this.client.from("project_invitations").insert({ project_id: projectId, guest, token_hash: hash(token) });
    if (error?.code === "42501") return "forbidden";
    if (error?.code === "PT422") return "limit";
    if (error) throw error;
    return { token };
  }

  async cancelInvitation(projectId: string, invitationId: string): Promise<boolean> {
    const { data, error } = await this.client.from("project_invitations").delete().eq("project_id", projectId).eq("id", invitationId).select("id");
    if (error) throw error;
    return data.length === 1;
  }

  /** Retire un participant. Chacun peut aussi se retirer lui-même. */
  async remove(projectId: string, userId: string): Promise<boolean> {
    const { data, error } = await this.client.from("project_members").delete().eq("project_id", projectId).eq("user_id", userId).select("user_id");
    if (error) throw error;
    return data.length === 1;
  }

  /** `null` si le lien est inconnu, annulé, trop ancien ou déjà utilisé. */
  async preview(token: string): Promise<InvitationPreview | null> {
    const { data, error } = await this.client.rpc("invitation_preview", { p_token: token });
    if (error) throw error;
    if (data === null) return null;
    const { joined_project_id, ...preview } = previewSchema.parse(data);
    return { ...preview, joinedProjectId: joined_project_id };
  }

  /** Entre dans le projet, et rend son identifiant. `null` si le lien n'est plus valable. */
  async accept(token: string, name: string | null): Promise<string | null> {
    const { data, error } = await this.client.rpc("accept_invitation", { p_token: token, p_name: name });
    if (error) throw error;
    return z.uuid().nullable().parse(data);
  }

  async name(): Promise<string | null> {
    const { data, error } = await this.client.from("profiles").select("name").maybeSingle();
    if (error) throw error;
    return data ? z.string().parse(data.name) : null;
  }

  async setName(name: string): Promise<void> {
    const { error } = await this.client.from("profiles").upsert({ name }, { onConflict: "user_id" });
    if (error) throw error;
  }

  /** Signale l'utilisateur, et dit ce qui est enregistré maintenant. `null` : il n'a plus accès au projet. */
  async pulse(projectId: string, place: string | null): Promise<{ saved: SavedState; present: Present[] } | null> {
    const { data, error } = await this.client.rpc("project_pulse", { p_project_id: projectId, p_place: place });
    if (error) throw error;
    if (data === null) return null;
    const { present, scenarios, ...rest } = pulseSchema.parse(data);
    return {
      present,
      saved: { ...rest, scenarios: scenarios.map(({ id, name, is_main, revision_id }) => ({ id, name, isMain: is_main, revisionId: revision_id })) },
    };
  }
}
