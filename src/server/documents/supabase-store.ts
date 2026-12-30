import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  DOCUMENT_FORMATS,
  HEAD_SIZE,
  documentFormatSchema,
  downloadName,
  type DocumentFormat,
  type NewDocument,
  type ProjectDocument,
} from "@/domain/documents";
import { STALE_AFTER_MS, type DocumentStore } from "./store";

const BUCKET = "documents";
/** Durée de validité d'une adresse de consultation, en secondes. */
const ADDRESS_LIFETIME = 60 * 60;

const rowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  format: documentFormatSchema,
  size_bytes: z.number(),
  created_at: z.string(),
});
const COLUMNS = "id, name, format, size_bytes, created_at";
const toDocument = (row: z.infer<typeof rowSchema>): ProjectDocument => ({
  id: row.id,
  name: row.name,
  format: row.format,
  size: row.size_bytes,
  createdAt: row.created_at,
});

/** L'emplacement d'un fichier. Les règles d'accès de la base s'appuient sur cette forme. */
const pathOf = (projectId: string, id: string) => `${projectId}/${id}`;

/**
 * Documents enregistrés dans Supabase : la fiche dans la table `documents`, le fichier dans un
 * espace de stockage privé. Comme pour les projets, tout se fait au nom de l'utilisateur
 * connecté : c'est la base qui décide de ce qu'il peut lire, envoyer ou supprimer.
 */
export class SupabaseDocumentStore implements DocumentStore {
  constructor(private readonly client: SupabaseClient) {}

  private get files() {
    return this.client.storage.from(BUCKET);
  }

  async list(projectId: string) {
    const { data, error } = await this.client
      .from("documents")
      .select(COLUMNS)
      .eq("project_id", projectId)
      .eq("is_ready", true)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return z.array(rowSchema).parse(data).map(toDocument);
  }

  private async find(projectId: string, id: string) {
    const { data, error } = await this.client
      .from("documents")
      .select(COLUMNS)
      .eq("project_id", projectId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    return data ? toDocument(rowSchema.parse(data)) : null;
  }

  async reserve(projectId: string, { id, name, format, size }: NewDocument, now = new Date()) {
    await this.removeStale(projectId, new Date(now.getTime() - STALE_AFTER_MS));
    const { error } = await this.client
      .from("documents")
      .insert({ id, project_id: projectId, name, format, size_bytes: size });
    if (!error) return "saved";
    if (error.code === "42501") return "forbidden";
    if (error.code === "PT422") return "limit";
    // Demande déjà reçue : la place est réservée.
    if (error.code === "23505") return (await this.find(projectId, id)) ? "saved" : "forbidden";
    throw error;
  }

  private async removeStale(projectId: string, before: Date) {
    const { data, error } = await this.client
      .from("documents")
      .select("id")
      .eq("project_id", projectId)
      .eq("is_ready", false)
      .lt("created_at", before.toISOString());
    if (error) throw error;
    for (const { id } of data) await this.remove(projectId, id);
  }

  async uploadTarget(projectId: string, id: string, format: DocumentFormat) {
    const { data, error } = await this.files.createSignedUploadUrl(pathOf(projectId, id));
    if (error) throw error;
    return { url: data.signedUrl, contentType: DOCUMENT_FORMATS[format].mimeType };
  }

  async received(projectId: string, id: string) {
    const document = await this.find(projectId, id);
    if (!document) return null;
    const { data } = await this.files.createSignedUrl(pathOf(projectId, id), 60);
    if (!data) return null; // Aucun fichier à cet emplacement.
    // Seul le début est téléchargé ; la taille totale est dans l'en-tête « bytes 0-1023/54321 ».
    const response = await fetch(data.signedUrl, { headers: { Range: `bytes=0-${HEAD_SIZE - 1}` }, cache: "no-store" });
    if (!response.ok) throw new Error(`Lecture du fichier reçu impossible (${response.status}).`);
    const head = new Uint8Array(await response.arrayBuffer());
    const total = Number(response.headers.get("content-range")?.split("/")[1] ?? head.length);
    return { head: head.subarray(0, HEAD_SIZE), size: total, format: document.format };
  }

  private async change(projectId: string, id: string, values: Record<string, unknown>) {
    const { data, error } = await this.client
      .from("documents")
      .update(values)
      .eq("project_id", projectId)
      .eq("id", id)
      .select("id");
    if (error) throw error;
    return data.length === 1;
  }
  confirm(projectId: string, id: string, size: number) {
    return this.change(projectId, id, { is_ready: true, size_bytes: size });
  }
  rename(projectId: string, id: string, name: string) {
    return this.change(projectId, id, { name });
  }

  async remove(projectId: string, id: string) {
    // Le fichier d'abord : sans sa fiche, plus personne n'aurait le droit de l'effacer.
    const { error: fileError } = await this.files.remove([pathOf(projectId, id)]);
    if (fileError) throw fileError;
    const { data, error } = await this.client
      .from("documents")
      .delete()
      .eq("project_id", projectId)
      .eq("id", id)
      .select("id");
    if (error) throw error;
    return data.length === 1;
  }

  async address(projectId: string, id: string, { download }: { download: boolean }) {
    const document = await this.find(projectId, id);
    if (!document) return null;
    const { data, error } = await this.files.createSignedUrl(pathOf(projectId, id), ADDRESS_LIFETIME);
    if (error) throw error;
    const url = new URL(data.signedUrl);
    if (download) url.searchParams.set("download", downloadName(document));
    return url.href;
  }

  async clearProject(projectId: string) {
    if (!z.uuid().safeParse(projectId).success) return false;
    const { data: allowed, error } = await this.client.rpc("can_delete_project", { p_project_id: projectId });
    if (error) throw error;
    if (allowed !== true) return false;
    const { data, error: listError } = await this.client.from("documents").select("id").eq("project_id", projectId);
    if (listError) throw listError;
    if (data.length > 0) {
      const { error: removeError } = await this.files.remove(data.map(({ id }) => pathOf(projectId, id)));
      if (removeError) throw removeError;
    }
    return true;
  }
}
