import { Download, X } from "lucide-react";
import { useCallback } from "react";
import type { ProjectDocument } from "@/domain/documents";
import { PlanViewer, type LoadPlan } from "./plan-viewer";
import type { Documents } from "./use-documents";

/** Un plan du projet, à la place de la maquette. */
export function DocumentView({
  document,
  documents,
  onClose,
}: {
  document: ProjectDocument;
  documents: Documents;
  onClose: () => void;
}) {
  const { load: loadDocument, download } = documents;
  // La fiche change si on renomme le plan : inutile de le recharger pour autant.
  const { id, name, format, size, createdAt } = document;
  const load = useCallback<LoadPlan>(
    (signal, onProgress) => loadDocument({ id, name: "", format, size, createdAt }, signal, onProgress),
    [loadDocument, id, format, size, createdAt],
  );
  return (
    <section
      aria-label="Consultation d'un plan"
      className="flex h-full flex-col bg-surface"
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <div className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line py-1.5 pr-2 pl-5">
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-semibold" title={name}>
          {name}
        </h2>
        <button
          type="button"
          onClick={() => void download(document)}
          aria-label="Télécharger le plan"
          className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-navy transition-colors hover:bg-tint"
        >
          <Download className="size-4" aria-hidden />
          <span className="hidden sm:inline">Télécharger</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold whitespace-nowrap text-navy transition-colors hover:bg-tint"
        >
          <X className="size-4" aria-hidden />
          Voir la maquette
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <PlanViewer key={id} name={name} format={format} load={load} />
      </div>
    </section>
  );
}
