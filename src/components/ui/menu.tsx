"use client";

import { clsx } from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Un bouton qui ouvre un petit panneau : une liste d'actions ou de réglages rarement utiles en
 * même temps. Il se ferme en cliquant ailleurs, ou avec « Échap ».
 */
export function Menu({
  label,
  title,
  trigger,
  triggerClassName,
  className,
  children,
}: {
  /** Le nom du groupe ouvert, et celui du bouton s'il ne contient qu'une icône. */
  label: string;
  title?: string;
  trigger: (open: boolean) => ReactNode;
  triggerClassName: string;
  /** Où le panneau s'ouvre, et sa largeur. */
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeWithKeyboard = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeWithKeyboard, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeWithKeyboard, true);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button ref={button} type="button" aria-expanded={open} title={title} onClick={() => setOpen((v) => !v)} className={triggerClassName}>
        {trigger(open)}
      </button>
      {open && (
        <div role="group" aria-label={label} className={clsx("absolute z-40 rounded-xl border border-line bg-surface p-1.5 shadow-float", className ?? "top-full right-0 mt-1.5 w-60")}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** Une ligne d'un menu. Avec `pressed`, c'est un réglage que l'on active ou non. */
export function MenuItem({
  icon: Icon,
  children,
  hint,
  label,
  pressed,
  isHere,
  danger = false,
  disabled,
  onClick,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  hint?: ReactNode;
  /** Le nom complet, quand le texte affiché ne dit pas de quoi l'on parle. */
  label?: string;
  pressed?: boolean;
  /** Vrai si cette ligne mène à l'écran où l'on est déjà. */
  isHere?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      aria-current={isHere ? "page" : undefined}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-canvas disabled:opacity-50",
        isHere && "bg-tint",
        danger ? "text-danger" : "text-ink",
      )}
    >
      {Icon && <Icon className={clsx("size-4 shrink-0", danger ? "" : "text-ink-muted")} aria-hidden />}
      <span className="min-w-0 flex-1">
        {children}
        {hint && <span className="block text-xs text-ink-muted">{hint}</span>}
      </span>
      {pressed !== undefined && (
        <span className={clsx("flex h-4.5 w-8 shrink-0 items-center rounded-full p-0.5 transition-colors", pressed ? "justify-end bg-navy" : "bg-line-strong")} aria-hidden>
          <span className="size-3.5 rounded-full bg-white" />
        </span>
      )}
    </button>
  );
}

export const MenuLine = () => <div className="mx-2 my-1.5 border-t border-line" />;
