import type { ReactNode } from "react";
import { plural } from "@/domain/program";
import { describeExpected, requirementLabel, type Requirement } from "@/domain/requirements";

/**
 * Les règles non données, et les hypothèses de travail qui les remplacent pendant une étude. La
 * phrase qui le dit reste toujours visible ; la liste et le choix s'ouvrent au clic.
 */
export function AssumptionsNote({ missing, checked, onChange, children }: {
  missing: Requirement[];
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Ce que l'on peut faire pour les remplacer. */
  children?: ReactNode;
}) {
  if (missing.length === 0) return null;
  return (
    <details className="group text-[13px] leading-relaxed text-ink-soft">
      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        {plural(missing.length, "règle manquante", "règles manquantes")} :{" "}
        {checked ? "l'étude prend des hypothèses, qui ne viennent pas du PLU." : "l'étude n'en tiendra pas compte."}{" "}
        <span className="font-semibold whitespace-nowrap text-navy underline-offset-4 hover:underline">
          <span className="group-open:hidden">Voir</span>
          <span className="hidden group-open:inline">Masquer</span>
        </span>
      </summary>
      <label className="mt-2.5 flex items-start gap-2">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-navy" />
        <span>
          <span className="font-medium text-ink">Hypothèses de travail</span> : {missing.map((r) => `${requirementLabel(r).toLocaleLowerCase("fr")} ${describeExpected(r)}`).join(", ")}.
        </span>
      </label>
      {children && <div className="mt-1.5 ml-6">{children}</div>}
    </details>
  );
}
