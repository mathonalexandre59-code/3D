import { clsx } from "clsx";
import { Check, ChevronDown, Columns3, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { describeMix } from "@/domain/assistant";
import { MAX_SCENARIOS, type Scenario } from "@/domain/projects";

const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-canvas disabled:opacity-50";

/** Dans l'en-tête : le scénario affiché, et la liste pour en changer. */
export function ScenarioMenu({
  scenarios,
  active,
  busy,
  onOpen,
  onCreate,
  onCompare,
}: {
  scenarios: readonly Scenario[];
  active: Scenario;
  busy: boolean;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onCompare: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const isFull = scenarios.length >= MAX_SCENARIOS;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeWithKeyboard = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeWithKeyboard);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeWithKeyboard);
    };
  }, [open]);

  const choose = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="scenario-menu"
        title="Changer de scénario"
        onClick={() => setOpen((v) => !v)}
        className="flex max-w-36 items-center gap-1.5 rounded-lg px-2.5 py-1 text-left transition-colors hover:bg-canvas sm:max-w-64"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm leading-tight font-semibold">{active.name}</span>
          <span className="block truncate text-xs text-ink-muted">
            Version {active.revision.number}
            {active.isMain && scenarios.length > 1 && <span className="hidden sm:inline"> · Principal</span>}
          </span>
        </span>
        <ChevronDown className={clsx("size-4 shrink-0 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>

      {open && (
        <div
          id="scenario-menu"
          role="group"
          aria-label="Scénarios du projet"
          className="fixed top-14 right-2 z-40 w-[min(20rem,calc(100vw-1rem))] rounded-xl border border-line bg-surface p-1.5 shadow-float sm:absolute sm:top-full sm:right-0 sm:mt-1.5"
        >
          <ul className="max-h-[60vh] overflow-y-auto">
            {scenarios.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={s.id === active.id}
                  disabled={busy}
                  onClick={choose(() => s.id !== active.id && onOpen(s.id))}
                  className={item}
                >
                  <Check className={clsx("size-4 shrink-0 text-navy", s.id !== active.id && "invisible")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate font-semibold">{s.name}</span>
                      {s.isMain && <span className="shrink-0 text-xs font-medium text-good">Principal</span>}
                    </span>
                    <span className="block truncate text-xs text-ink-muted">{describeMix(s.revision.program)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1.5 border-t border-line pt-1.5">
            {scenarios.length > 1 && (
              <button type="button" onClick={choose(onCompare)} className={item}>
                <Columns3 className="size-4 shrink-0 text-navy" aria-hidden />
                Comparer les scénarios
              </button>
            )}
            <button type="button" disabled={busy || isFull} onClick={choose(onCreate)} className={item}>
              <Plus className="size-4 shrink-0 text-navy" aria-hidden />
              <span>
                Dupliquer ce scénario
                <span className="block text-xs text-ink-muted">
                  {isFull ? `Maximum de ${MAX_SCENARIOS} scénarios atteint` : "Pour essayer une autre idée sans rien perdre"}
                </span>
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
