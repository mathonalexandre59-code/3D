"use client";

import { clsx } from "clsx";
import { useId } from "react";
import { Notice } from "@/components/ui/notice";
import { conflictsIn, describeFound, type BriefReading, type Found } from "@/domain/brief";
import { plural } from "@/domain/program";
import { describeRequirement, requirementKey, type Requirement } from "@/domain/requirements";

/** Ce que l'on retient d'une lecture : le rang des informations et des phrases cochées. */
export interface Kept {
  readings: ReadonlySet<number>;
  notes: ReadonlySet<number>;
}
/** Au départ, tout est retenu, sauf ce qui se contredit : c'est alors à l'utilisateur de choisir. */
export function keepAll(reading: BriefReading, usable: (found: Found) => boolean = () => true): Kept {
  const conflicts = conflictsIn(reading.readings);
  return {
    readings: new Set(reading.readings.flatMap(({ found }, i) => (usable(found) && !conflicts.has(i) ? [i] : []))),
    notes: new Set(),
  };
}

/** Tout ce qui a été lu dans un texte, avec la phrase et la page d'origine. L'utilisateur choisit. */
export function ReadingList({ reading, kept, usable = () => true, existing = [], onChange }: {
  reading: BriefReading;
  kept: Kept;
  /** Ce qui ne peut pas être repris ici reste affiché, sans case à cocher. */
  usable?: (found: Found) => boolean;
  existing?: readonly Requirement[];
  onChange: (kept: Kept) => void;
}) {
  const conflicts = conflictsIn(reading.readings);
  const unread = reading.unread.map((u, i) => ({ ...u, i }));
  const partial = unread.filter((u) => u.isPartial);
  const important = unread.filter((u) => u.looksImportant && !u.isPartial);
  const others = unread.length - important.length - partial.length;
  const keyOf = (i: number) => {
    const { found } = reading.readings[i];
    return found.kind === "requirement" ? requirementKey(found.requirement) : found.kind;
  };
  const toggle = (i: number) => {
    const next = new Set(kept.readings);
    if (!next.delete(i)) {
      // Une seule valeur par règle : en choisir une écarte les autres.
      if (conflicts.has(i)) [...next].filter((j) => keyOf(j) === keyOf(i)).forEach((j) => next.delete(j));
      next.add(i);
    }
    onChange({ ...kept, readings: next });
  };
  const toggleNote = (i: number) => {
    const next = new Set(kept.notes);
    if (!next.delete(i)) next.add(i);
    onChange({ ...kept, notes: next });
  };
  return (
    <div className="space-y-4">
      {conflicts.size > 0 && (
        <Notice tone="warning">Ce texte donne plusieurs valeurs pour une même règle, par exemple pour plusieurs zones. Cochez celle qui concerne votre terrain.</Notice>
      )}
      {reading.readings.length > 0 && (
        <ul aria-label="Informations lues" className="divide-y divide-line rounded-xl border border-line">
          {reading.readings.map(({ found, quote, page }, i) => {
            const replaced = found.kind === "requirement" ? existing.find((r) => r.subject !== "note" && requirementKey(r) === requirementKey(found.requirement)) : undefined;
            const isUsable = usable(found);
            return (
              <Line key={i} checked={kept.readings.has(i)} disabled={!isUsable} onToggle={() => toggle(i)} quote={quote} page={page}>
                {describeFound(found)}
                {conflicts.has(i) && <span className="ml-2 rounded bg-warning-tint px-1.5 py-0.5 text-xs font-medium text-warning-ink">À choisir</span>}
                {!isUsable && <span className="ml-2 text-xs font-normal text-ink-muted">À demander à l&apos;assistant</span>}
                {replaced && <span className="block text-xs font-normal text-ink-muted">Remplace : {describeRequirement(replaced)}</span>}
              </Line>
            );
          })}
        </ul>
      )}
      {partial.length > 0 && (
        <section aria-label="Lu en partie" className="rounded-xl border border-line">
          <h4 className="px-3 pt-2.5 text-sm font-semibold">Un chiffre n&apos;a pas été reconnu dans {plural(partial.length, "phrase")}</h4>
          <p className="px-3 pt-0.5 pb-2 text-xs text-ink-muted">Ajoutez la règle manquante à la main, ou cochez la phrase pour la garder dans « À vérifier par vous ».</p>
          <ul className="max-h-60 divide-y divide-line overflow-y-auto border-t border-line">
            {partial.map(({ text, page, i }) => (
              <Line key={i} checked={kept.notes.has(i)} onToggle={() => toggleNote(i)} quote={null} page={page}>
                <span className="font-normal">{text}</span>
              </Line>
            ))}
          </ul>
        </section>
      )}
      {important.length > 0 && (
        <details open={reading.readings.length === 0} className="rounded-xl border border-line">
          <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold">
            {plural(important.length, "phrase non chiffrée", "phrases non chiffrées")} : à garder comme pense-bête ?
          </summary>
          <p className="px-3 pb-2 text-xs text-ink-muted">L&apos;application ne sait pas les contrôler. Cochées, elles restent dans la liste « À vérifier par vous ».</p>
          <ul className="max-h-72 divide-y divide-line overflow-y-auto border-t border-line">
            {important.map(({ text, page, i }) => (
              <Line key={i} checked={kept.notes.has(i)} onToggle={() => toggleNote(i)} quote={null} page={page}>
                <span className="font-normal">{text}</span>
              </Line>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs text-ink-muted">
        Lecture automatique par mots-clés : vérifiez chaque ligne avec le texte d&apos;origine.
        {others > 0 && ` ${plural(others, "autre phrase n'a pas été reprise", "autres phrases n'ont pas été reprises")}.`}
      </p>
    </div>
  );
}

function Line({ checked, disabled = false, onToggle, quote, page, children }: { checked: boolean; disabled?: boolean; onToggle: () => void; quote: string | null; page: number | null; children: React.ReactNode }) {
  const id = useId();
  return (
    <li className={clsx("flex gap-3 px-3 py-2.5 text-sm", disabled && "bg-canvas")}>
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} className="mt-0.5 size-4 shrink-0 accent-navy" />
      <label htmlFor={id} className="min-w-0 flex-1 font-medium">
        {children}
        {(quote || page) && (
          <span className="mt-0.5 block text-xs font-normal text-ink-muted">
            {quote && `« ${quote} »`}
            {page && `${quote ? ", " : ""}p. ${page}`}
          </span>
        )}
      </label>
    </li>
  );
}
