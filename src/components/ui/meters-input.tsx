"use client";

import { clsx } from "clsx";
import { useId, useState } from "react";
import { formatNumber } from "@/domain/program";

/** Lit « 8,40 », « 8.4 » ou « 8,40 m ». `null` si ce n'est pas un nombre. */
export function readMeters(text: string): number | null {
  const match = /^\s*(\d+(?:[.,]\d*)?)\s*m?\s*$/i.exec(text.replace(/\s(?=\d)/g, ""));
  return match ? Number(match[1].replace(",", ".")) : null;
}
const written = (value: number | null) => (value === null ? "" : formatNumber(Math.round(value * 100) / 100));

/** Une longueur en mètres. La valeur est prise en compte en quittant le champ ou avec « Entrée ». */
export function MetersInput({
  label,
  value,
  min,
  max,
  placeholder,
  autoFocus,
  className,
  onChange,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
  onChange: (value: number) => void;
}) {
  const [isRefused, setRefused] = useState(false);
  const errorId = useId();
  return (
    <label className={clsx("text-xs font-medium text-ink-soft", className)}>
      {label} (m)
      <input
        // Au centimètre affiché : un écart d'arrondi ne doit pas recréer le champ pendant la frappe.
        key={written(value)}
        aria-invalid={isRefused}
        aria-describedby={isRefused ? errorId : undefined}
        onChange={() => setRefused(false)}
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={placeholder}
        defaultValue={written(value)}
        onBlur={(event) => {
          const next = readMeters(event.target.value);
          const isEmpty = event.target.value.trim() === "";
          if (!isEmpty && (next === null || next < min - 0.001 || next > max + 0.001)) return setRefused(true);
          setRefused(false);
          if (next !== null && written(next) !== written(value)) onChange(next);
          else event.target.value = written(value);
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        className={clsx("mt-1 block h-9 w-24 rounded-lg border bg-surface px-2 text-sm text-ink tabular-nums placeholder:text-ink-muted", isRefused ? "border-danger" : "border-line-strong")}
      />
      {isRefused && (
        <span id={errorId} role="alert" className="mt-1 block font-medium text-danger">
          De {written(min)} à {written(max)} m
        </span>
      )}
    </label>
  );
}
