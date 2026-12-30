"use client";

import { clsx } from "clsx";
import { ArrowLeft, Box, Check, ChevronLeft, ChevronRight, DoorOpen, Footprints, Layers, MousePointer2, PenLine, Redo2, Square, SquareX, Undo2, type LucideIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Swatch } from "@/components/charts/swatch";
import { Button } from "@/components/ui/button";
import { turnItem } from "@/domain/interior";
import { floorLabel, formatArea, plural } from "@/domain/program";
import type { Documents } from "../documents/use-documents";
import { PlanPicture } from "./plan-drawing";
import { PlanEditor } from "./plan-editor";
import { useUnderlay } from "./use-underlay";
import { beforeStudio, type OpenStudio, type StudioMode, type Tool } from "./use-studio";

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
  { id: "column", label: "Indiquer un poteau", icon: Square, hint: "Cliquez à l'endroit où se trouve le poteau du bâtiment." },
  { id: "shaft", label: "Indiquer une gaine technique", icon: SquareX, hint: "Cliquez à l'endroit où se trouve la gaine du bâtiment." },
];
const floating = "rounded-xl border border-line bg-surface/95 shadow-float";

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Pendant un relevé, on suit les murs du plan importé. */
const TRACING_HINTS: Partial<Record<Tool, string>> = {
  select: "Cliquez sur une pièce, puis indiquez son usage.",
  wall: "Cliquez aux deux bouts. La molette zoome.",
};

export interface StudioProps {
  studio: OpenStudio;
  documents: Documents;
  /** Autres logements du même modèle, à qui le plan peut aussi convenir. */
  similarCount: number;
  busy: boolean;
  /** `null` si tout va bien. */
  error: string | null;
  webgl: boolean;
  onSave: (toSimilar: boolean) => void;
  /** Enregistre un relevé, terminé. */
  onFinish: (toSimilar: boolean) => void;
  onClose: () => void;
  onStep: (direction: 1 | -1) => void;
}

