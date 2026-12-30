"use client";

import { clsx } from "clsx";
import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/**
 * Une rubrique repliée : son titre, l'essentiel à droite, le détail au clic.
 * Avec `open` et `onToggle`, c'est l'écran qui décide de celle qui est ouverte.
 */
export function Disclosure({
  title,
  value,
  open,
  startsOpen = false,
  onToggle,
  flush = false,
  children,
}: {
  title: string;
  /** Ce qu'il faut savoir sans ouvrir. */
  value?: ReactNode;
  open?: boolean;
  startsOpen?: boolean;
  onToggle?: (open: boolean) => void;
  /** Sans marge sur les côtés : hors d'un panneau. */
  flush?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const [ownOpen, setOwnOpen] = useState(startsOpen);
  const isOpen = open ?? ownOpen;
  return (
    <section aria-label={title} className="border-b border-line last:border-b-0">
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={id}
          onClick={() => {
            setOwnOpen(!isOpen);
            onToggle?.(!isOpen);
          }}
          className={clsx("flex w-full items-center gap-3 py-3.5 text-left text-sm transition-colors", flush ? "hover:text-navy" : "px-5 hover:bg-canvas/70")}
        >
          <span className="font-semibold">{title}</span>
          <span className="ml-auto min-w-0 truncate text-right text-ink-soft tabular-nums">{value}</span>
          <ChevronDown className={clsx("size-4 shrink-0 text-ink-muted transition-transform", isOpen && "rotate-180")} aria-hidden />
        </button>
      </h3>
      <div id={id} hidden={!isOpen} className={clsx("pt-1 pb-5", !flush && "px-5")}>
        {children}
      </div>
    </section>
  );
}
