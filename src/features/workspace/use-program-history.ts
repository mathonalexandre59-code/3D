import { useCallback, useRef, useState } from "react";
import {
  programAfter,
  toInfo,
  type ProgramAction,
  type ProgramRevision,
  type Project,
  type RevisionInfo,
} from "@/domain/projects";
import { commitAction, loadRevision, type CommitResult } from "@/server/projects/revision-actions";

const OFFLINE = "La connexion a échoué. Vérifiez votre réseau, puis réessayez.";

/**
 * La version courante du programme et son historique. TOUT changement de version passe
 * par `commit`, qu'il vienne de la conversation, d'un bouton ou de l'historique.
 */
export function useProgramHistory(
  project: Project,
  initialHistory: RevisionInfo[],
  /** Faux en mode démonstration : les versions n'existent qu'à l'écran. */
  canSave: boolean,
) {
  const [{ revision, history }, setState] = useState({
    revision: project.mainScenario.revision,
    history: initialHistory,
  });
  const [committing, setCommitting] = useState(false);
  // Une version ne change jamais : inutile de la retélécharger.
  const known = useRef(new Map([[revision.id, revision]]));

  const load = useCallback(
    async (id: string): Promise<ProgramRevision | null> => {
      const cached = known.current.get(id);
      if (cached || !canSave) return cached ?? null;
      const loaded = await loadRevision(project.id, id);
      if (loaded) known.current.set(id, loaded);
      return loaded;
    },
    [project.id, canSave],
  );

  const commit = async (action: ProgramAction, prompt: string | null): Promise<CommitResult> => {
    setCommitting(true);
    const result: CommitResult = await (
      canSave
        ? commitAction({ projectId: project.id, baseRevisionId: revision.id, action, prompt })
        : commitOnScreen(action, prompt)
    ).catch(() => ({ status: "error", message: OFFLINE }));
    setCommitting(false);
    if (result.status !== "error") {
      known.current.set(result.revision.id, result.revision);
      setState({ revision: result.revision, history: result.history });
    }
    return result;
  };

  /** Mode démonstration : même calcul que le serveur, sans enregistrement. */
  const commitOnScreen = async (action: ProgramAction, prompt: string | null): Promise<CommitResult> => {
    const next = await programAfter(action, revision, load);
    if (!next.ok) return { status: "error", message: next.message };
    const target = action.type === "move" ? await load(action.revisionId) : null;
    if (target) return { status: "saved", revision: target, history };
    const created: ProgramRevision = {
      id: crypto.randomUUID(),
      number: Math.max(...history.map((r) => r.number)) + 1,
      parentId: revision.id,
      summary: next.summary,
      prompt,
      createdAt: new Date().toISOString(),
      program: next.program,
    };
    return { status: "saved", revision: created, history: [toInfo(created), ...history] };
  };

  return { revision, history, load, commit, committing };
}
export type ProgramHistory = ReturnType<typeof useProgramHistory>;
