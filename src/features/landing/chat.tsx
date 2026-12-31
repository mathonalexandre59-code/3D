"use client";

import { ArrowUp } from "lucide-react";
import type { ReactNode } from "react";
import { french } from "@/components/ui/french";

/** Des phrases prêtes à envoyer : le visiteur n'a qu'à cliquer. */
export function Suggestions({ items, onPick }: { items: readonly string[]; onPick: (text: string) => void }) {
  if (items.length === 0) return null;
  return (
    <ul aria-label="Phrases à essayer" className="flex flex-wrap gap-2">
      {items.map((text) => (
        <li key={text}>
          <button
            type="button"
            onClick={() => onPick(text)}
            className="rounded-full border border-navy/30 bg-white/80 px-3.5 py-2 text-left text-sm leading-tight font-medium text-navy transition-colors hover:border-navy-deep hover:bg-navy-deep hover:text-white"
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
      className="lp-composer"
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
        className="grid size-11 shrink-0 place-items-center rounded-full bg-navy-deep text-white transition-colors enabled:hover:bg-[#1d5bbf] disabled:bg-tint disabled:text-ink-muted"
      >
        <ArrowUp className="size-5" aria-hidden />
      </button>
    </form>
  );
}
