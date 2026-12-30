import { z } from "zod";
import { changedRows, comparisonRowSchema } from "../changes";
import { checkProgram, computeMetrics, type Program } from "../program";
import { programActionSchema, type ProgramAction } from "../projects";

/**
 * Une modification proposée, telle qu'elle est montrée et conservée dans la
 * conversation : l'action et ses effets chiffrés, mais pas le programme entier.
 */
export const proposalSchema = z.object({
  action: programActionSchema,
  summary: z.string().max(500),
  rows: z.array(comparisonRowSchema).max(80),
  /** Nombre de logements, s'il ne change pas. */
  keptTotal: z.number().nullable(),
  notes: z.array(z.string().max(500)).max(20),
  /** Points de vigilance que la modification ferait apparaître. */
  warnings: z.array(z.string().max(500)).max(50),
});
export type Proposal = z.infer<typeof proposalSchema>;

const warningsOf = (program: Program) => checkProgram(computeMetrics(program)).map((w) => w.message);

export function buildProposal(
  action: ProgramAction,
  summary: string,
  before: Program,
  after: Program,
  notes: string[] = [],
): Proposal {
  const known = new Set(warningsOf(before));
  const total = after.units.length;
  return {
    action,
    summary,
    rows: changedRows(before, after),
    keptTotal: total === before.units.length ? total : null,
    notes,
    warnings: warningsOf(after).filter((w) => !known.has(w)),
  };
}
