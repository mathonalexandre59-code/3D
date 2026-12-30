import { useCallback } from "react";
import type { ProjectDocument } from "@/domain/documents";
import type { LoadPlan } from "./plan-viewer";
import type { Documents } from "./use-documents";

/** De quoi charger un plan du projet. Stable tant que le fichier est le même : renommer un plan ne le recharge pas. */
export function usePlanLoader({ id, format, size, createdAt }: ProjectDocument, { load }: Pick<Documents, "load">): LoadPlan {
  return useCallback<LoadPlan>(
    (signal, onProgress) => load({ id, name: "", format, size, createdAt }, signal, onProgress),
    [load, id, format, size, createdAt],
  );
}
