import "server-only";
import path from "node:path";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { localDataDirectory, storageMode } from "../config";
import { createSupabaseClient } from "../supabase";
import { DemoProjectRepository } from "./demo-repository";
import { LocalProjectRepository, newProjectRecord, toProject } from "./local-repository";
import type { NewProject, ProjectRepository } from "./repository";
import { SupabaseProjectRepository } from "./supabase-repository";

export { ReadOnlyStorageError } from "./repository";

export const newDemoProject = (): NewProject => ({
  name: HORIZON_BRIEF.name,
  city: HORIZON_BRIEF.city,
  brief: HORIZON_BRIEF.brief,
  program: programFromBrief(HORIZON_BRIEF),
  isDemo: true,
});

/** Identifiants fixes : l'adresse du projet de démonstration ne change pas d'une visite à l'autre. */
function readOnlyDemo(): ProjectRepository {
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const program = programFromBrief(HORIZON_BRIEF, id);
  const record = newProjectRecord({ ...newDemoProject(), program }, id, "2026-12-30T00:00:00.000Z");
  return new DemoProjectRepository(toProject(record), record.scenarios);
}

export async function projectRepository(): Promise<ProjectRepository> {
  switch (storageMode()) {
    case "supabase":
      return new SupabaseProjectRepository(await createSupabaseClient());
    case "local": {
      const repository = new LocalProjectRepository(path.join(localDataDirectory(), "projects"));
      await repository.seedDemo(newDemoProject());
      return repository;
    }
    case "demo":
      return readOnlyDemo();
  }
}
