"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { briefErrors, programFromBrief, projectBriefSchema } from "@/domain/projects";
import { requireSession } from "../auth/session";
import { documentStore } from "../documents";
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
  const { name, city, brief } = parsed.data;
  try {
    const program = programFromBrief(parsed.data);
    const id = await (await projectRepository()).create({ name, city, brief, program });
    revalidatePath("/");
    return { id };
  } catch (error) {
    return failure("création impossible", error);
  }
}

export async function deleteProject(id: string): Promise<ActionResult> {
  await requireSession();
  try {
    // Les fichiers d'abord : une fois le projet supprimé, plus rien ne permettrait de les retrouver.
    const cleared = await (await documentStore()).clearProject(String(id));
    const deleted = cleared && (await (await projectRepository()).delete(String(id)));
    if (!deleted) return { error: "Ce projet n'existe plus ou vous n'avez pas le droit de le supprimer." };
  } catch (error) {
    return failure("suppression impossible", error);
  }
  revalidatePath("/");
  return {};
}

export async function recreateDemoProject(): Promise<ActionResult> {
  await requireSession();
  let id: string;
  try {
    id = await (await projectRepository()).create(newDemoProject());
  } catch (error) {
    return failure("création de la démonstration impossible", error);
  }
  revalidatePath("/");
  redirect(`/projets/${id}`);
}
