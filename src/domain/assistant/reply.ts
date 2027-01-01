import { z } from "zod";
import { applyChange, changeRequestSchema, comparisonRowSchema, describeChange } from "../changes";
import type { Program } from "../program";
import { scenarioNameSchema } from "../projects";
import { UNSUPPORTED_ANSWERS, answerQuery } from "./answers";
import type { BriefLines, HistoryCommand, InteriorSteps, MarketQuestion, ScenarioCommand, Understood, UnitSteps, VariantsRequest } from "./interpretation";
import { buildProposal, type Proposal } from "./proposal";

/** Un tableau à deux colonnes, par exemple « Version 1 » face à « Version 2 ». */
export const comparisonTableSchema = z.object({
  before: z.string().max(60),
  after: z.string().max(60),
  rows: z.array(comparisonRowSchema).max(80),
});
export type ComparisonTable = z.infer<typeof comparisonTableSchema>;

/** Un scénario proposé : de quoi le recalculer, et ses chiffres clés pour la conversation. */
export const variantItemSchema = z.object({
  /** Identifiant du scénario à créer. */
  id: z.uuid(),
  name: scenarioNameSchema,
  title: z.string().max(60).nullable(),
  request: changeRequestSchema.nullable(),
  summary: z.string().max(500),
  totalUnits: z.number(),
  habitableArea: z.number(),
  /** Mesurés face aux autres solutions, pour une étude du terrain. */
  pros: z.array(z.string().max(200)).max(8).default([]),
  cons: z.array(z.string().max(200)).max(8).default([]),
});
export type VariantItem = z.infer<typeof variantItemSchema>;

/** Ce que l'assistant répond. Les deux premières réponses attendent une validation. */
export type Reply =
  | { kind: "proposal"; proposal: Proposal }
  | { kind: "variants"; items: VariantItem[]; notes: string[] }
  /** Change ce qui est affiché, sans rien modifier : inutile de demander une validation. */
  | { kind: "navigate"; to: { type: "scenario"; id: string } | { type: "comparison" }; text: string }
  | { kind: "message"; text: string; suggestions: string[]; table: ComparisonTable | null };

export const message = (text: string, suggestions: string[] = [], table: ComparisonTable | null = null): Reply => ({
  kind: "message",
  text,
  suggestions,
  table,
});

/** Transforme ce qui a été compris en réponse. Tous les chiffres viennent du moteur. */
export function replyTo(
  interpretation: Exclude<Understood, HistoryCommand | ScenarioCommand | VariantsRequest | InteriorSteps | UnitSteps | MarketQuestion | BriefLines>,
  program: Program,
): Reply {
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
          describeChange(program, result.program, request),
          program,
          result.program,
          [...(assumption ? [assumption] : []), ...result.notes],
        ),
      };
    }
  }
}
