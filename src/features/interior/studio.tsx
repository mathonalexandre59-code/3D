"use client";

import { clsx } from "clsx";
import { ArrowLeft, Box, ChevronLeft, ChevronRight, DoorOpen, Footprints, MousePointer2, PenLine, Redo2, Undo2, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";
import { Swatch } from "@/components/charts/swatch";
import { Button } from "@/components/ui/button";
import { turnItem } from "@/domain/interior";
import { floorLabel, formatArea } from "@/domain/program";
import { PlanEditor } from "./plan-editor";
import type { OpenStudio, StudioMode, Tool } from "./use-studio";

const Loading = () => <p className="grid h-full place-items-center text-sm text-ink-muted">Construction du logement…</p>;
const InteriorView = dynamic(() => import("./interior-view"), { ssr: false, loading: Loading });

const MODES: { id: StudioMode; label: string; icon: LucideIcon }[] = [
  { id: "plan", label: "Plan", icon: PenLine },
  { id: "model", label: "Maquette", icon: Box },
  { id: "walk", label: "Visite", icon: Footprints },
];
const TOOLS: { id: Tool; label: string; icon: LucideIcon; hint: string }[] = [
  { id: "select", label: "Sélectionner", icon: MousePointer2, hint: "" },
  { id: "wall", label: "Tracer une cloison", icon: PenLine, hint: "Appuyez sur le plan, puis tirez pour tracer la cloison. Elle s'aligne d'elle-même sur les murs." },
  { id: "door", label: "Ajouter une porte", icon: DoorOpen, hint: "Cliquez sur une cloison pour y placer une porte." },
];
const floating = "rounded-xl border border-line bg-surface/95 shadow-float";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

export interface StudioProps {
  studio: OpenStudio;
  /** Autres logements du même modèle, à qui le plan peut aussi convenir. */
  similarCount: number;
  busy: boolean;
  /** `null` si tout va bien. */
  error: string | null;
  webgl: boolean;
  onSave: (toSimilar: boolean) => void;
  onClose: () => void;
  onStep: (direction: 1 | -1) => void;
}

/** L'intérieur d'un logement : le plan que l'on modifie, sa maquette et sa visite. */
export function StudioPanel({ studio, similarCount, busy, error, webgl, onSave, onClose, onStep }: StudioProps) {
  const { shell, mode, tool, selection, settled, dirty } = studio;
  const [toSimilar, setToSimilar] = useState(false);
  const hint = mode === "plan" ? TOOLS.find((t) => t.id === tool)!.hint : "";

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target) || document.querySelector("dialog[open]")) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === "z") {
        event.preventDefault();
        return event.shiftKey ? studio.redo() : studio.undo();
      }
      if (command && key === "y") {
        event.preventDefault();
        return studio.redo();
      }
      if (command) return;
      if (key === "delete" || key === "backspace") {
        event.preventDefault();
        studio.removeSelected();
      } else if (key === "escape") {
        if (tool !== "select") studio.setTool("select");
        else studio.select(null);
      } else if (key === "r" && selection?.type === "item") {
        studio.edit(turnItem(settled, shell, selection.id));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [studio, tool, selection, settled, shell]);

  return (
    <section aria-label={`Intérieur du logement ${shell.label}`} className="flex h-full flex-col bg-canvas">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface px-3 py-2">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-ink-soft hover:bg-canvas"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Bâtiment
        </button>
        <div className="flex items-center gap-1">
          <StepButton label="Logement précédent" icon={ChevronLeft} onClick={() => onStep(-1)} />
          <h2 className="flex items-center gap-2 font-display font-semibold whitespace-nowrap">
            <Swatch typology={shell.typology} />
            {shell.label}
            <span className="hidden text-sm font-medium text-ink-muted sm:inline lg:hidden min-[1400px]:inline">
              {shell.typology} · {formatArea(shell.area)} · {floorLabel(shell.floor)}
            </span>
          </h2>
          <StepButton label="Logement suivant" icon={ChevronRight} onClick={() => onStep(1)} />
        </div>
        <div role="group" aria-label="Vue du logement" className="ml-auto flex rounded-lg border border-line bg-canvas p-0.5">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => studio.setMode(id)}
              className={clsx(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold transition-colors",
                mode === id ? "bg-navy text-white" : "text-ink-soft hover:text-navy",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <div className="flex">
          <StepButton label="Annuler le dernier geste (Ctrl+Z)" icon={Undo2} disabled={!studio.canUndo} onClick={studio.undo} />
          <StepButton label="Rétablir le geste (Ctrl+Y)" icon={Redo2} disabled={!studio.canRedo} onClick={studio.redo} />
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-linear-to-b from-[#e9eff6] to-[#f3f6fa]">
        {mode === "plan" ? (
          <PlanEditor key={shell.unitId} studio={studio} />
        ) : webgl ? (
          <InteriorView key={shell.unitId} studio={studio} mode={mode} />
        ) : (
          <p className="grid h-full place-items-center p-8 text-center text-sm text-ink-soft">
            La 3D n&apos;est pas disponible dans ce navigateur. Le plan reste entièrement modifiable.
          </p>
        )}

        {mode === "plan" && (
          <div role="group" aria-label="Outils du plan" className={clsx(floating, "absolute top-3 left-3 flex flex-col p-1")}>
            {TOOLS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={tool === id}
                onClick={() => studio.setTool(id)}
                className={clsx("grid size-9 place-items-center rounded-lg transition-colors", tool === id ? "bg-navy text-white" : "text-ink-soft hover:bg-tint hover:text-navy")}
              >
                <Icon className="size-[18px]" aria-hidden />
              </button>
            ))}
          </div>
        )}
        {hint && (
          <Floating>
            <p role="status">{hint}</p>
          </Floating>
        )}

        {(dirty || error) && (
          <div role="region" aria-label="Enregistrement" className={clsx(floating, "absolute inset-x-3 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5")}>
            <p className={clsx("text-sm font-medium", error ? "text-danger" : "text-ink-soft")} role={error ? "alert" : undefined}>
              {error ?? "Aménagement non enregistré"}
            </p>
            {similarCount > 0 && (
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input type="checkbox" checked={toSimilar} onChange={(e) => setToSimilar(e.target.checked)} className="size-4 accent-navy" />
                {similarCount === 1 ? `Aussi pour l'autre ${shell.typology} identique` : `Aussi pour les ${similarCount} autres ${shell.typology} identiques`}
              </label>
            )}
            <div className="ml-auto flex gap-2">
              <Button variant="secondary" className="h-9 px-3" disabled={busy} onClick={studio.discard}>
                Abandonner
              </Button>
              <Button className="h-9 px-3" disabled={busy || !dirty} onClick={() => onSave(toSimilar && similarCount > 0)}>
                {busy ? "Enregistrement…" : "Enregistrer"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function StepButton({ label, icon: Icon, onClick, disabled }: { label: string; icon: LucideIcon; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-tint hover:text-navy disabled:pointer-events-none disabled:opacity-35"
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}

const Floating = ({ children }: { children: ReactNode }) => (
  <div className={clsx(floating, "pointer-events-none absolute top-3 left-1/2 w-max max-w-[calc(100%-9rem)] -translate-x-1/2 px-4 py-2 text-center text-sm font-medium")}>
    {children}
  </div>
);
