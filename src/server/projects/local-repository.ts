import "server-only";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { programSchema } from "@/domain/program";
import type { Project } from "@/domain/projects";
import type { NewProject, ProjectRepository } from "./repository";

const projectSchema: z.ZodType<Project> = z.object({
  id: z.uuid(),
  name: z.string(),
  city: z.string(),
  brief: z.string(),
  isDemo: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastOpenedAt: z.string().nullable(),
  mainScenario: z.object({
    id: z.uuid(),
    name: z.string(),
    isMain: z.boolean(),
    revision: z.object({
      id: z.uuid(),
      number: z.number().int(),
      summary: z.string(),
      createdAt: z.string(),
      program: programSchema,
    }),
  }),
});

export function newProjectRecord(
  { name, city, brief, program, isDemo = false }: NewProject,
  createId: () => string = () => crypto.randomUUID(),
  now = new Date().toISOString(),
): Project {
  return {
    id: createId(),
    name,
    city,
    brief,
    isDemo,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    mainScenario: {
      id: createId(),
      name: "Programme initial",
      isMain: true,
      revision: { id: createId(), number: 1, summary: "Création du projet", createdAt: now, program },
    },
  };
}

/** Développement sans Supabase : un fichier JSON par projet, dans le dossier `.data`. */
export class LocalProjectRepository implements ProjectRepository {
  constructor(private readonly directory: string) {}

  private file(id: string) {
    return path.join(this.directory, `${id}.json`);
  }

  /** Écrit à côté puis renomme : une coupure ne laisse jamais un fichier à moitié écrit. */
  private async save(project: Project) {
    await mkdir(this.directory, { recursive: true });
    const temporary = `${this.file(project.id)}.${crypto.randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(project, null, 2));
    await rename(temporary, this.file(project.id));
  }

  async list() {
    const names = await readdir(this.directory).catch(() => [] as string[]);
    const ids = names.filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -".json".length));
    const projects = await Promise.all(ids.map((id) => this.get(id)));
    return projects
      .filter((p) => p !== null)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string) {
    // Refuse tout identifiant qui n'est pas un UUID, par exemple « ../../secret ».
    if (!z.uuid().safeParse(id).success) return null;
    const content = await readFile(this.file(id), "utf8").catch(() => null);
    return content === null ? null : projectSchema.parse(JSON.parse(content));
  }

  async create(input: NewProject) {
    const project = newProjectRecord(input);
    await this.save(project);
    return project.id;
  }

  async delete(id: string) {
    if (!(await this.get(id))) return false;
    await rm(this.file(id));
    return true;
  }

  async markOpened(id: string) {
    const project = await this.get(id);
    if (project) await this.save({ ...project, lastOpenedAt: new Date().toISOString() });
  }

  async seedDemo(demo: NewProject) {
    await mkdir(this.directory, { recursive: true });
    const marker = path.join(this.directory, "demo-created");
    // « wx » échoue si le fichier existe déjà : la démo n'est créée qu'une fois.
    const first = await writeFile(marker, "", { flag: "wx" }).then(
      () => true,
      () => false,
    );
    if (first) await this.create({ ...demo, isDemo: true });
  }
}
