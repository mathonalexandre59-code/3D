import { applyChange, describeChange, type ChangeRequest } from "../changes";
import type { Program } from "../program";
import { UNSUPPORTED_ANSWERS, answerQuery } from "./answers";
import type { Interpretation } from "./interpretation";

/** Ce que l'assistant répond : une proposition à valider, ou un simple message. */
export type Reply =
  | {
      kind: "proposal";
      /** L'instruction à renvoyer au serveur si l'utilisateur accepte. */
      request: ChangeRequest;
      /** Le programme tel qu'il serait après validation. */
      program: Program;
      summary: string;
      notes: string[];
    }
  | { kind: "message"; text: string; suggestions: string[] };

const message = (text: string, suggestions: string[] = []): Reply => ({ kind: "message", text, suggestions });

/** Transforme ce qui a été compris en réponse. Tous les chiffres viennent du moteur. */
export function replyTo(interpretation: Interpretation, program: Program): Reply {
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
        request,
        program: result.program,
        summary: describeChange(program, result.program),
        notes: [...(assumption ? [assumption] : []), ...result.notes],
      };
    }
  }
}
