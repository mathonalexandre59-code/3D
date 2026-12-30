import { Minus, Plus } from "lucide-react";
import { french } from "./french";

/** Des avantages et des inconvénients mesurés. Rien ne s'affiche si rien ne distingue les solutions. */
export function ProsAndCons({ pros, cons }: { pros: readonly string[]; cons: readonly string[] }) {
  if (pros.length + cons.length === 0) return null;
  return (
    <ul className="mt-2 space-y-1 text-xs leading-snug text-ink-soft">
      {[...pros.map((text) => ({ text, isPro: true })), ...cons.map((text) => ({ text, isPro: false }))].map(({ text, isPro }) => (
        <li key={text} className="flex gap-1.5">
          {isPro ? <Plus className="mt-px size-3.5 shrink-0 text-good" aria-label="Avantage :" /> : <Minus className="mt-px size-3.5 shrink-0 text-danger" aria-label="Inconvénient :" />}
          <span>{french(text)}</span>
        </li>
      ))}
    </ul>
  );
}
