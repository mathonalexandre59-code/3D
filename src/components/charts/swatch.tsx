import type { Typology } from "@/domain/program";
import { TYPOLOGY_COLORS } from "../typology-colors";

export function Swatch({ typology }: { typology: Typology }) {
  return (
    <span
      className="inline-block size-2.5 shrink-0 rounded-[3px]"
      style={{ background: TYPOLOGY_COLORS[typology].fill }}
      aria-hidden
    />
  );
}

/** Bulle d'information affichée au survol d'un élément de graphique. */
export function ChartTooltip({ children }: { children: React.ReactNode }) {
  return (
    <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 hidden -translate-x-1/2 rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-white shadow-lg group-hover/mark:block">
      {children}
    </span>
  );
}
