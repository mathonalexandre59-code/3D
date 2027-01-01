import { z } from "zod";
import { applyChange, changeRequestSchema, describeChange } from "../changes";
import { programActionSchema, programAfter } from "./action";
import type { NewScenario, SaveResult, ScenarioStore } from "./scenario-store";
import type { BackupProject } from "./backup";
import { MAX_SCENARIOS, nextScenarioNames, sameName, scenarioNameSchema } from "./scenarios";
import type { ProgramRevision, RevisionInfo, Scenario } from "./types";

const prompt = z.string().trim().min(1).max(1000).nullable();

export const commitSchema = z.object({
  scenarioId: z.uuid(),
  baseRevisionId: z.uuid(),
  action: programActionSchema,
  prompt,
});
export type CommitInput = z.infer<typeof commitSchema>;

/** Un scénario à créer : une copie de la version d'origine, ou cette version modifiée. */
export const scenarioDraftSchema = z.object({
  id: z.uuid(),
  name: scenarioNameSchema,
  request: changeRequestSchema.nullable(),
});
export type ScenarioDraft = z.infer<typeof scenarioDraftSchema>;

export const createScenariosSchema = z.object({
  /** Le scénario et la version dont partent les nouveaux scénarios. */
  scenarioId: z.uuid(),
  revisionId: z.uuid(),
  drafts: z.array(scenarioDraftSchema).min(1).max(MAX_SCENARIOS),
  prompt,
});
export type CreateScenariosInput = z.infer<typeof createScenariosSchema>;

export type Failure = { status: "error"; message: string };
/** La version devenue courante, et l'historique à jour. */
type Current = { revision: ProgramRevision; history: RevisionInfo[] };
export type CommitResult =
  | ({ status: "saved" } & Current)
  /** Le programme a changé entre-temps : rien n'est enregistré. */
  | ({ status: "conflict" } & Current)
  | Failure;
export type OpenResult = { status: "opened"; scenario: Scenario; history: RevisionInfo[] } | Failure;
/** La liste complète des scénarios, à jour. */
export type ScenariosResult = { status: "saved"; scenarios: Scenario[] } | Failure;

export const failure = (message: string): Failure => ({ status: "error", message });
const INVALID = failure("Cette demande n'est pas valide.");
const NO_PROJECT = failure("Ce projet n'existe plus ou vous n'y avez pas accès.");
const NO_SCENARIO = failure("Ce scénario n'existe plus : il a peut-être été supprimé par un collègue.");
const READ_ONLY = failure("Votre accès permet de consulter ce projet, pas de le modifier.");

/**
 * Tout ce que l'on peut faire avec les scénarios d'un projet, vérifications comprises.
 *
 * Le navigateur envoie toujours l'INSTRUCTION, jamais le programme obtenu : le calcul est
 * refait ici, à partir de la version enregistrée. Le même code sert au serveur et au mode
 * démonstration ; seul le rangement (`store`) change.
 */
