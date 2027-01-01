import { useCallback, useRef, useState } from "react";
import type { ProjectDocument } from "@/domain/documents";
import type { DocumentsResult } from "@/server/documents/service";
import { downloadFile } from "./plan-file";
import { readPlan, remoteLibrary, saveToDisk, screenLibrary } from "./library";

const OFFLINE = "La connexion a échoué. Vérifiez votre réseau, puis réessayez.";

export interface UploadStatus {
  name: string;
  /** De 0 à 1. */
  progress: number;
  /** « 2 sur 3 », quand plusieurs fichiers ont été choisis. */
  position: number;
  total: number;
}

/** Les plans du projet : importer, renommer, supprimer, télécharger et charger pour affichage. */
export function useDocuments({
  projectId,
  initialDocuments,
  canSave,
}: {
  projectId: string;
  initialDocuments: ProjectDocument[];
  /** Faux en mode démonstration : les plans restent à l'écran. */
  canSave: boolean;
}) {
  const [library] = useState(() => (canSave ? remoteLibrary(projectId) : screenLibrary()));
  const [documents, setDocuments] = useState(initialDocuments);
  const [upload, setUpload] = useState<UploadStatus | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController>(null);
  /** Le dernier plan chargé : on le redessine, puis on le retrouve sous le logement, sans le télécharger deux fois. */
  const latest = useRef<{ id: string; file: Blob } | null>(null);

  /** Exécute une opération et met la liste à jour. Renvoie vrai si elle a réussi. */
  const run = async (operation: () => Promise<DocumentsResult>) => {
    setBusy(true);
    setErrors([]);
    try {
      const result = await operation();
      if (result.status === "saved") setDocuments(result.documents);
      else setErrors([result.message]);
      return result.status === "saved";
    } catch {
      setErrors([OFFLINE]);
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Importe des fichiers, l'un après l'autre. Renvoie le premier plan enregistré. */
  const importFiles = async (files: File[]): Promise<string | null> => {
    if (controller.current || files.length === 0) return null;
    const { signal } = (controller.current = new AbortController());
    const failures: string[] = [];
    let first: string | null = null;
    setErrors([]);
    for (const [i, file] of files.entries()) {
      if (signal.aborted) break;
      const progress = (value: number) =>
        setUpload({ name: file.name, progress: value, position: i + 1, total: files.length });
      progress(0);
      try {
        const plan = await readPlan(file);
        const result = plan.ok
          ? await library.add(plan.document, file, { signal, onProgress: progress })
          : { status: "error" as const, message: plan.message };
        if (result.status === "saved") {
          setDocuments(result.documents);
          if (plan.ok) first ??= plan.document.id;
        } else {
          failures.push(`« ${file.name} » : ${result.message}`);
        }
      } catch {
        if (!signal.aborted) failures.push(`« ${file.name} » : ${OFFLINE}`);
      }
    }
    controller.current = null;
    setUpload(null);
    setErrors(failures);
    return first;
  };

  /** Charge le contenu d'un plan. Stable : la visionneuse s'en sert comme dépendance. */
  const load = useCallback(
    async (document: ProjectDocument, signal: AbortSignal, onProgress: (progress: number) => void) => {
      if (latest.current?.id === document.id) return latest.current.file;
      const address = await library.address(document.id, false);
      if (!address) throw new Error("Document introuvable.");
      const file = await downloadFile(address, document.size, signal, onProgress);
      latest.current = { id: document.id, file };
      return file;
    },
    [library],
  );

  return {
    documents,
    upload,
    errors,
    busy: busy || upload !== null,
    canSave,
    /** La liste telle qu'un collègue vient de la changer. */
    receive: setDocuments,
    importFiles,
    cancelUpload: () => controller.current?.abort(),
    rename: (id: string, name: string) => run(() => library.rename(id, name)),
    remove: (id: string) => run(() => library.remove(id)),
    download: async (document: ProjectDocument) => {
      const address = await library.address(document.id, true).catch(() => null);
      if (address) saveToDisk(address, document);
      else setErrors([`« ${document.name} » n'a pas pu être téléchargé. Réessayez dans un instant.`]);
    },
    load,
  };
}
export type Documents = ReturnType<typeof useDocuments>;
