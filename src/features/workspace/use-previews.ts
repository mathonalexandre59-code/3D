import { useEffect, useMemo, useState } from "react";
import type { DecisionEntry } from "@/domain/assistant";
import { applyChange, type ChangeRequest } from "@/domain/changes";
import type { Program } from "@/domain/program";
import type { ProgramRevision } from "@/domain/projects";
import type { Scenarios } from "./use-scenarios";

/** Un programme proposé, que l'on peut regarder avant de décider. */
export interface Preview {
  id: string;
  /** Texte court du bouton : « Proposition », « B ». */
  label: string;
  name: string;
  /** Ce qui le distingue du programme affiché. */
  summary: string;
  program: Program;
  notice: string;
}
export const PROPOSAL = "proposal";

const programWith = (current: Program, request: ChangeRequest | null): Program | null => {
  if (!request) return current;
  const result = applyChange(current, request);
  return result.ok ? result.program : null;
};

/** Les programmes que donnerait la décision en attente, si elle était acceptée. */
export function usePreviews(pending: DecisionEntry | null, { scenarios, revision, load }: Scenarios): Preview[] {
  const { program: current } = revision;

  // Annuler ou revenir à une version : son programme est peut-être à télécharger.
  const action = pending?.kind === "proposal" ? pending.proposal.action : null;
  const targetId = action && "revisionId" in action ? action.revisionId : null;
  const [target, setTarget] = useState<ProgramRevision | null>(null);
  useEffect(() => {
    if (targetId) void load(targetId).then(setTarget, () => setTarget(null));
  }, [targetId, load]);

  return useMemo(() => {
    if (pending?.kind === "variants") {
      return pending.items.flatMap(({ id, name, title, summary, request }): Preview[] => {
        const program = programWith(current, request);
        if (!program) return [];
        return [
          {
            id,
            label: name.replace(/^Scénario /, ""),
            name,
            summary: title ?? summary,
            program,
            notice: `Chiffres de « ${name} », proposé. Rien n'est encore enregistré.`,
          },
        ];
      });
    }
    if (!pending || !action) return [];
    const program =
      action.type === "change"
        ? programWith(current, action.request)
        : action.type === "main"
          ? scenarios.find((s) => s.id === action.scenarioId)?.revision.program
          : target?.id === action.revisionId
            ? target.program
            : null;
    if (!program) return [];
    return [
      {
        id: PROPOSAL,
        label: "Proposition",
        name: "Proposition",
        summary: pending.proposal.summary,
        program,
        notice: "Chiffres de la proposition. Rien n'est encore enregistré.",
      },
    ];
  }, [pending, action, current, scenarios, target]);
}
