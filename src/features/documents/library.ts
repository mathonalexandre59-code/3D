import {
  HEAD_SIZE,
  checkFile,
  documentNameFrom,
  downloadName,
  type NewDocument,
  type ProjectDocument,
} from "@/domain/documents";
import {
  completeDocument,
  deleteDocument,
  documentAddress,
  prepareDocument,
  renameDocument,
} from "@/server/documents/actions";
import type { DocumentsResult } from "@/server/documents/service";

export interface SendOptions {
  /** De 0 à 1. */
  onProgress: (progress: number) => void;
  signal: AbortSignal;
}

/** Les documents d'un projet, vus du navigateur. */
export interface DocumentLibrary {
  add: (document: NewDocument, file: File, options: SendOptions) => Promise<DocumentsResult>;
  rename: (id: string, name: string) => Promise<DocumentsResult>;
  remove: (id: string) => Promise<DocumentsResult>;
  /** Adresse temporaire du fichier, ou `null` s'il est introuvable. */
  address: (id: string, download: boolean) => Promise<string | null>;
}

/** Lit le début d'un fichier choisi par l'utilisateur, et dit s'il peut être importé. */
export async function readPlan(
  file: File,
): Promise<{ ok: true; document: NewDocument } | { ok: false; message: string }> {
  const head = new Uint8Array(await file.slice(0, HEAD_SIZE).arrayBuffer());
  const check = checkFile({ name: file.name, size: file.size, head });
  if (!check.ok) return check;
  const { format } = check;
  return { ok: true, document: { id: crypto.randomUUID(), name: documentNameFrom(file.name), format, size: file.size } };
}

/** `fetch` ne donne pas la progression d'un envoi ; cette requête, si. */
function send(target: { url: string; contentType: string }, file: File, { onProgress, signal }: SendOptions) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const request = new XMLHttpRequest();
    request.open("PUT", target.url);
    request.setRequestHeader("Content-Type", target.contentType);
    request.upload.onprogress = ({ loaded, total }) => onProgress(loaded / total);
    request.onload = () =>
      request.status < 300 ? resolve() : reject(new Error(`Envoi refusé (${request.status}).`));
    request.onerror = () => reject(new Error("Envoi interrompu."));
    request.onabort = () => reject(new Error("Envoi annulé."));
    signal.addEventListener("abort", () => request.abort());
    request.send(file);
  });
}

/** Documents enregistrés. Le fichier va directement à l'espace de stockage. */
export const remoteLibrary = (projectId: string): DocumentLibrary => ({
  async add(document, file, options) {
    const prepared = await prepareDocument(projectId, document);
    if (prepared.status !== "ready") return prepared;
    try {
      await send(prepared.upload, file, options);
    } catch (cause) {
      // Libère la place réservée, sans attendre : elle le serait de toute façon après un jour.
      void deleteDocument(projectId, document.id).catch(() => {});
      throw cause;
    }
    return completeDocument(projectId, document.id);
  },
  rename: (id, name) => renameDocument(projectId, id, name),
  remove: (id) => deleteDocument(projectId, id),
  address: (id, download) => documentAddress(projectId, id, download),
});

/** Mode démonstration : les documents restent dans la mémoire du navigateur. */
export function screenLibrary(): DocumentLibrary {
  let documents: ProjectDocument[] = [];
  const addresses = new Map<string, string>();
  const saved = (): DocumentsResult => ({ status: "saved", documents });
  return {
    async add(document, file) {
      documents = [{ ...document, createdAt: new Date().toISOString() }, ...documents];
      addresses.set(document.id, URL.createObjectURL(file));
      return saved();
    },
    async rename(id, name) {
      documents = documents.map((d) => (d.id === id ? { ...d, name: name.trim() || d.name } : d));
      return saved();
    },
    async remove(id) {
      documents = documents.filter((d) => d.id !== id);
      URL.revokeObjectURL(addresses.get(id) ?? "");
      addresses.delete(id);
      return saved();
    },
    address: async (id) => addresses.get(id) ?? null,
  };
}

/** Enregistre un fichier sur l'ordinateur de l'utilisateur. */
export function saveToDisk(address: string, document: ProjectDocument) {
  const link = window.document.createElement("a");
  link.href = address;
  link.download = downloadName(document);
  link.click();
}
