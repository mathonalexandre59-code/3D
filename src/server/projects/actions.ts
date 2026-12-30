"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { briefErrors, programFromBrief, projectBriefSchema } from "@/domain/projects";
import { requireSession } from "../auth/session";
import { documentStore } from "../documents";
import { loadCommunes } from "../market/files";
import { ReadOnlyStorageError, newDemoProject, projectRepository } from "./index";

export interface ActionResult {
  error?: string;
  fieldErrors?: Record<string, string>;
}

function failure(context: string, error: unknown): ActionResult {
  if (error instanceof ReadOnlyStorageError) {
    return {
      error:
        "Aucune base de données n'est configurée : le projet ne peut pas être enregistré. " +
        "Le guide d'installation explique comment la connecter.",
    };
  }
  console.error(`[projets] ${context} :`, error);
  return { error: "L'enregistrement a échoué. Vos données sont toujours à l'écran : réessayez." };
}

/** Crée un projet et renvoie son identifiant : le navigateur peut avoir un plan à y joindre. */
export async function createProject(input: unknown): Promise<ActionResult & { id?: string }> {
  await requireSession();
  const parsed = projectBriefSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "Certaines informations sont à corriger.", fieldErrors: briefErrors(parsed.error) };
  }
  const { name, city, communeCode, brief } = parsed.data;
  try {
    if (communeCode && !(await loadCommunes()).has(communeCode)) {
      return { error: "Certaines informations sont à corriger.", fieldErrors: { city: "Choisissez la commune dans la liste." } };
    }
    const program = programFromBrief(parsed.data);
    const id = await (await projectRepository()).create({ name, city, communeCode, brief, program });
    revalidatePath("/");
    return { id };
  } catch (error) {
    return failure("création impossible", error);
  }
}

/** Les fichiers d'abord : une fois le projet supprimé, plus rien ne permettrait de les retrouver. */
async function removeProject(id: string): Promise<boolean> {
  return (await (await documentStore()).clearProject(id)) && (await projectRepository()).delete(id);
}

export async function deleteProject(id: string): Promise<ActionResult> {
  await requireSession();
  try {
    if (!(await removeProject(String(id)))) return { error: "Ce projet n'existe plus ou vous n'avez pas le droit de le supprimer." };
  } catch (error) {
    return failure("suppression impossible", error);
  }
  revalidatePath("/");
  return {};
}

/** Une Résidence Horizon neuve remplace celles de l'utilisateur. Ses autres projets ne sont pas touchés. */
export async function resetDemoProject(): Promise<ActionResult> {
  await requireSession();
  let id: string;
  try {
    const repository = await projectRepository();
    const previous = await repository.ownDemos();
    // La nouvelle d'abord : un échec ne laisse jamais l'utilisateur sans démonstration.
    id = await repository.create(newDemoProject());
    const removed = await Promise.all(previous.map(removeProject));
    if (removed.includes(false)) {
      revalidatePath("/");
      return { error: "Une démonstration neuve est créée, mais une ancienne n'a pas pu être supprimée. Seul un propriétaire de l'organisation peut le faire." };
    }
  } catch (error) {
    return failure("remise à zéro de la démonstration impossible", error);
  }
  revalidatePath("/");
  redirect(`/projets/${id}`);
}
