import { clsx } from "clsx";
import { X } from "lucide-react";
import type { ReactNode } from "react";

/** Les onglets d'un panneau. Le contenu porte `id="{id}-panel-{onglet}"`. */
export function Tabs<T extends string>({ id, label, tabs, value, badges, onChange, onClose }: {
  id: string;
  label: string;
  tabs: readonly (readonly [T, string])[];
  value: T;
  badges?: Partial<Record<T, ReactNode>>;
  onChange: (tab: T) => void;
  /** Referme le panneau, sur grand écran. Absent s'il est toujours ouvert. */
  onClose?: () => void;
}) {
  return (
    <div className="flex shrink-0 items-end justify-between border-b border-line pr-2 pl-5">
      <div className={clsx("flex pt-2", onClose ? "gap-3.5" : "gap-4")} role="tablist" aria-label={label}>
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
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Refermer le panneau"
          title="Refermer le panneau"
          className="mb-1 grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink max-lg:hidden"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
