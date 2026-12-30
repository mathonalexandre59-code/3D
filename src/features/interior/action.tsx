import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Un petit bouton d'action, dans les panneaux du logement. */
export function Action({ icon: Icon, children, onClick, disabled }: { icon: LucideIcon; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs font-semibold text-ink-soft transition-colors hover:bg-tint hover:text-navy disabled:opacity-40"
    >
      <Icon className="size-3.5" aria-hidden />
      {children}
    </button>
  );
}
