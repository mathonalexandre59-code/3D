import "server-only";
import type { ProjectDocument } from "@/domain/documents";
import { localDataDirectory, storageMode } from "../config";
import { ReadOnlyStorageError } from "../projects/repository";
import { createSupabaseClient } from "../supabase";
import { LocalDocumentStore } from "./local-store";
import type { DocumentStore } from "./store";
import { SupabaseDocumentStore } from "./supabase-store";

/** `null` hors du mode local : les fichiers ne passent alors jamais par l'application. */
export const localDocumentStore = () => (storageMode() === "local" ? new LocalDocumentStore(localDataDirectory()) : null);

/** Les documents à afficher avec un projet. Le mode démonstration n'en enregistre pas. */
export async function projectDocuments(projectId: string): Promise<ProjectDocument[]> {
  return storageMode() === "demo" ? [] : (await documentStore()).list(projectId);
}

export async function documentStore(): Promise<DocumentStore> {
  switch (storageMode()) {
    case "supabase":
      return new SupabaseDocumentStore(await createSupabaseClient());
    case "local":
      return new LocalDocumentStore(localDataDirectory());
    case "demo":
      throw new ReadOnlyStorageError();
  }
}
