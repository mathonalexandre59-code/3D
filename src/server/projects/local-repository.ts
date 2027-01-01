import "server-only";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { parseEntries, type Entry } from "@/domain/assistant";
import { programSchema } from "@/domain/program";
import {
  FIRST_SCENARIO_NAME,
  MemoryScenarioStore,
  mainScenarioOf,
  newScenarioRecord,
  toScenario,
  type NewRevision,
  type NewScenario,
  type Project,
  type ProjectDetails,
} from "@/domain/projects";
import type { NewProject, ProjectRepository } from "./repository";

const revisionSchema = z.object({
  id: z.uuid(),
  number: z.number().int(),
  parentId: z.uuid().nullable(),
  summary: z.string(),
  prompt: z.string().nullable(),
  createdAt: z.string(),
  authorId: z.string().nullable().default(null),
  program: programSchema,
});

/** Le contenu d'un fichier : le projet, ses scénarios avec toutes leurs versions, et la conversation. */
const recordSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  city: z.string(),
  communeCode: z.string().nullable().default(null),
  brief: z.string(),
  isDemo: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastOpenedAt: z.string().nullable(),
  scenarios: z
    .array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        isMain: z.boolean(),
        currentId: z.uuid(),
        revisions: z.array(revisionSchema).min(1),
      }),
    )
    .min(1),
  conversation: z.unknown().default([]).transform(parseEntries),
});
type ProjectRecord = z.infer<typeof recordSchema>;

/** Fichiers créés avant les scénarios : `mainScenario` et `history`, parfois sans `parentId` ni `prompt`. */
interface OldRecord {
  mainScenario?: { id: string; name: string; revision: OldRevision };
  history?: OldRevision[];
}
type OldRevision = { id: string; number: number; parentId?: string | null };
function upgrade(value: OldRecord): unknown {
  if (!value.mainScenario) return value;
  const { mainScenario, history = [], ...project } = value;
  const { id, name, revision: current } = mainScenario;
  const all = [current, ...history];
  const revisions = all.map((r) => ({
    prompt: null,
    ...r,
    parentId: r.parentId === undefined ? (all.find((p) => p.number === r.number - 1)?.id ?? null) : r.parentId,
  }));
  return { ...project, scenarios: [{ id, name, isMain: true, currentId: current.id, revisions }] };
}

export function newProjectRecord(
  { name, city, communeCode = null, brief, program, isDemo = false }: NewProject,
  createId: () => string = () => crypto.randomUUID(),
  now = new Date().toISOString(),
): ProjectRecord {
  const first = { id: createId(), name: FIRST_SCENARIO_NAME, summary: "Création du projet", prompt: null, program };
  return {
    id: createId(),
    name,
    city,
    communeCode,
    brief,
    isDemo,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    scenarios: [newScenarioRecord(first, { isMain: true, revisionId: createId(), now })],
    conversation: [],
  };
}

export function toProject({ scenarios, conversation: _conversation, ...project }: ProjectRecord): Project {
  return { ...project, mainScenario: toScenario(mainScenarioOf(scenarios)), scenarioCount: scenarios.length };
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
    return record && toProject(record);
  }

  private async read(id: string): Promise<ProjectRecord | null> {
    // Refuse tout identifiant qui n'est pas un UUID, par exemple « ../../secret ».
    if (!z.uuid().safeParse(id).success) return null;
    const content = await readFile(this.file(id), "utf8").catch(() => null);
    return content === null ? null : recordSchema.parse(upgrade(JSON.parse(content)));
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

  setCommune(id: string, communeCode: string) {
    return this.edit(id, { communeCode });
  }
  setDetails(id: string, { name, city, communeCode }: ProjectDetails) {
    return this.edit(id, { name, city, communeCode });
  }
  private edit(id: string, change: Partial<ProjectDetails>) {
    return inOrder(this.file(id), async () => {
      const record = await this.read(id);
      if (record) await this.save({ ...record, ...change, updatedAt: new Date().toISOString() });
      return record !== null;
    });
  }

  /** Les règles des scénarios sont celles de `MemoryScenarioStore` ; ici, on lit et on écrit le fichier. */
  private async store(projectId: string) {
    return new MemoryScenarioStore((await this.read(projectId))?.scenarios ?? []);
  }
  private change<T>(projectId: string, operation: (store: MemoryScenarioStore) => Promise<T>): Promise<T> {
    return inOrder(this.file(projectId), async () => {
      const record = await this.read(projectId);
      const store = new MemoryScenarioStore(record?.scenarios ?? []);
      const before = store.records;
      const result = await operation(store);
      if (record && store.records !== before) {
        await this.save({ ...record, updatedAt: new Date().toISOString(), scenarios: [...store.records] });
      }
      return result;
    });
  }

  async scenarios(projectId: string) {
    return (await this.store(projectId)).scenarios();
  }
  async history(projectId: string, scenarioId: string) {
    return (await this.store(projectId)).history(projectId, scenarioId);
  }
  async getRevision(projectId: string, scenarioId: string, revisionId: string) {
    return (await this.store(projectId)).getRevision(projectId, scenarioId, revisionId);
  }
  addRevision(projectId: string, scenarioId: string, revision: NewRevision) {
    return this.change(projectId, (store) => store.addRevision(projectId, scenarioId, revision));
  }
  moveTo(projectId: string, scenarioId: string, baseRevisionId: string, targetRevisionId: string) {
    return this.change(projectId, (store) => store.moveTo(projectId, scenarioId, baseRevisionId, targetRevisionId));
  }
  createScenarios(projectId: string, scenarios: NewScenario[]) {
    return this.change(projectId, (store) => store.createScenarios(projectId, scenarios));
  }
  renameScenario(projectId: string, scenarioId: string, name: string) {
    return this.change(projectId, (store) => store.renameScenario(projectId, scenarioId, name));
  }
  deleteScenario(projectId: string, scenarioId: string) {
    return this.change(projectId, (store) => store.deleteScenario(projectId, scenarioId));
  }
  setMainScenario(projectId: string, scenarioId: string) {
    return this.change(projectId, (store) => store.setMainScenario(projectId, scenarioId));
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
    const marker = path.join(this.directory, "demo-created");
    // L'un après l'autre : une seconde page attend que la démo soit vraiment enregistrée.
    await inOrder(marker, async () => {
      await mkdir(this.directory, { recursive: true });
      // « wx » échoue si le fichier existe déjà : la démo n'est créée qu'une fois.
      const first = await writeFile(marker, "", { flag: "wx" }).then(
        () => true,
        () => false,
      );
      if (first) await this.create({ ...demo, isDemo: true });
    });
  }

  async ownDemos() {
    return (await this.list()).filter((p) => p.isDemo).map((p) => p.id);
  }
}
