import "server-only";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { programSchema } from "@/domain/program";
import type { ProgramRevision, Project } from "@/domain/projects";
import type { NewProject, NewRevision, ProjectRepository, SaveResult } from "./repository";

const revisionSchema: z.ZodType<ProgramRevision> = z.object({
  id: z.uuid(),
  number: z.number().int(),
  summary: z.string(),
  prompt: z.string().nullable().default(null),
  createdAt: z.string(),
  program: programSchema,
});

/** Le contenu d'un fichier : le projet et ses versions précédentes, de la plus ancienne à la plus récente. */
const recordSchema = z.object({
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
    revision: revisionSchema,
  }),
  history: z.array(revisionSchema).default([]),
});
type ProjectRecord = z.infer<typeof recordSchema>;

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
      revision: { id: createId(), number: 1, summary: "Création du projet", prompt: null, createdAt: now, program },
    },
  };
}

/**
 * Les modifications d'un même fichier passent l'une après l'autre. La file est
 * partagée par toute l'application (`globalThis`), car pages et actions chargent
 * chacune leur propre exemplaire de ce module.
 */
const queues = ((globalThis as { __archiQueues?: Map<string, Promise<unknown>> }).__archiQueues ??= new Map());
function inOrder<T>(file: string, task: () => Promise<T>): Promise<T> {
  const result = (queues.get(file) ?? Promise.resolve()).then(task, task);
  queues.set(file, result);
  return result;
}

/** Développement sans Supabase : un fichier JSON par projet, dans le dossier `.data`. */
export class LocalProjectRepository implements ProjectRepository {
  constructor(private readonly directory: string) {}

  private file(id: string) {
    return path.join(this.directory, `${id}.json`);
  }

  /** Écrit à côté puis renomme : une coupure ne laisse jamais un fichier à moitié écrit. */
  private async save(project: ProjectRecord) {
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

  async get(id: string): Promise<Project | null> {
    const record = await this.read(id);
    if (!record) return null;
    const { history: _history, ...project } = record;
    return project;
  }

  private async read(id: string): Promise<ProjectRecord | null> {
    // Refuse tout identifiant qui n'est pas un UUID, par exemple « ../../secret ».
    if (!z.uuid().safeParse(id).success) return null;
    const content = await readFile(this.file(id), "utf8").catch(() => null);
    return content === null ? null : recordSchema.parse(JSON.parse(content));
  }

  async create(input: NewProject) {
    const project = newProjectRecord(input);
    await this.save({ ...project, history: [] });
    return project.id;
  }

  async delete(id: string) {
    if (!(await this.get(id))) return false;
    await rm(this.file(id));
    return true;
  }

  addRevision(projectId: string, scenarioId: string, input: NewRevision) {
    return inOrder(this.file(projectId), async (): Promise<SaveResult> => {
      const record = await this.read(projectId);
      if (record?.mainScenario.id !== scenarioId) return { status: "forbidden" };
      const { baseRevisionId, ...content } = input;
      const current = record.mainScenario.revision;
      if (current.id !== baseRevisionId) return { status: "conflict" };
      const now = new Date().toISOString();
      const revision = { id: crypto.randomUUID(), number: current.number + 1, createdAt: now, ...content };
      await this.save({
        ...record,
        updatedAt: now,
        mainScenario: { ...record.mainScenario, revision },
        history: [...record.history, current],
      });
      return { status: "saved", revision };
    });
  }

  markOpened(id: string) {
    return inOrder(this.file(id), async () => {
      const record = await this.read(id);
      if (record) await this.save({ ...record, lastOpenedAt: new Date().toISOString() });
    });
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
