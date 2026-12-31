import { changedRows, describeChange, isSameProgram } from "../changes";
import { plural } from "../program";
import {
  actionTo,
  redoTarget,
  restoreSummary,
  undoTarget,
  type LoadRevision,
  type ProgramRevision,
  type RevisionInfo,
} from "../projects";
import type { HistoryCommand } from "./interpretation";
import { buildProposal } from "./proposal";
import { message, type Reply } from "./reply";

export interface HistoryContext {
  current: ProgramRevision;
  /** Toutes les versions, de la plus récente à la plus ancienne. */
  history: readonly RevisionInfo[];
  load: LoadRevision;
}

const MISSING = message("Cette version est introuvable.");

/** Répond à une demande sur l'historique. Changer de version reste une proposition à valider. */
export async function replyToHistory(
  { action, versions }: HistoryCommand,
  { current, history, load }: HistoryContext,
): Promise<Reply> {
  const find = (number: number) => history.find((r) => r.number === number);
  const unknown = versions.find((number) => !find(number));
  if (unknown !== undefined) {
    return message(
      `La version ${unknown} n'existe pas. La dernière version enregistrée est la version ${history[0]?.number ?? current.number}.`,
      ["Montre l'historique"],
    );
  }

  const propose = async (target: RevisionInfo, note: string): Promise<Reply> => {
    const revision = await load(target.id);
    if (!revision) return MISSING;
    return {
      kind: "proposal",
      proposal: buildProposal(actionTo(target, current), restoreSummary(target), current.program, revision.program, [note]),
    };
  };

  switch (action) {
    case "undo": {
      const target = undoTarget(history, current);
      if (!target) return message("Il n'y a rien à annuler : vous êtes sur la première version du programme.");
      return propose(target, `Annule « ${current.summary} ». Cette modification reste dans l'historique et peut être rétablie.`);
    }
    case "redo": {
      const target = redoTarget(history, current);
      if (!target) return message("Il n'y a aucune modification annulée à rétablir.");
      return propose(target, `Rétablit « ${target.summary} ».`);
    }
    case "restore": {
      const target = versions.length > 0 ? find(versions[0]) : undefined;
      if (!target) return message("À quelle version voulez-vous revenir ?", ["Montre l'historique"]);
      if (target.id === current.id) return message(`Vous êtes déjà sur la version ${target.number}.`);
      return propose(
        target,
        actionTo(target, current).type === "move"
          ? "Rien n'est effacé : la version actuelle reste dans l'historique."
          : `Rien n'est effacé : la version ${target.number} sera recopiée dans une nouvelle version.`,
      );
    }
    case "compare": {
      const pair =
        versions.length > 0
          ? [find(versions[0])!, versions.length > 1 ? find(versions[1])! : current]
          : [undoTarget(history, current) ?? redoTarget(history, current), current];
      const [before, after] = pair.sort((a, b) => (a?.number ?? 0) - (b?.number ?? 0));
      if (!before || !after) return message("Le projet n'a qu'une seule version : il n'y a rien à comparer pour l'instant.");
      if (before.id === after.id) return message(`Il faut deux versions différentes : ${before.number} est la seule citée.`);
      const [a, b] = await Promise.all([load(before.id), load(after.id)]);
      if (!a || !b) return MISSING;
      if (isSameProgram(a.program, b.program)) {
        return message(`Les versions ${a.number} et ${b.number} contiennent le même programme.`);
      }
      return message(`De la version ${a.number} à la version ${b.number} : ${describeChange(a.program, b.program)}.`, [], {
        before: `Version ${a.number}`,
        after: `Version ${b.number}`,
        rows: changedRows(a.program, b.program),
      });
    }
    case "list": {
      const shown = history.slice(0, 6);
      return message(
        [
          `Le projet compte ${plural(history.length, "version")}.`,
          ...shown.map((r) => `Version ${r.number}${r.id === current.id ? " (actuelle)" : ""} : ${r.summary}`),
          "Pour les revoir dans la maquette : « Bâtiment », « Voir le détail », puis « Historique ».",
        ].join("\n"),
      );
    }
  }
}
