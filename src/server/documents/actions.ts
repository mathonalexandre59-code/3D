"use server";

import { z } from "zod";
import type { NewDocument } from "@/domain/documents";
import { failure, type Failure } from "@/domain/projects";
import { requireSession } from "../auth/session";
import { ReadOnlyStorageError } from "../projects/repository";
import { documentStore } from "./index";
import { documentService, type DocumentService } from "./service";

/*
 * Les opérations sur les documents, appelées par le navigateur. Elles vérifient la connexion
 * et l'identifiant du projet, puis confient le travail à `documentService`.
 */
async function run<T>(projectId: string, operation: (service: DocumentService) => Promise<T>): Promise<T | Failure> {
  await requireSession();
  if (!z.uuid().safeParse(projectId).success) return failure("Cette demande n'est pas valide.");
  try {
    return await operation(documentService(await documentStore(), projectId));
  } catch (cause) {
    if (cause instanceof ReadOnlyStorageError) return failure(cause.message);
    console.error("[documents] opération impossible :", cause);
    return failure("L'opération a échoué. Réessayez dans un instant.");
  }
}

export async function prepareDocument(projectId: string, input: NewDocument) {
  return run(projectId, (service) => service.prepare(input));
}

export async function completeDocument(projectId: string, id: string) {
  return run(projectId, (service) => service.complete(id));
}

export async function renameDocument(projectId: string, id: string, name: string) {
  return run(projectId, (service) => service.rename(id, name));
}

export async function deleteDocument(projectId: string, id: string) {
  return run(projectId, (service) => service.remove(id));
}

/** Adresse temporaire du fichier, ou `null` s'il est introuvable. */
export async function documentAddress(projectId: string, id: string, download: boolean) {
  const result = await run(projectId, (service) => service.address(id, { download: download === true }));
  return typeof result === "string" ? result : null;
}
