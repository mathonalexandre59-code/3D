import { clsx } from "clsx";
import type { ReactNode } from "react";

/** Les onglets d'un panneau. Le contenu porte `id="{id}-panel-{onglet}"`. */
export function Tabs<T extends string>({ id, label, tabs, value, badges, onChange }: {
  id: string;
  label: string;
  tabs: readonly (readonly [T, string])[];
  value: T;
  badges?: Partial<Record<T, ReactNode>>;
  onChange: (tab: T) => void;
}) {
  return (
    <div className="flex shrink-0 gap-4 border-b border-line px-5 pt-2" role="tablist" aria-label={label}>
      {tabs.map(([tab, name]) => (
        <button
          key={tab}
          id={`${id}-tab-${tab}`}
          role="tab"
          type="button"
          aria-selected={value === tab}
          aria-controls={`${id}-panel-${tab}`}
          onClick={() => onChange(tab)}
          className={clsx(
            "-mb-px flex items-center gap-1.5 border-b-2 pt-1.5 pb-2.5 text-sm font-semibold transition-colors",
            value === tab ? "border-navy text-navy" : "border-transparent text-ink-muted hover:text-ink",
          )}
        >
          {name}
          {badges?.[tab]}
        </button>
      ))}
    </div>
  );
}
