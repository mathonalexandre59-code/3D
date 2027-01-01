"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { startFromSite, startWithProgram, type ProjectStart } from "@/domain/assistant";
import { backupProjectSchema, briefErrors, programFromBrief, projectBriefSchema, projectDetailsSchema, restoredName, scenarioService, type BackupProject, type ProjectDetails } from "@/domain/projects";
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
export async function createProject(input: unknown): Promise<ActionResult & { id?: string; /** L'écran à ouvrir d'abord. */ open?: "scenarios" | "terrain" }> {
  await requireSession();
  const parsed = projectBriefSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "Certaines informations sont à corriger.", fieldErrors: briefErrors(parsed.error) };
  }
  const { name, city, communeCode, brief, toStudy } = parsed.data;
  try {
    if (communeCode && !(await loadCommunes()).has(communeCode)) {
      return { error: "Certaines informations sont à corriger.", fieldErrors: { city: "Choisissez la commune dans la liste." } };
    }
    const program = programFromBrief(parsed.data);
    const start = toStudy ? startFromSite(program) : startWithProgram(program);
    if (!start.ok) return { error: start.message };
    const repository = await projectRepository();
    const id = await repository.create({ name, city, communeCode, brief, program: start.program });
    if (start.welcome.length > 0) {
      // Le projet existe déjà : un échec ici ne doit pas inviter à le créer une seconde fois.
      await addStudiedScenarios(id, start).catch((e) => console.error("[projets] scénarios de l'étude non créés :", e));
    }
    revalidatePath("/projets");
    return { id, open: start.drafts.length > 0 ? "scenarios" : program.site ? "terrain" : undefined };
  } catch (error) {
    return failure("création impossible", error);
  }
}

/** Les autres implantations trouvées, et le message qui les présente. */
async function addStudiedScenarios(id: string, { drafts, welcome }: Extract<ProjectStart, { ok: true }>) {
  const repository = await projectRepository();
  if (drafts.length > 0) {
    const [first] = await repository.scenarios(id);
    const result = await scenarioService(repository, id).create({ scenarioId: first.id, revisionId: first.revision.id, drafts, prompt: "Étude du terrain à la création du projet" });
    if (result.status === "error") throw new Error(result.message);
  }
  await repository.saveConversation(id, welcome);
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
  revalidatePath("/projets");
  return {};
}

/** Change le nom et la ville. Les données de marché suivent la commune choisie. */
export async function renameProject(id: string, input: ProjectDetails): Promise<ActionResult> {
  await requireSession();
  const parsed = projectDetailsSchema.safeParse(input);
  if (!parsed.success) return { error: "Certaines informations sont à corriger.", fieldErrors: briefErrors(parsed.error) };
  const { communeCode } = parsed.data;
  try {
    if (communeCode && !(await loadCommunes()).has(communeCode)) return { fieldErrors: { city: "Choisissez la commune dans la liste." } };
    if (!(await (await projectRepository()).setDetails(String(id), parsed.data))) return { error: "Ce projet n'existe plus ou vous n'avez pas le droit de le modifier." };
  } catch (error) {
    return failure("changement de nom impossible", error);
  }
  revalidatePath("/", "layout");
  return {};
}

/** Recrée un projet à partir d'une sauvegarde. Rien de ce qui existe n'est modifié ni remplacé. */
export async function restoreProject(input: BackupProject): Promise<ActionResult & { id?: string; name?: string }> {
  await requireSession();
  const parsed = backupProjectSchema.safeParse(input);
  if (!parsed.success) return { error: "Ce projet est abîmé dans la sauvegarde : il n'a pas été restauré." };
  const { city, brief, scenarios } = parsed.data;
  let id: string | null = null;
  try {
    const repository = await projectRepository();
    const communeCode = parsed.data.communeCode && (await loadCommunes()).has(parsed.data.communeCode) ? parsed.data.communeCode : null;
    const name = restoredName(parsed.data.name, (await repository.list()).map((p) => p.name));
    id = await repository.create({ name, city, communeCode, brief, program: scenarios[0].program });
    const result = await scenarioService(repository, id).restore(scenarios);
    if (result.status === "error") throw new Error(result.message);
    revalidatePath("/", "layout");
    return { id, name };
  } catch (error) {
    // Un projet restauré à moitié tromperait : mieux vaut qu'il n'existe pas.
    if (id) await removeProject(id).catch((e) => console.error("[projets] restauration partielle non effacée :", e));
    return failure("restauration impossible", error);
  }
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
      revalidatePath("/projets");
      return { error: "Une démonstration neuve est créée, mais une ancienne n'a pas pu être supprimée. Seul un propriétaire de l'organisation peut le faire." };
    }
  } catch (error) {
    return failure("remise à zéro de la démonstration impossible", error);
  }
  revalidatePath("/projets");
  redirect(`/projets/${id}`);
}
