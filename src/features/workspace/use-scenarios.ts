import { useCallback, useRef, useState } from "react";
import { applyChange, type ChangeRequest } from "@/domain/changes";
import {
  MemoryScenarioStore,
  mainScenarioOf,
  scenarioService,
  type CreateScenariosInput,
  type Failure,
  type ProgramAction,
  type ProgramRevision,
  type RevisionInfo,
  type Scenario,
  type ScenarioService,
} from "@/domain/projects";
import {
  commitAction,
  createScenarios,
  deleteScenario,
  loadRevision,
  openScenario,
  renameScenario,
  setMainScenario,
} from "@/server/projects/scenario-actions";

const OFFLINE: Failure = {
  status: "error",
  message: "La connexion a échoué. Vérifiez votre réseau, puis réessayez.",
};

/** Restaurer une sauvegarde se fait depuis « Paramètres », jamais dans un projet ouvert. */
type OpenProjectService = Omit<ScenarioService, "restore">;

/** Les opérations, exécutées par le serveur. */
const remoteService = (projectId: string): OpenProjectService => ({
  open: (id) => openScenario(projectId, id),
  loadRevision: (scenarioId, revisionId) => loadRevision(projectId, scenarioId, revisionId),
  commit: (input) => commitAction(projectId, input),
  create: (input) => createScenarios(projectId, input),
  rename: (id, name) => renameScenario(projectId, id, name),
  remove: (id) => deleteScenario(projectId, id),
  setMain: (id) => setMainScenario(projectId, id),
});

/** Mode démonstration : les mêmes opérations, dans la mémoire du navigateur. */
const screenService = (projectId: string, scenarios: Scenario[]): OpenProjectService =>
  scenarioService(
    new MemoryScenarioStore(
      scenarios.map(({ revision, ...s }) => ({ ...s, currentId: revision.id, revisions: [revision] })),
    ),
    projectId,
  );

/**
 * Les scénarios du projet, celui qui est affiché et son historique. TOUT changement passe
 * par ici, qu'il vienne de la conversation, d'un bouton ou de la comparaison.
 */
export function useScenarios({
  projectId,
  initialScenarios,
  initialScenarioId,
  initialHistory,
  canSave,
}: {
  projectId: string;
  initialScenarios: Scenario[];
  initialScenarioId: string;
  initialHistory: RevisionInfo[];
  /** Faux en mode démonstration : rien n'est enregistré. */
  canSave: boolean;
}) {
  const [service] = useState(() => (canSave ? remoteService(projectId) : screenService(projectId, initialScenarios)));
  const [{ scenarios, activeId, history }, setState] = useState({
    scenarios: initialScenarios,
    activeId: initialScenarioId,
    history: initialHistory,
  });
  const [committing, setCommitting] = useState(false);
  const active = scenarios.find((s) => s.id === activeId) ?? mainScenarioOf(scenarios);
  const { revision } = active;

  // Une version ne change jamais : inutile de la retélécharger.
  const known = useRef(new Map<string, ProgramRevision>());
  const load = useCallback(
    async (id: string): Promise<ProgramRevision | null> => {
      if (id === revision.id) return revision;
      const cached = known.current.get(id);
      if (cached) return cached;
      const loaded = await service.loadRevision(active.id, id);
      if (loaded) known.current.set(id, loaded);
      return loaded;
    },
    [service, active.id, revision],
  );

  const run = async <T,>(operation: () => Promise<T>): Promise<T | Failure> => {
    setCommitting(true);
    try {
      return await operation();
    } catch {
      return OFFLINE;
    } finally {
      setCommitting(false);
    }
  };

  /** Relit un scénario tel qu'il est enregistré, et l'affiche. */
  const show = async (id: string, list: Scenario[] = scenarios) => {
    const result = await service.open(id);
    if (result.status === "opened") {
      const { scenario } = result;
      setState({
        scenarios: list.map((s) => (s.id === scenario.id ? scenario : s)),
        activeId: scenario.id,
        history: result.history,
      });
    }
    return result;
  };
  /** Remplace la liste. Si le scénario affiché a disparu ou changé, il est relu. */
  const replaceAll = async (list: Scenario[], wantedId = active.id) => {
    const target = list.find((s) => s.id === wantedId) ?? mainScenarioOf(list);
    if (target.id === active.id && target.revision.id === revision.id) {
      setState({ scenarios: list, activeId: target.id, history });
    } else {
      await show(target.id, list);
    }
  };
  const update = (operation: () => ReturnType<ScenarioService["rename"]>, wantedId?: string) =>
    run(async () => {
      const result = await operation();
      if (result.status === "saved") await replaceAll(result.scenarios, wantedId);
      return result;
    });

  return {
    scenarios,
    active,
    revision,
    history,
    load,
    committing,
    open: (id: string) => run(() => show(id)),
    commit: (action: ProgramAction, prompt: string | null) =>
      run(async () => {
        const result = await service.commit({ scenarioId: active.id, baseRevisionId: revision.id, action, prompt });
        if (result.status !== "error") {
          known.current.set(revision.id, revision);
          setState({
            scenarios: scenarios.map((s) => (s.id === active.id ? { ...s, revision: result.revision } : s)),
            activeId: active.id,
            history: result.history,
          });
        }
        return result;
      }),
    /**
     * Enregistre un changement dans le scénario affiché, puis `shared` dans les autres, chacun avec son
     * historique. S'il est refusé pour le premier, les autres ne sont pas touchés. `left` : ceux qui
     * n'ont pas pu suivre.
     */
    commitAll: (request: ChangeRequest, shared: ChangeRequest) =>
      run(async () => {
        const result = await service.commit({ scenarioId: active.id, baseRevisionId: revision.id, action: { type: "change", request }, prompt: null });
        if (result.status !== "saved") return { ...result, left: [] as string[] };
        const list = scenarios.map((s) => (s.id === active.id ? { ...s, revision: result.revision } : s));
        const left: string[] = [];
        for (const [i, other] of list.entries()) {
          const check = other.id === active.id ? null : applyChange(other.revision.program, shared);
          if (!check || (!check.ok && check.code === "no_change")) continue;
          const own = await service
            .commit({ scenarioId: other.id, baseRevisionId: other.revision.id, action: { type: "change", request: shared }, prompt: null })
            .catch(() => OFFLINE);
          if (own.status !== "error") list[i] = { ...other, revision: own.revision };
          if (own.status !== "saved") left.push(other.name);
        }
        known.current.set(revision.id, revision);
        setState({ scenarios: list, activeId: active.id, history: result.history });
        return { ...result, left };
      }),
    /** Crée des scénarios à partir de la version affichée, puis affiche `openId` s'il est donné. */
    create: (input: Pick<CreateScenariosInput, "drafts" | "prompt">, openId?: string) =>
      update(() => service.create({ scenarioId: active.id, revisionId: revision.id, ...input }), openId),
    rename: (id: string, name: string) => update(() => service.rename(id, name)),
    remove: (id: string) => update(() => service.remove(id)),
    setMain: (id: string) => update(() => service.setMain(id)),
  };
}
export type Scenarios = ReturnType<typeof useScenarios>;
