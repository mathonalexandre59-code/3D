import "server-only";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { parseEntries, type Entry } from "@/domain/assistant";
import { programSchema } from "@/domain/program";
import { toInfo, type ProgramRevision, type Project } from "@/domain/projects";
import type { NewProject, NewRevision, ProjectRepository, SaveResult } from "./repository";

const revisionSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  // Absent des fichiers créés avant l'historique : complété à la lecture.
  parentId: z.uuid().nullable().optional(),
  summary: z.string(),
  prompt: z.string().nullable().default(null),
  createdAt: z.string(),
  program: programSchema,
});

/** Le contenu d'un fichier : le projet, ses autres versions et la conversation. */
const fileSchema = z.object({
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
  conversation: z.unknown().default([]).transform(parseEntries),
});

const recordSchema = fileSchema.transform(({ mainScenario, history, ...project }) => {
  const all = [mainScenario.revision, ...history];
  const complete = ({ parentId, ...revision }: (typeof all)[number]): ProgramRevision => ({
    ...revision,
    parentId: parentId === undefined ? (all.find((r) => r.number === revision.number - 1)?.id ?? null) : parentId,
  });
  return {
    ...project,
    mainScenario: { ...mainScenario, revision: complete(mainScenario.revision) },
    history: history.map(complete),
  };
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
      revision: { id: createId(), number: 1, parentId: null, summary: "Création du projet", prompt: null, createdAt: now, program },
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
    const { history: _history, conversation: _conversation, ...project } = record;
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
    await this.save({ ...project, history: [], conversation: [] });
    return project.id;
  }

  async delete(id: string) {
    if (!(await this.get(id))) return false;
    await rm(this.file(id));
    return true;
  }

  /** Change la version courante, si c'est toujours `baseRevisionId`. L'ancienne rejoint l'historique. */
  private changeRevision(
    projectId: string,
    scenarioId: string,
    baseRevisionId: string,
    choose: (current: ProgramRevision, others: ProgramRevision[], now: string) => ProgramRevision | undefined,
  ) {
    return inOrder(this.file(projectId), async (): Promise<SaveResult> => {
      const record = await this.read(projectId);
      if (record?.mainScenario.id !== scenarioId) return { status: "forbidden" };
      const current = record.mainScenario.revision;
      const now = new Date().toISOString();
      const revision = current.id === baseRevisionId ? choose(current, record.history, now) : undefined;
      if (!revision) return { status: "conflict" };
      await this.save({
        ...record,
        updatedAt: now,
        mainScenario: { ...record.mainScenario, revision },
        history: [...record.history, current].filter((r) => r.id !== revision.id),
      });
      return { status: "saved", revision };
    });
  }

  addRevision(projectId: string, scenarioId: string, { baseRevisionId, ...content }: NewRevision) {
    return this.changeRevision(projectId, scenarioId, baseRevisionId, (current, others, now) => ({
      id: crypto.randomUUID(),
      number: Math.max(...[current, ...others].map((r) => r.number)) + 1,
      parentId: current.id,
      createdAt: now,
      ...content,
    }));
  }

  moveTo(projectId: string, scenarioId: string, baseRevisionId: string, targetRevisionId: string) {
    return this.changeRevision(projectId, scenarioId, baseRevisionId, (current, others) =>
      others.find((r) => r.id === targetRevisionId && (r.id === current.parentId || r.parentId === current.id)),
    );
  }

  private async revisions(projectId: string, scenarioId: string): Promise<ProgramRevision[]> {
    const record = await this.read(projectId);
    return record?.mainScenario.id === scenarioId ? [record.mainScenario.revision, ...record.history] : [];
  }

  async history(projectId: string, scenarioId: string) {
    return (await this.revisions(projectId, scenarioId)).map(toInfo).sort((a, b) => b.number - a.number);
  }

  async getRevision(projectId: string, scenarioId: string, revisionId: string) {
    return (await this.revisions(projectId, scenarioId)).find((r) => r.id === revisionId) ?? null;
  }

  async getConversation(projectId: string) {
    return (await this.read(projectId))?.conversation ?? [];
  }

  saveConversation(projectId: string, conversation: Entry[]) {
    return inOrder(this.file(projectId), async () => {
      const record = await this.read(projectId);
      if (record) await this.save({ ...record, conversation });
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