/** L'intérieur d'un logement : le plan que l'on modifie, sa maquette et sa visite. */
export function StudioPanel({ studio, documents, similarCount, busy, error, webgl, onSave, onFinish, onClose, onStep }: StudioProps) {
  const { shell, mode, tool, selection, settled, dirty, saved, blocking, showsBefore, tracing, comparable } = studio;
  const [toSimilar, setToSimilar] = useState(false);
  const underlay = useUnderlay(settled, documents);
  /** `null` : le plan importé se voit pendant le relevé, puis disparaît. */
  const [underlayChoice, setUnderlayChoice] = useState<boolean | null>(null);
  const [opacity, setOpacity] = useState(0.8);
  const showsUnderlay = underlayChoice ?? tracing;
  const unnamed = tracing ? studio.rooms.filter((r) => r.labels.length === 0).length : 0;
  const shown = useMemo(() => (showsBefore ? beforeStudio(studio) : studio), [showsBefore, studio]);
  const converted = saved.shell.typology !== shell.typology;
  const toolHint = (tracing && TRACING_HINTS[tool]) || TOOLS.find((t) => t.id === tool)!.hint;
  const hint = mode !== "plan" ? "" : showsBefore ? "Plan enregistré, avant vos modifications." : toolHint;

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
              {converted && `${saved.shell.typology} → `}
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
          showsBefore ? (
            <PlanPicture framed shell={shown.shell} plan={shown.plan} rooms={shown.rooms} label={`Plan enregistré du logement ${shell.label}`} className="h-full w-full" />
          ) : (
            // Pendant un relevé, tout le plan reste visible entre les outils et la barre d'enregistrement.
            <div className={clsx("h-full", tracing && "pt-24 pb-(--save-bar)")}>
              <PlanEditor key={shell.unitId} studio={studio} underlay={showsUnderlay && underlay?.image ? { image: underlay.image, opacity } : null} />
            </div>
          )
        ) : webgl ? (
          <InteriorView key={shell.unitId} studio={shown} mode={mode} />
        ) : (
          <p className="grid h-full place-items-center p-8 text-center text-sm text-ink-soft">
            La 3D n&apos;est pas disponible dans ce navigateur. Le plan reste entièrement modifiable.
          </p>
        )}

        {mode === "plan" && !showsBefore && (
          <div role="group" aria-label="Outils du plan" className={clsx(floating, "absolute top-3 left-3 z-10 flex p-1")}>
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
        {mode === "plan" && !showsBefore && underlay && (
          <div className={clsx(floating, "absolute z-10 top-3 flex items-center gap-2 p-1", comparable ? "right-44 max-sm:hidden" : "right-3")}>
            <button
              type="button"
              aria-pressed={showsUnderlay}
              disabled={underlay.status !== "ready"}
              onClick={() => setUnderlayChoice(!showsUnderlay)}
              className={clsx(
                "inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold transition-colors",
                showsUnderlay && underlay.status === "ready" ? "bg-navy text-white" : "text-ink-soft enabled:hover:bg-tint",
              )}
            >
              <Layers className="size-4" aria-hidden />
              {{ ready: "Plan importé", loading: "Chargement…", missing: "Plan supprimé", failed: "Plan indisponible" }[underlay.status]}
            </button>
            {showsUnderlay && underlay.status === "ready" && (
              <input type="range" min={0.2} max={1} step={0.05} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} aria-label="Netteté du plan importé" title="Netteté du plan importé" className="mr-2 w-20 accent-navy max-sm:hidden" />
            )}
          </div>
        )}
        {comparable && (
          // En visite, le haut de l'écran sert déjà à choisir la pièce.
          <div role="group" aria-label="Avant ou après" className={clsx(floating, "absolute right-3 z-20 flex p-1", mode === "walk" ? "top-16" : "top-3")}>
            {([["Avant", true], ["Après", false]] as const).map(([label, before]) => (
              <button
                key={label}
                type="button"
                aria-pressed={showsBefore === before}
                onClick={() => studio.setShowsBefore(before)}
                className={clsx("rounded-lg px-3 py-1.5 text-sm font-semibold", showsBefore === before ? "bg-navy text-white" : "text-ink-soft hover:bg-tint")}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {hint && (
          <Floating>
            <p role="status">{hint}</p>
          </Floating>
        )}

        {(dirty || error || tracing) && (
          <div ref={reserveSpace} role="region" aria-label="Enregistrement" className={clsx(floating, "absolute inset-x-3 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5")}>
            <p className={clsx("max-w-md text-sm font-medium", error || blocking.length > 0 ? "text-danger" : "text-ink-soft")} role={error ? "alert" : undefined}>
              {error ??
                (blocking.length > 0
                  ? `Enregistrement impossible. ${blocking[0].message}`
                  : tracing
                    ? `Relevé en cours${dirty ? ", non enregistré" : ""}. ${unnamed > 0 ? `${plural(unnamed, "pièce")} à nommer.` : ""}`.trim()
                    : converted
                      ? `${saved.shell.typology} → ${shell.typology}, non enregistré`
                      : "Aménagement non enregistré")}
            </p>
            {similarCount > 0 && dirty && (
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                <input type="checkbox" checked={toSimilar} onChange={(e) => setToSimilar(e.target.checked)} className="size-4 accent-navy" />
                {similarCount === 1 ? `Aussi pour l'autre ${saved.shell.typology} identique` : `Aussi pour les ${similarCount} autres ${saved.shell.typology} identiques`}
              </label>
            )}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              {(dirty || error) && (
                <>
                  <Button variant="secondary" className="h-9 px-3" disabled={busy} onClick={studio.discard}>
                    Abandonner
                  </Button>
                  <Button variant={tracing ? "secondary" : "primary"} className="h-9 px-3" disabled={busy || !dirty || blocking.length > 0} onClick={() => onSave(toSimilar && similarCount > 0)}>
                    {busy ? "Enregistrement…" : "Enregistrer"}
                  </Button>
                </>
              )}
              {tracing && (
                <Button className="h-9 px-3" disabled={busy} onClick={() => onFinish(toSimilar && similarCount > 0)}>
                  <Check className="size-4" aria-hidden />
                  Terminer le relevé
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Donne la hauteur de la barre d'enregistrement à la vue, qui remonte ses commandes d'autant. */
function reserveSpace(bar: HTMLElement | null) {
  const view = bar?.parentElement;
  if (!bar || !view) return;
  const observer = new ResizeObserver(() => view.style.setProperty("--save-bar", `${bar.offsetHeight + 8}px`));
  observer.observe(bar);
  return () => {
    observer.disconnect();
    view.style.removeProperty("--save-bar");
  };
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

/** L'aide d'un outil, sous la barre d'outils du plan. */
const Floating = ({ children }: { children: ReactNode }) => (
  <div className={clsx(floating, "pointer-events-none absolute top-16 left-1/2 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 px-4 py-2 text-center text-sm font-medium")}>
    {children}
  </div>
);
