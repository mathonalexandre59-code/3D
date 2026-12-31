import { clsx } from "clsx";
import type { ReactNode } from "react";
import { TYPOLOGIES, type ProgramMetrics } from "@/domain/program";
import { Swatch } from "./swatch";

/** Combien de logements de chaque type, en une ligne. Les couleurs servent de légende au dessin voisin. */
export function TypologyCounts({ metrics, className, children }: { metrics: ProgramMetrics; className?: string; children?: ReactNode }) {
  return (
    <ul aria-label="Types de logements" className={clsx("flex flex-wrap gap-x-3 gap-y-1 text-xs", className)}>
      {TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0).map((t) => (
        <li key={t} className="flex items-center gap-1.5">
          <Swatch typology={t} />
          <span className="font-medium">{t}</span>
          <span className="text-ink-muted tabular-nums">{metrics.byTypology[t].count}</span>
        </li>
      ))}
      {children}
    </ul>
  );
}