export function scenarioService(store: ScenarioStore, projectId: string) {
  const find = async (id: string) => {
    const scenarios = await store.scenarios(projectId);
    return { scenarios, scenario: scenarios.find((s) => s.id === id) };
  };
  const refreshed = async (): Promise<ScenariosResult> => ({ status: "saved", scenarios: await store.scenarios(projectId) });

  const save = async (current: ProgramRevision, input: CommitInput): Promise<SaveResult | Failure> => {
    const { scenarioId, baseRevisionId, action } = input;
    if (current.id !== baseRevisionId) return { status: "conflict" };
    if (action.type === "move") return store.moveTo(projectId, scenarioId, baseRevisionId, action.revisionId);
    const next = await programAfter(action, current, (id) => store.getRevision(projectId, scenarioId, id));
    if (!next.ok) return failure(next.message);
    const { program, summary } = next;
    return store.addRevision(projectId, scenarioId, { baseRevisionId, program, summary, prompt: input.prompt });
  };

  return {
    /** Le scénario tel qu'il est enregistré maintenant, avec son historique. */
    async open(scenarioId: string): Promise<OpenResult> {
      const { scenario } = await find(scenarioId);
      if (!scenario) return NO_SCENARIO;
      return { status: "opened", scenario, history: await store.history(projectId, scenarioId) };
    },

    /** Une ancienne version, avec son programme, pour la consulter ou la comparer. */
    loadRevision(scenarioId: string, revisionId: string): Promise<ProgramRevision | null> {
      return store.getRevision(projectId, scenarioId, revisionId);
    },

    /** Enregistre une modification, une annulation ou un retour à une version, déjà validés. */
    async commit(input: CommitInput): Promise<CommitResult> {
      const parsed = commitSchema.safeParse(input);
      if (!parsed.success) return INVALID;
      const { scenarioId } = parsed.data;
      const { scenarios, scenario } = await find(scenarioId);
      if (!scenario) return scenarios.length === 0 ? NO_PROJECT : NO_SCENARIO;

      const result = await save(scenario.revision, parsed.data);
      if (result.status === "error") return result;
      if (result.status === "forbidden") return READ_ONLY;
      const revision = result.status === "saved" ? result.revision : (await find(scenarioId)).scenario?.revision;
      if (!revision) return NO_SCENARIO;
      return { status: result.status, revision, history: await store.history(projectId, scenarioId) };
    },

    /** Crée des scénarios à partir d'une version enregistrée, qui n'est pas modifiée. */
    async create(input: CreateScenariosInput): Promise<ScenariosResult> {
      const parsed = createScenariosSchema.safeParse(input);
      if (!parsed.success) return INVALID;
      const { scenarioId, revisionId, drafts, prompt } = parsed.data;
      const { scenarios, scenario: source } = await find(scenarioId);
      if (!source) return scenarios.length === 0 ? NO_PROJECT : NO_SCENARIO;
      const base =
        source.revision.id === revisionId ? source.revision : await store.getRevision(projectId, scenarioId, revisionId);
      if (!base) return failure("La version de départ est introuvable.");

      const names = scenarios.filter((s) => !drafts.some((d) => d.id === s.id)).map((s) => s.name);
      const created: NewScenario[] = [];
      for (const { id, name, request } of drafts) {
        const result = request && applyChange(base.program, request);
        if (result && !result.ok) return failure(result.message);
        // Le nom a pu être pris par un collègue depuis la proposition.
        const free = names.some((other) => sameName(other, name)) ? nextScenarioNames(names, 1)[0] : name;
        names.push(free);
        created.push({
          id,
          name: free,
          prompt,
          program: result ? result.program : base.program,
          summary: result
            ? `À partir de « ${source.name} » : ${describeChange(base.program, result.program, request)}`.slice(0, 500)
            : `Copie de « ${source.name} », version ${base.number}`,
        });
      }
      const status = await store.createScenarios(projectId, created);
      if (status === "forbidden") return READ_ONLY;
      if (status === "limit") {
        return failure(`Un projet est limité à ${MAX_SCENARIOS} scénarios. Supprimez-en un avant d'en créer un autre.`);
      }
      return refreshed();
    },

    /**
     * Remet les scénarios d'une sauvegarde dans un projet qui vient d'être créé avec le programme du
     * premier. Chacun repart à sa version 1 : la sauvegarde ne contient pas l'historique.
     */
    async restore(saved: BackupProject["scenarios"]): Promise<ScenariosResult> {
      const [first] = await store.scenarios(projectId);
      if (!first) return NO_PROJECT;
      const ids = saved.map((_, i) => (i === 0 ? first.id : crypto.randomUUID()));
      if (saved[0].name !== first.name && !(await store.renameScenario(projectId, first.id, saved[0].name))) return READ_ONLY;
      const others = saved.slice(1).map(({ name, program }, i) => ({ id: ids[i + 1], name, program, prompt: null, summary: "Restauré depuis une sauvegarde" }));
      if (others.length > 0 && (await store.createScenarios(projectId, others)) !== "saved") return READ_ONLY;
      const main = saved.findIndex((s) => s.isMain);
      if (main > 0 && !(await store.setMainScenario(projectId, ids[main]))) return READ_ONLY;
      return refreshed();
    },

    async rename(scenarioId: string, name: string): Promise<ScenariosResult> {
      const parsed = scenarioNameSchema.safeParse(name);
      if (!parsed.success) return failure(parsed.error.issues[0].message);
      const { scenarios, scenario } = await find(scenarioId);
      if (!scenario) return NO_SCENARIO;
      if (scenarios.some((s) => s.id !== scenarioId && sameName(s.name, parsed.data))) {
        return failure("Un autre scénario porte déjà ce nom.");
      }
      return (await store.renameScenario(projectId, scenarioId, parsed.data)) ? refreshed() : READ_ONLY;
    },

    async remove(scenarioId: string): Promise<ScenariosResult> {
      const { scenario } = await find(scenarioId);
      // Déjà supprimé : le résultat voulu est atteint.
      if (!scenario) return refreshed();
      if (scenario.isMain) return failure("Le scénario principal ne peut pas être supprimé. Choisissez-en d'abord un autre comme principal.");
      return (await store.deleteScenario(projectId, scenarioId)) ? refreshed() : READ_ONLY;
    },

    async setMain(scenarioId: string): Promise<ScenariosResult> {
      const { scenario } = await find(scenarioId);
      if (!scenario) return NO_SCENARIO;
      return (await store.setMainScenario(projectId, scenarioId)) ? refreshed() : READ_ONLY;
    },
  };
}
export type ScenarioService = ReturnType<typeof scenarioService>;
