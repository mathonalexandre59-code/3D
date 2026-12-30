import { z } from "zod";
import { applyChange, comparisonRowSchema, describeChange } from "../changes";
import type { Program } from "../program";
import { UNSUPPORTED_ANSWERS, answerQuery } from "./answers";
import type { HistoryCommand, Interpretation } from "./interpretation";
import { buildProposal, type Proposal } from "./proposal";

/** Un tableau à deux colonnes, par exemple « Version 1 » face à « Version 2 ». */
export const comparisonTableSchema = z.object({
  before: z.string().max(60),
  after: z.string().max(60),
  rows: z.array(comparisonRowSchema).max(80),
});
export type ComparisonTable = z.infer<typeof comparisonTableSchema>;

/** Ce que l'assistant répond : une proposition à valider, ou un simple message. */
export type Reply =
  | { kind: "proposal"; proposal: Proposal }
  | { kind: "message"; text: string; suggestions: string[]; table: ComparisonTable | null };

export const message = (text: string, suggestions: string[] = [], table: ComparisonTable | null = null): Reply => ({
  kind: "message",
  text,
  suggestions,
  table,
});

/** Transforme ce qui a été compris en réponse. Tous les chiffres viennent du moteur. */
export function replyTo(interpretation: Exclude<Interpretation, HistoryCommand>, program: Program): Reply {
  switch (interpretation.kind) {
    case "question":
      return message(interpretation.queries.map((query) => answerQuery(query, program)).join("\n\n"));
    case "clarify":
      return message(interpretation.question, interpretation.suggestions);
    case "unsupported":
      return message(UNSUPPORTED_ANSWERS[interpretation.topic]);
    case "change": {
      const { request, assumption } = interpretation;
      const result = applyChange(program, request);
      if (!result.ok) return message(result.message);
      return {
        kind: "proposal",
        proposal: buildProposal(
          { type: "change", request },
          describeChange(program, result.program),
          program,
          result.program,
          [...(assumption ? [assumption] : []), ...result.notes],
        ),
      };
    }
  }
}
