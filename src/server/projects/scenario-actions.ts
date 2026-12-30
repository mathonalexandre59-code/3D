"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  failure,
  scenarioService,
  type CommitInput,
  type CreateScenariosInput,
  type Failure,
  type ScenarioService,
} from "@/domain/projects";
import { requireSession } from "../auth/session";
import { ReadOnlyStorageError, projectRepository } from "./index";

/*
 * Les opérations sur les scénarios, appelées par le navigateur. Elles vérifient la connexion
 * et les identifiants, puis confient le travail à `scenarioService` (domaine).
 */
const uuids = (...ids: string[]) => ids.every((id) => z.uuid().safeParse(id).success);

async function run<T>(projectId: string, operation: (service: ScenarioService) => Promise<T>): Promise<T | Failure> {
  await requireSession();
  if (!uuids(projectId)) return failure("Cette demande n'est pas valide.");
  try {
    return await operation(scenarioService(await projectRepository(), projectId));
  } catch (cause) {
    if (cause instanceof ReadOnlyStorageError) return failure(cause.message);
    console.error("[scénarios] opération impossible :", cause);
    return failure("L'enregistrement a échoué. Rien n'a été modifié : réessayez.");
  }
}

/** Rafraîchit la liste des projets, et cette page si l'on y revient par « Précédent ». */
async function runAndRefresh<T>(projectId: string, operation: (service: ScenarioService) => Promise<T>) {
  const result = await run(projectId, operation);
  revalidatePath("/", "layout");
  return result;
}

export async function openScenario(projectId: string, scenarioId: string) {
  if (!uuids(scenarioId)) return failure("Ce scénario est introuvable.");
  return run(projectId, (service) => service.open(scenarioId));
}

export async function loadRevision(projectId: string, scenarioId: string, revisionId: string) {
  if (!uuids(scenarioId, revisionId)) return null;
  const result = await run(projectId, (service) => service.loadRevision(scenarioId, revisionId));
  return result && "status" in result ? null : result;
}

export async function commitAction(projectId: string, input: CommitInput) {
  return runAndRefresh(projectId, (service) => service.commit(input));
}

export async function createScenarios(projectId: string, input: CreateScenariosInput) {
  return runAndRefresh(projectId, (service) => service.create(input));
}

export async function renameScenario(projectId: string, scenarioId: string, name: string) {
  if (!uuids(scenarioId)) return failure("Ce scénario est introuvable.");
  return runAndRefresh(projectId, (service) => service.rename(scenarioId, name));
}

export async function deleteScenario(projectId: string, scenarioId: string) {
  if (!uuids(scenarioId)) return failure("Ce scénario est introuvable.");
  return runAndRefresh(projectId, (service) => service.remove(scenarioId));
}

export async function setMainScenario(projectId: string, scenarioId: string) {
  if (!uuids(scenarioId)) return failure("Ce scénario est introuvable.");
  return runAndRefresh(projectId, (service) => service.setMain(scenarioId));
}
