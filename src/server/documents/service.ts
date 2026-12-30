import "server-only";
import { z } from "zod";
import {
  MAX_DOCUMENTS,
  MAX_DOCUMENT_SIZE,
  detectFormat,
  documentNameSchema,
  formatFileSize,
  newDocumentSchema,
  type NewDocument,
  type ProjectDocument,
} from "@/domain/documents";
import { failure, type Failure } from "@/domain/projects";
import type { DocumentStore, UploadTarget } from "./store";

export type PrepareResult = { status: "ready"; upload: UploadTarget } | Failure;
/** La liste complète des documents, à jour. */
export type DocumentsResult = { status: "saved"; documents: ProjectDocument[] } | Failure;

const INVALID = failure("Cette demande n'est pas valide.");
const NOT_ALLOWED = failure("Ce projet n'existe plus, ou votre accès ne permet pas de le modifier.");
const GONE = failure("Ce document n'existe plus : il a peut-être été supprimé par un collègue.");

/** Tout ce que l'on peut faire avec les documents d'un projet, vérifications comprises. */
export function documentService(store: DocumentStore, projectId: string) {
  const refreshed = async (): Promise<DocumentsResult> => ({ status: "saved", documents: await store.list(projectId) });
  const isId = (id: unknown) => z.uuid().safeParse(id).success;

  return {
    /** Première étape d'un import : réserve une place et dit où envoyer le fichier. */
    async prepare(input: NewDocument): Promise<PrepareResult> {
      const parsed = newDocumentSchema.safeParse(input);
      if (!parsed.success) return INVALID;
      const { id, format, size } = parsed.data;
      if (size > MAX_DOCUMENT_SIZE) return failure(`La limite est de ${formatFileSize(MAX_DOCUMENT_SIZE)} par fichier.`);
      const status = await store.reserve(projectId, parsed.data);
      if (status === "forbidden") return NOT_ALLOWED;
      if (status === "limit") return failure(`Un projet est limité à ${MAX_DOCUMENTS} documents. Supprimez-en un d'abord.`);
      return { status: "ready", upload: await store.uploadTarget(projectId, id, format) };
    },

    /** Seconde étape : le navigateur dit avoir envoyé le fichier. On vérifie ce qui est arrivé. */
    async complete(id: string): Promise<DocumentsResult> {
      if (!isId(id)) return INVALID;
      const file = await store.received(projectId, id);
      if (!file) return failure("Le fichier n'est pas arrivé jusqu'au serveur. Vérifiez votre connexion, puis réessayez.");
      if (detectFormat(file.head) !== file.format || file.size > MAX_DOCUMENT_SIZE) {
        await store.remove(projectId, id);
        return failure("Le fichier reçu n'est pas un PDF ou une image valide. Il n'a pas été conservé.");
      }
      return (await store.confirm(projectId, id, file.size)) ? refreshed() : GONE;
    },

    async rename(id: string, name: string): Promise<DocumentsResult> {
      if (!isId(id)) return INVALID;
      const parsed = documentNameSchema.safeParse(name);
      if (!parsed.success) return failure(parsed.error.issues[0].message);
      return (await store.rename(projectId, id, parsed.data)) ? refreshed() : GONE;
    },

    async remove(id: string): Promise<DocumentsResult> {
      if (!isId(id)) return INVALID;
      // Déjà supprimé : le résultat voulu est atteint. Refusé : la liste à jour le montre.
      const removed = await store.remove(projectId, id);
      const documents = await store.list(projectId);
      return !removed && documents.some((d) => d.id === id) ? NOT_ALLOWED : { status: "saved", documents };
    },

    async address(id: string, options: { download: boolean }): Promise<string | null> {
      return isId(id) ? store.address(projectId, id, options) : null;
    },
  };
}
export type DocumentService = ReturnType<typeof documentService>;
