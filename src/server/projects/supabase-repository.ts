import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { parseEntries, type Entry } from "@/domain/assistant";
import { programSchema } from "@/domain/program";
import type {
  NewRevision,
  NewScenario,
  ProgramRevision,
  Project,
  ProjectDetails,
  RevisionInfo,
  SaveResult,
  Scenario,
} from "@/domain/projects";
import type { NewProject, ProjectRepository } from "./repository";

const SCENARIO_COLUMNS = `
  id, name, is_main,
  revision:program_revisions!scenarios_current_revision_fkey ( id, number, parent_id, summary, prompt, created_at, created_by, program )
`;
const COLUMNS = `
  id, name, city, commune_code, brief, is_demo, created_at, updated_at,
  project_opens ( opened_at ),
  all_scenarios:scenarios ( id ),
  main_scenario:scenarios!inner ( ${SCENARIO_COLUMNS} )
`;

const infoSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  parent_id: z.uuid().nullable(),
  summary: z.string(),
  prompt: z.string().nullable(),
  created_at: z.string(),
  created_by: z.uuid().nullable(),
});
const revisionSchema = infoSchema.extend({ program: programSchema });

const toInfo = (row: z.infer<typeof infoSchema>): RevisionInfo => ({
  id: row.id,
  number: row.number,
  parentId: row.parent_id,
  summary: row.summary,
  prompt: row.prompt,
  createdAt: row.created_at,
  authorId: row.created_by,
});
const toRevision = (row: z.infer<typeof revisionSchema>): ProgramRevision => ({
  ...toInfo(row),
  program: row.program,
});

/** Résultat d'une fonction de la base qui change la version courante. */
function toSaveResult({ data, error }: { data: unknown; error: { code: string } | null }): SaveResult {
  if (error?.code === "PT409") return { status: "conflict" };
  if (error?.code === "42501") return { status: "forbidden" };
  if (error) throw error;
  return { status: "saved", revision: toRevision(revisionSchema.parse(data)) };
}

const scenarioSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  is_main: z.boolean(),
  revision: revisionSchema,
});
const toScenario = (row: z.infer<typeof scenarioSchema>): Scenario => ({
  id: row.id,
  name: row.name,
  isMain: row.is_main,
  revision: toRevision(row.revision),
});

/** On vérifie aussi ce qui SORT de la base : une donnée abîmée est détectée tout de suite. */
const rowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  city: z.string(),
  commune_code: z.string().nullable(),
  brief: z.string(),
  is_demo: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  project_opens: z.array(z.object({ opened_at: z.string() })),
  all_scenarios: z.array(z.object({ id: z.uuid() })),
  main_scenario: z.array(scenarioSchema).length(1),
});

function toProject(row: unknown): Project {
  const r = rowSchema.parse(row);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    communeCode: r.commune_code,
    brief: r.brief,
    isDemo: r.is_demo,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastOpenedAt: r.project_opens[0]?.opened_at ?? null,
    mainScenario: toScenario(r.main_scenario[0]),
    scenarioCount: r.all_scenarios.length,
  };
}

/**
 * Projets enregistrés dans Supabase.
 *
 * Le client fourni agit au nom de l'utilisateur connecté : c'est la base de
 * données qui filtre les lignes selon ses droits (voir les règles RLS dans
 * `supabase/migrations`). Ne jamais lui passer une clé « service_role ».
 */
export class SupabaseProjectRepository implements ProjectRepository {
  constructor(private readonly client: SupabaseClient) {}

  private select() {
    return this.client.from("projects").select(COLUMNS).eq("main_scenario.is_main", true);
  }

  async list() {
    const { data, error } = await this.select()
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return data.map(toProject);
  }

  async get(id: string) {
    if (!z.uuid().safeParse(id).success) return null;
    const { data, error } = await this.select().eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? toProject(data) : null;
  }

  async create({ name, city, communeCode = null, brief, program, isDemo = false }: NewProject) {
    const { data, error } = await this.client.rpc("create_project", {
      p_name: name,
      p_city: city,
      p_brief: brief,
      p_program: program,
      p_is_demo: isDemo,
    });
    if (error) throw error;
    const id = z.uuid().parse(data);
    // Le projet existe déjà : un échec ici ne doit pas inviter à le créer une seconde fois.
    if (communeCode) {
      await this.setCommune(id, communeCode).catch((e) => console.error("[projets] commune non enregistrée :", e));
    }
    return id;
  }

  async setCommune(id: string, communeCode: string) {
    if (!z.uuid().safeParse(id).success) return false;
    const { data, error } = await this.client.from("projects").update({ commune_code: communeCode }).eq("id", id).select("id");
    if (error) throw error;
    return data.length === 1;
  }

  async setDetails(id: string, { name, city, communeCode }: ProjectDetails) {
    if (!z.uuid().safeParse(id).success) return false;
    const { data, error } = await this.client.from("projects").update({ name, city, commune_code: communeCode }).eq("id", id).select("id");
    if (error) throw error;
    return data.length === 1;
  }

