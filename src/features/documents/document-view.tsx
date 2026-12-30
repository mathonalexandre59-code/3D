import { Download, Layers, X } from "lucide-react";
import { useState } from "react";
import type { ProjectDocument } from "@/domain/documents";
import { PlanViewer, type SheetChoice } from "./plan-viewer";
import type { Documents } from "./use-documents";
import { usePlanLoader } from "./use-plan-loader";

/** Un plan du projet, à la place de la maquette. */
export function DocumentView({
  document,
  documents,
  resumes,
  onTrace,
  onClose,
}: {
  document: ProjectDocument;
  documents: Documents;
  /** Vrai si un relevé est déjà commencé sur ce plan. */
  resumes: boolean;
  /** Redessine un logement par-dessus ce plan, dans la page et le sens affichés. */
  onTrace: (sheet: SheetChoice) => void;
  onClose: () => void;
}) {
  const { name, format } = document;
  const load = usePlanLoader(document, documents);
  const [sheet, setSheet] = useState<SheetChoice>({ page: 1, rotation: 0 });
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
          onClick={() => onTrace(sheet)}
          className="flex h-8 items-center gap-1.5 rounded-lg bg-navy px-2.5 text-sm font-semibold whitespace-nowrap text-white transition-colors hover:bg-navy-deep"
        >
          <Layers className="size-4" aria-hidden />
          {resumes ? "Reprendre le relevé" : "Redessiner un logement"}
        </button>
        <button
          type="button"
          onClick={() => void documents.download(document)}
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
          <span className="max-sm:sr-only">Voir la maquette</span>
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <PlanViewer name={name} format={format} load={load} sheet={sheet} onSheet={setSheet} />
      </div>
    </section>
  );
}
