import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { floating } from "@/components/ui/floating";
import { french } from "@/components/ui/french";
import type { OpenStudio } from "./use-studio";

const step = "grid size-9 shrink-0 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-tint hover:text-navy";

/** Au-dessus du plan : passer d'une variante à l'autre, sans quitter le plan des yeux. */
export function VariantBar({ studio }: { studio: OpenStudio }) {
  const { options, shownVariantId } = studio;
  const index = options?.variants.findIndex((v) => v.id === shownVariantId) ?? -1;
  if (!options || index < 0) return null;
  const { variants } = options;
  const { title, summary } = variants[index];
  const several = variants.length > 1;
  const go = (by: 1 | -1) => studio.tryVariant(variants[(index + by + variants.length) % variants.length]);
  return (
    <section
      aria-label="Variantes"
      className={clsx(floating, "absolute top-16 left-1/2 z-10 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-1 p-1")}
    >
      {several && (
        <button type="button" aria-label="Variante précédente" title="Variante précédente" onClick={() => go(-1)} className={step}>
          <ChevronLeft className="size-[18px]" aria-hidden />
        </button>
      )}
      <div className={clsx("min-w-0 text-sm", several ? "px-1" : "pr-1 pl-3")} aria-live="polite">
        <p className="font-semibold">
          {several && (
            <span className="mr-1.5 font-medium text-ink-muted tabular-nums">
              {index + 1} sur {variants.length}
            </span>
          )}
          {title}
        </p>
        <p className="line-clamp-2 max-w-sm text-xs text-ink-soft">{french(summary)}</p>
      </div>
      {several && (
        <button type="button" aria-label="Variante suivante" title="Variante suivante" onClick={() => go(1)} className={step}>
          <ChevronRight className="size-[18px]" aria-hidden />
        </button>
      )}
      {!studio.showsPanel && (
        <button type="button" onClick={() => studio.setTab("variants")} className="h-9 rounded-lg px-2.5 text-sm font-semibold text-navy transition-colors hover:bg-tint max-lg:hidden">
          Comparer
        </button>
      )}
      <button
        type="button"
        aria-label="Revenir au plan d'avant"
        title="Revenir au plan d'avant"
        onClick={() => {
          studio.tryVariant(null);
          studio.closeOptions();
        }}
        className={step}
      >
        <X className="size-4" aria-hidden />
      </button>
    </section>
  );
}
