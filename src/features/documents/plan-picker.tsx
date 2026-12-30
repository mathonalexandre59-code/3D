import { clsx } from "clsx";
import { FileUp } from "lucide-react";
import { useId, useState, type DragEvent, type ReactNode } from "react";
import { DOCUMENT_FORMATS, MAX_DOCUMENT_SIZE, formatFileSize } from "@/domain/documents";

const ACCEPT = Object.values(DOCUMENT_FORMATS)
  .map((f) => f.mimeType)
  .join(",");
export const FORMATS_HINT = `PDF, PNG, JPG ou WebP, ${formatFileSize(MAX_DOCUMENT_SIZE)} au maximum.`;

/** Zone de dépôt de fichiers : on peut les y glisser, n'importe où. */
export function PlanDropZone({
  disabled = false,
  onFiles,
  className,
  children,
}: {
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  className?: string;
  children: ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  return (
    <div
      className={clsx("relative", className)}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        // Sans cela, le navigateur quitterait la page pour afficher le fichier.
        event.preventDefault();
        setHovered(!disabled);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHovered(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setHovered(false);
        if (!disabled) onFiles([...event.dataTransfer.files]);
      }}
    >
      {children}
      {hovered && (
        <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-navy bg-tint/95 text-sm font-semibold text-navy">
          Déposez le plan ici
        </div>
      )}
    </div>
  );
}

/** Bouton qui ouvre le choix d'un fichier. */
export function PlanPicker({
  label,
  hint = FORMATS_HINT,
  isPrimary = false,
  multiple = false,
  disabled = false,
  onFiles,
}: {
  label: string;
  /** `null` si les formats acceptés sont déjà donnés à côté. */
  hint?: string | null;
  /** L'action principale de l'écran. */
  isPrimary?: boolean;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const id = useId();
  return (
    <div className="relative">
      <input
        id={id}
        type="file"
        accept={ACCEPT}
        multiple={multiple}
        disabled={disabled}
        className="peer sr-only"
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Permet de choisir de nouveau le même fichier, après une erreur par exemple.
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
      <label
        htmlFor={id}
        className={clsx(
          "flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#1d5bbf] peer-disabled:cursor-default peer-disabled:opacity-50",
          isPrimary ? "bg-navy text-white hover:bg-navy-deep" : "border border-line-strong bg-surface hover:bg-canvas",
        )}
      >
        <FileUp className="size-4" aria-hidden />
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-2 text-xs text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Progression d'un envoi. */
export function UploadProgress({ label, progress, children }: { label: string; progress: number; children?: ReactNode }) {
  const percent = Math.round(progress * 100);
  return (
    <div className="text-sm">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="text-ink-muted tabular-nums">{percent}&nbsp;%</span>
        {children}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-navy transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
