"use client";

import { clsx } from "clsx";
import { ArrowUp } from "lucide-react";
import type { ReactNode } from "react";
import { french } from "@/components/ui/french";

/** Ce que le visiteur a écrit. */
export const Said = ({ children }: { children: string }) => (
  <p className="lp-rise ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-sm bg-navy px-4 py-2.5 text-[15px] leading-snug text-white">{french(children)}</p>
);

/** Des phrases prêtes à envoyer : le visiteur n'a qu'à cliquer. */
export function Suggestions({ items, onPick, label = "Phrases à essayer", dark = false }: { items: readonly string[]; onPick: (text: string) => void; label?: string; dark?: boolean }) {
  if (items.length === 0) return null;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {items.map((text) => (
        <li key={text}>
          <button
            type="button"
            onClick={() => onPick(text)}
            className={clsx(
              "rounded-full border px-3.5 py-2 text-left text-sm leading-tight font-medium transition-colors",
              dark ? "border-white/30 text-white hover:bg-white hover:text-navy-deep" : "border-navy/25 bg-white/55 text-navy hover:border-navy hover:bg-navy hover:text-white",
            )}
          >
            {french(text)}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Le champ où l'on écrit sa demande. */
export function Composer({ id, label, value, placeholder, onChange, onSend, onFocus, disabled = false, trailing }: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onFocus?: () => void;
  disabled?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) onSend();
      }}
      className="flex items-center gap-1.5 rounded-2xl bg-white p-1.5 pl-4 shadow-[0_1px_2px_rgb(12_33_66/0.1),0_18px_40px_-12px_rgb(12_33_66/0.28)]"
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        placeholder={placeholder}
        autoComplete="off"
        enterKeyHint="send"
        maxLength={400}
        disabled={disabled}
        className="h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-muted"
      />
      {trailing}
      <button
        type="submit"
        aria-label="Envoyer"
        disabled={!value.trim()}
        className="grid size-11 shrink-0 place-items-center rounded-xl bg-navy text-white transition-colors enabled:hover:bg-navy-deep disabled:bg-tint disabled:text-ink-muted"
      >
        <ArrowUp className="size-5" aria-hidden />
      </button>
    </form>
  );
}
