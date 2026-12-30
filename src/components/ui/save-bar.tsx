import { clsx } from "clsx";
import { Undo2 } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Button } from "./button";
import { floating } from "./floating";

/**
 * Ce qui attend un enregistrement, toujours au même endroit : en bas de l'écran, au milieu.
 * Le même geste sert au terrain, aux consignes et à l'intérieur d'un logement.
 */
export function SaveBar({
  ref,
  message,
  isError = false,
  busy,
  canSave = true,
  canUndo,
  onUndo,
  onDiscard,
  onSave,
  children,
  extra,
}: {
  ref?: Ref<HTMLDivElement>;
  message: string;
  isError?: boolean;
  busy: boolean;
  canSave?: boolean;
  canUndo?: boolean;
  /** Absent si l'écran a déjà ses boutons « Annuler » et « Rétablir ». */
  onUndo?: () => void;
  /** Absents quand il n'y a rien à enregistrer. */
  onDiscard?: () => void;
  onSave?: () => void;
  /** Un choix à faire avant d'enregistrer. */
  children?: ReactNode;
  /** Une autre action, après « Enregistrer ». */
  extra?: ReactNode;
}) {
  return (
    <div ref={ref} role="region" aria-label="Enregistrement" className={clsx(floating, "absolute inset-x-3 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-4 gap-y-2 py-2 pr-2 pl-4")}>
      <p className={clsx("max-w-md text-sm font-medium", isError ? "text-danger" : "text-ink-soft")} role={isError ? "alert" : undefined}>
        {message}
      </p>
      {children}
      <div className="ml-auto flex flex-wrap justify-end gap-1.5">
        {onUndo && (
          <button
            type="button"
            aria-label="Annuler le dernier geste"
            title="Annuler le dernier geste"
            disabled={!canUndo}
            onClick={onUndo}
            className="grid size-9 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-tint hover:text-navy disabled:opacity-35"
          >
            <Undo2 className="size-4" aria-hidden />
          </button>
        )}
        {onDiscard && (
          <Button variant="quiet" className="h-9 px-3" disabled={busy} onClick={onDiscard}>
            Abandonner
          </Button>
        )}
        {onSave && (
          <Button variant={extra ? "secondary" : "primary"} className="h-9 px-3.5" disabled={busy || !canSave} onClick={onSave}>
            {busy ? "Enregistrement…" : "Enregistrer"}
          </Button>
        )}
        {extra}
      </div>
    </div>
  );
}
