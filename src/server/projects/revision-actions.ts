"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MAX_MESSAGE_LENGTH } from "@/domain/assistant";
import { programActionSchema, programAfter, type ProgramRevision, type RevisionInfo } from "@/domain/projects";
import { requireSession } from "../auth/session";
import { ReadOnlyStorageError, projectRepository } from "./index";
import type { ProjectRepository, SaveResult } from "./repository";

const commitSchema = z.object({
  projectId: z.uuid(),
  baseRevisionId: z.uuid(),
  action: programActionSchema,
  prompt: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH).nullable(),
});
export type CommitInput = z.infer<typeof commitSchema>;

/** La version devenue courante, et l'historique à jour. */
type Current = { revision: ProgramRevision; history: RevisionInfo[] };
export type CommitResult =
  | ({ status: "saved" } & Current)
  /** Le programme a changé entre-temps : rien n'est enregistré. */
  | ({ status: "conflict" } & Current)
  | { status: "error"; message: string };

const error = (message: string) => ({ status: "error" as const, message });

/**
 * Enregistre ce que l'utilisateur a validé : une modification, une annulation ou un
 * retour à une version. Le serveur refait le calcul à partir de la version enregistrée.
 */
export async function commitAction(input: CommitInput): Promise<CommitResult> {
  await requireSession();
  const parsed = commitSchema.safeParse(input);
  if (!parsed.success) return error("Cette demande n'est pas valide.");
  const { projectId } = parsed.data;
  try {
    const repository = await projectRepository();
    const project = await repository.get(projectId);
    if (!project) return error("Ce projet n'existe plus ou vous n'y avez pas accès.");
    const { id: scenarioId, revision: current } = project.mainScenario;

    const result = await save(repository, projectId, scenarioId, current, parsed.data);
    if (result.status === "error") return result;
    if (result.status === "forbidden") return error("Votre accès permet de consulter ce projet, pas de le modifier.");

    const revision =
      result.status === "saved" ? result.revision : (await repository.get(projectId))?.mainScenario.revision;
    if (!revision) return error("Ce projet n'existe plus.");
    // Rafraîchit la liste des projets, et cette page si l'on y revient par « Précédent ».
    revalidatePath("/", "layout");
    return { status: result.status, revision, history: await repository.history(projectId, scenarioId) };
  } catch (cause) {
    if (cause instanceof ReadOnlyStorageError) return error(cause.message);
    console.error("[projets] enregistrement impossible :", cause);
    return error("L'enregistrement a échoué. Rien n'a été modifié : réessayez.");
  }
}

async function save(
  repository: ProjectRepository,
  projectId: string,
  scenarioId: string,
  current: ProgramRevision,
  { baseRevisionId, action, prompt }: CommitInput,
): Promise<SaveResult | { status: "error"; message: string }> {
  if (current.id !== baseRevisionId) return { status: "conflict" };
  if (action.type === "move") return repository.moveTo(projectId, scenarioId, baseRevisionId, action.revisionId);
  const next = await programAfter(action, current, (id) => repository.getRevision(projectId, scenarioId, id));
  if (!next.ok) return error(next.message);
  const { program, summary } = next;
  return repository.addRevision(projectId, scenarioId, { baseRevisionId, program, summary, prompt });
}

/** Une ancienne version, avec son programme, pour la consulter ou la comparer. */
export async function loadRevision(projectId: string, revisionId: string): Promise<ProgramRevision | null> {
  await requireSession();
  const ids = z.tuple([z.uuid(), z.uuid()]).safeParse([projectId, revisionId]);
  if (!ids.success) return null;
  const repository = await projectRepository();
  const project = await repository.get(projectId);
  return project && repository.getRevision(projectId, project.mainScenario.id, revisionId);
}
