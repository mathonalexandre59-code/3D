import { z } from "zod";
import { applyChange, changedRows, comparisonRowSchema, describeChange } from "../changes";
import type { Program } from "../program";
import { programActionSchema } from "../projects";
import { checkCoherence } from "../review";

/** Ce qu'une proposition peut faire : changer le programme, ou choisir le scénario principal. */
const proposalActionSchema = z.union([
  programActionSchema,
  z.object({ type: z.literal("main"), scenarioId: z.uuid() }),
]);
export type ProposalAction = z.infer<typeof proposalActionSchema>;

/**
 * Une modification proposée, telle qu'elle est montrée et conservée dans la
 * conversation : l'action et ses effets chiffrés, mais pas le programme entier.
 */
export const proposalSchema = z.object({
  action: proposalActionSchema,
  summary: z.string().max(500),
  rows: z.array(comparisonRowSchema).max(80),
  /** Nombre de logements, s'il ne change pas. */
  keptTotal: z.number().nullable(),
  notes: z.array(z.string().max(500)).max(20),
  /** Points de vigilance que la modification ferait apparaître. */
  warnings: z.array(z.string().max(500)).max(50),
});
export type Proposal = z.infer<typeof proposalSchema>;

const warningsOf = (program: Program) => checkCoherence(program).map((w) => w.message);

export function buildProposal(
  action: ProposalAction,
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

/**
 * La même demande, recalculée sur une autre version du programme : un collègue a enregistré la sienne
 * pendant que celle-ci attendait une décision. Le message dit pourquoi elle ne s'applique plus.
 */
export function renewProposal(proposal: Proposal, program: Program): { ok: true; proposal: Proposal } | { ok: false; message: string } {
  const { action } = proposal;
  if (action.type === "main") return { ok: true, proposal };
  if (action.type !== "change") return { ok: false, message: "Elle revenait à une version qui n'est plus la précédente." };
  const result = applyChange(program, action.request);
  if (!result.ok) return { ok: false, message: result.message };
  return { ok: true, proposal: buildProposal(action, describeChange(program, result.program, action.request), program, result.program, result.notes) };
}
