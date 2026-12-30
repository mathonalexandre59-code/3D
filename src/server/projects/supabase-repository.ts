import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { programSchema } from "@/domain/program";
import type { ProgramRevision, Project } from "@/domain/projects";
import type { NewProject, NewRevision, ProjectRepository, SaveResult } from "./repository";

const COLUMNS = `
  id, name, city, brief, is_demo, created_at, updated_at,
  project_opens ( opened_at ),
  scenarios!inner (
    id, name, is_main,
    revision:program_revisions!scenarios_current_revision_fkey ( id, number, summary, prompt, created_at, program )
  )
`;

const revisionSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  summary: z.string(),
  prompt: z.string().nullable(),
  created_at: z.string(),
  program: programSchema,
});

const toRevision = ({ created_at, ...revision }: z.infer<typeof revisionSchema>): ProgramRevision => ({
  ...revision,
  createdAt: created_at,
});

/** On vérifie aussi ce qui SORT de la base : une donnée abîmée est détectée tout de suite. */
const rowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  city: z.string(),
  brief: z.string(),
  is_demo: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  project_opens: z.array(z.object({ opened_at: z.string() })),
  scenarios: z
    .array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        is_main: z.boolean(),
        revision: revisionSchema,
      }),
    )
    .length(1),
});

function toProject(row: unknown): Project {
  const r = rowSchema.parse(row);
  const [scenario] = r.scenarios;
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    brief: r.brief,
    isDemo: r.is_demo,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastOpenedAt: r.project_opens[0]?.opened_at ?? null,
    mainScenario: {
      id: scenario.id,
      name: scenario.name,
      isMain: scenario.is_main,
      revision: toRevision(scenario.revision),
    },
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
    return this.client.from("projects").select(COLUMNS).eq("scenarios.is_main", true);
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

  async create({ name, city, brief, program, isDemo = false }: NewProject) {
    const { data, error } = await this.client.rpc("create_project", {
      p_name: name,
      p_city: city,
      p_brief: brief,
      p_program: program,
      p_is_demo: isDemo,
    });
    if (error) throw error;
    return z.uuid().parse(data);
  }

  async delete(id: string) {
    if (!z.uuid().safeParse(id).success) return false;
    const { data, error } = await this.client.from("projects").delete().eq("id", id).select("id");
    if (error) throw error;
    return data.length === 1;
  }

  async addRevision(_projectId: string, scenarioId: string, input: NewRevision): Promise<SaveResult> {
    const { data, error } = await this.client.rpc("add_program_revision", {
      p_scenario_id: scenarioId,
      p_base_revision_id: input.baseRevisionId,
      p_summary: input.summary,
      p_prompt: input.prompt,
      p_program: input.program,
    });
    if (error?.code === "PT409") return { status: "conflict" };
    if (error?.code === "42501") return { status: "forbidden" };
    if (error) throw error;
    return { status: "saved", revision: toRevision(revisionSchema.parse(data)) };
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
}
