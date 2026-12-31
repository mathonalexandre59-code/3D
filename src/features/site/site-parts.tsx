import type { ReactNode } from "react";

export const SIDES = [
  ["au nord", 0],
  ["au nord-est", 45],
  ["à l'est", 90],
  ["au sud-est", 135],
  ["au sud", 180],
  ["au sud-ouest", 225],
  ["à l'ouest", 270],
  ["au nord-ouest", 315],
] as const;
export const selectClass = "h-9 w-full rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink";

/** Une liste de mesures : le nom à gauche, la valeur à droite. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="space-y-1.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <dt className="text-ink-soft">{label}</dt>
          <dd className="text-right font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