  async delete(id: string) {
    if (!z.uuid().safeParse(id).success) return false;
    const { data, error } = await this.client.from("projects").delete().eq("id", id).select("id");
    if (error) throw error;
    return data.length === 1;
  }

  async scenarios(projectId: string) {
    const { data, error } = await this.client
      .from("scenarios")
      .select(SCENARIO_COLUMNS)
      .eq("project_id", projectId)
      .not("current_revision_id", "is", null)
      .order("created_at")
      .order("id");
    if (error) throw error;
    return z.array(scenarioSchema).parse(data).map(toScenario);
  }

  async createScenarios(projectId: string, scenarios: NewScenario[]) {
    const { error } = await this.client.rpc("create_scenarios", { p_project_id: projectId, p_scenarios: scenarios });
    if (error?.code === "42501") return "forbidden";
    if (error?.code === "PT422") return "limit";
    if (error) throw error;
    return "saved";
  }

  async renameScenario(projectId: string, scenarioId: string, name: string) {
    const { data, error } = await this.client
      .from("scenarios")
      .update({ name })
      .eq("id", scenarioId)
      .eq("project_id", projectId)
      .select("id");
    if (error) throw error;
    return data.length === 1;
  }

  async deleteScenario(projectId: string, scenarioId: string) {
    const { data, error } = await this.client
      .from("scenarios")
      .delete()
      .eq("id", scenarioId)
      .eq("project_id", projectId)
      .eq("is_main", false)
      .select("id");
    if (error) throw error;
    return data.length === 1;
  }

  async setMainScenario(projectId: string, scenarioId: string) {
    const { error } = await this.client.rpc("set_main_scenario", { p_project_id: projectId, p_scenario_id: scenarioId });
    if (error?.code === "42501") return false;
    if (error) throw error;
    return true;
  }

  async addRevision(_projectId: string, scenarioId: string, input: NewRevision): Promise<SaveResult> {
    return toSaveResult(
      await this.client.rpc("add_program_revision", {
        p_scenario_id: scenarioId,
        p_base_revision_id: input.baseRevisionId,
        p_summary: input.summary,
        p_prompt: input.prompt,
        p_program: input.program,
      }),
    );
  }

  async moveTo(_projectId: string, scenarioId: string, baseRevisionId: string, targetRevisionId: string) {
    return toSaveResult(
      await this.client.rpc("move_to_revision", {
        p_scenario_id: scenarioId,
        p_base_revision_id: baseRevisionId,
        p_target_revision_id: targetRevisionId,
      }),
    );
  }

  async history(_projectId: string, scenarioId: string) {
    const { data, error } = await this.client
      .from("program_revisions")
      .select("id, number, parent_id, summary, prompt, created_at, created_by")
      .eq("scenario_id", scenarioId)
      .order("number", { ascending: false })
      .limit(500);
    if (error) throw error;
    return z.array(infoSchema).parse(data).map(toInfo);
  }

  async getRevision(_projectId: string, scenarioId: string, revisionId: string) {
    const { data, error } = await this.client
      .from("program_revisions")
      .select("id, number, parent_id, summary, prompt, created_at, created_by, program")
      .eq("scenario_id", scenarioId)
      .eq("id", revisionId)
      .maybeSingle();
    if (error) throw error;
    return data ? toRevision(revisionSchema.parse(data)) : null;
  }

  async getConversation(projectId: string) {
    const { data, error } = await this.client
      .from("conversations")
      .select("entries")
      .eq("project_id", projectId)
      .maybeSingle();
    if (error) throw error;
    return parseEntries(data?.entries);
  }

  async saveConversation(projectId: string, entries: Entry[]) {
    const { error } = await this.client
      .from("conversations")
      .upsert(
        { project_id: projectId, entries, updated_at: new Date().toISOString() },
        { onConflict: "project_id,user_id" },
      );
    if (error) throw error;
  }

  async markOpened(id: string) {
    const { error } = await this.client
      .from("project_opens")
      .upsert({ project_id: id, opened_at: new Date().toISOString() }, { onConflict: "project_id,user_id" });
    if (error) throw error;
  }

  async seedDemo({ name, city, brief, program }: NewProject) {
    const { error } = await this.client.rpc("seed_demo_project", {
      p_name: name,
      p_city: city,
      p_brief: brief,
      p_program: program,
    });
    if (error) throw error;
  }

  async ownDemos() {
    const { data: user, error: userError } = await this.client.auth.getUser();
    if (userError) throw userError;
    const { data, error } = await this.client
      .from("projects")
      .select("id")
      .eq("is_demo", true)
      .eq("created_by", user.user.id);
    if (error) throw error;
    return data.map(({ id }) => z.uuid().parse(id));
  }
}
