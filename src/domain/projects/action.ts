import { z } from "zod";
import { applyChange, changeRequestSchema, describeChange } from "../changes";
import type { Program } from "../program";
import { restoreSummary } from "./history";
import type { ProgramRevision, RevisionInfo } from "./types";

/**
 * Ce que l'utilisateur peut valider. Le navigateur envoie l'ACTION, jamais le
 * programme obtenu : le serveur refait le calcul.
 */
export const programActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("change"), request: changeRequestSchema }),
  /** Annuler ou rétablir : une version voisine redevient courante, rien n'est créé. */
  z.object({ type: z.literal("move"), revisionId: z.uuid() }),
  /** Revenir à une version plus lointaine : son contenu est recopié dans une nouvelle version. */
  z.object({ type: z.literal("restore"), revisionId: z.uuid() }),
]);
export type ProgramAction = z.infer<typeof programActionSchema>;

/** L'action qui ramène à une version donnée, la plus simple possible. */
export function actionTo(target: RevisionInfo, current: RevisionInfo): ProgramAction {
  const isNeighbour = target.id === current.parentId || target.parentId === current.id;
  return { type: isNeighbour ? "move" : "restore", revisionId: target.id };
}

export type LoadRevision = (id: string) => Promise<ProgramRevision | null>;

/** Le programme après une action, et la phrase à garder dans l'historique. N'enregistre rien. */
export async function programAfter(
  action: ProgramAction,
  current: ProgramRevision,
  load: LoadRevision,
): Promise<{ ok: true; program: Program; summary: string } | { ok: false; message: string }> {
  if (action.type === "change") {
    const result = applyChange(current.program, action.request);
    if (!result.ok) return result;
    return { ok: true, program: result.program, summary: describeChange(current.program, result.program, action.request) };
  }
  const target = await load(action.revisionId);
  return target
    ? { ok: true, program: target.program, summary: restoreSummary(target) }
    : { ok: false, message: "Cette version est introuvable." };
}
