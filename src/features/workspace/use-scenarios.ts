import { useCallback, useRef, useState, type RefObject } from "react";
import { applyChange, type ChangeRequest } from "@/domain/changes";
import type { Program } from "@/domain/program";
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

/** Ce que quelqu'un d'autre a enregistré : tous les scénarios, et l'historique de celui qui s'affiche. */
export interface Update {
  scenarios: Scenario[];
  history: RevisionInfo[];
}
/** Ce que l'écran répond quand une version arrive sans qu'il l'ait demandée. */
export interface Arrival {
  /** Faux si elle ferait perdre un travail pas encore enregistré. `null` : le scénario affiché a disparu. */
  mayShow: (program: Program | null) => boolean;
  onShown: (before: Scenario, after: Scenario, history: RevisionInfo[]) => void;
}
/**
 * Refait une action sur la version qu'un collègue vient d'enregistrer, si les deux changements
 * s'additionnent. `null` : ils portent sur la même chose, c'est à l'utilisateur de choisir.
 */
type OnTop = (theirs: Program) => ProgramAction | null;
const MAX_ATTEMPTS = 4;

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
  arrival,
}: {
  projectId: string;
  initialScenarios: Scenario[];
  initialScenarioId: string;
  initialHistory: RevisionInfo[];
  /** Faux en mode démonstration : rien n'est enregistré. */
  canSave: boolean;
  arrival: RefObject<Arrival>;
}) {
  const [service] = useState(() => (canSave ? remoteService(projectId) : screenService(projectId, initialScenarios)));
  const [{ scenarios, activeId, history }, setState] = useState({
    scenarios: initialScenarios,
    activeId: initialScenarioId,
    history: initialHistory,
  });
  /** Une version de quelqu'un d'autre, retenue pour ne pas effacer un travail en cours. */
  const [waiting, setWaiting] = useState<Update | null>(null);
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

  const display = (next: Update & { activeId: string }) => {
    known.current.set(revision.id, revision);
    setWaiting(null);
    setState(next);
  };
  /**
   * Affiche ce que quelqu'un d'autre a enregistré, sauf si un travail en cours serait perdu : la
   * version attend alors que l'utilisateur choisisse. Renvoie vrai si elle est affichée.
   */
  const receive = (update: Update): boolean => {
    const same = update.scenarios.find((s) => s.id === active.id);
    const next = same ?? mainScenarioOf(update.scenarios);
    const isNews = next.id !== active.id || next.revision.id !== revision.id;
    if (isNews && !arrival.current.mayShow(same ? same.revision.program : null)) {
      setWaiting(update);
      // Le reste de la liste, lui, peut suivre.
      if (same) setState((now) => ({ ...now, scenarios: update.scenarios.map((s) => (s.id === active.id ? { ...s, revision } : s)) }));
      return false;
    }
    display({ ...update, activeId: next.id });
    if (isNews) arrival.current.onShown(active, next, update.history);
    return true;
  };
  const withRevision = (revision: ProgramRevision) => scenarios.map((s) => (s.id === active.id ? { ...s, revision } : s));

  /** Relit un scénario tel qu'il est enregistré, et l'affiche. */
  const show = async (id: string, list: Scenario[] = scenarios) => {
    const result = await service.open(id);
    if (result.status === "opened") {
      const { scenario, history } = result;
      const update = { scenarios: list.map((s) => (s.id === scenario.id ? scenario : s)), history };
      if (id === active.id) receive(update);
      else display({ ...update, activeId: id });
    }
    return result;
  };
  /** Remplace la liste. Si le scénario affiché a disparu ou changé, il est relu. */
  const replaceAll = async (list: Scenario[], wantedId = active.id) => {
    const target = list.find((s) => s.id === wantedId) ?? mainScenarioOf(list);
    if (target.id === active.id && target.revision.id === revision.id) display({ scenarios: list, activeId: target.id, history });
    else await show(target.id, list);
  };
  /** Enregistre dans le scénario affiché, au besoin à la suite d'un collègue. `after` : la version de celui-ci. */
  const save = async (action: ProgramAction, prompt: string | null, onTop?: OnTop) => {
    let base = revision;
    let next: ProgramAction = action;
    for (let attempt = 1; ; attempt++) {
      const result = await service.commit({ scenarioId: active.id, baseRevisionId: base.id, action: next, prompt });
      if (result.status === "saved") return { ...result, after: base === revision ? null : base };
      if (result.status === "error") return result;
      const again = attempt < MAX_ATTEMPTS ? onTop?.(result.revision.program) : null;
      // `shown` : sa version est à l'écran. Sinon elle attend, et un choix est proposé.
      if (!again) return { ...result, shown: receive({ scenarios: withRevision(result.revision), history: result.history }) };
      base = result.revision;
      next = again;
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
    waiting,
    receive,
    open: (id: string) => run(() => show(id)),
    /** Si quelqu'un a enregistré entre-temps, `onTop` dit comment s'y ajouter. Sans lui, rien n'est enregistré. */
    commit: (action: ProgramAction, prompt: string | null, onTop?: OnTop) =>
      run(async () => {
        const result = await save(action, prompt, onTop);
        if (result.status === "saved") display({ scenarios: withRevision(result.revision), activeId: active.id, history: result.history });
        return result;
      }),
    /**
     * Enregistre un changement dans le scénario affiché, puis `shared` dans les autres, chacun avec son
     * historique. S'il est refusé pour le premier, les autres ne sont pas touchés. `left` : ceux qui
     * n'ont pas pu suivre.
     */
    commitAll: (request: ChangeRequest, shared: ChangeRequest, onTop?: OnTop) =>
      run(async () => {
        const result = await save({ type: "change", request }, null, onTop);
        if (result.status !== "saved") return { ...result, left: [] as string[] };
        const list = withRevision(result.revision);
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
        display({ scenarios: list, activeId: active.id, history: result.history });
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
