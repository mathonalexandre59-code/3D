"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import {
  DEFAULT_DESIGN,
  LEVEL_LABELS,
  LEVELS,
  RULE_IDS,
  ruleFor,
  RULES,
  THEMES,
  type DesignSettings,
  type Level,
  type Rule,
  type RuleId,
  type Theme,
  type UnitPrices,
} from "@/domain/design";
import { SourceLink } from "./analysis-tab";

const PRICES: Record<keyof UnitPrices, string> = {
  partition: "Mètre de cloison créée",
  removal: "Mètre de cloison déposée",
  door: "Porte posée ou déplacée",
};
const field = "h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink tabular-nums";

/** Les règles et les prix de ce projet. Les changer crée une version, comme toute modification. */
export function RulesDialog({ open, design, onClose, onSave }: {
  open: boolean;
  design: DesignSettings;
  onClose: () => void;
  /** Rend un message en cas d'échec. */
  onSave: (design: DesignSettings) => Promise<string | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(44rem,calc(100vw-1.5rem))] rounded-xl bg-surface p-0 text-left text-ink shadow-float backdrop:bg-ink/40"
    >
      {open && <RulesForm titleId={titleId} design={design} onClose={onClose} onSave={onSave} />}
    </dialog>
  );
}

function RulesForm({ titleId, design, onClose, onSave }: { titleId: string; design: DesignSettings; onClose: () => void; onSave: (design: DesignSettings) => Promise<string | null> }) {
  const [draft, setDraft] = useState(design);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  /** N'enregistre que ce qui diffère des valeurs par défaut. */
  const change = (id: RuleId, next: { level?: Level | "off"; value?: number }) => {
    const rule: Rule = RULES[id];
    const merged = { ...draft.rules[id], ...next };
    const own = {
      ...(merged.level !== undefined && merged.level !== rule.level && { level: merged.level }),
      ...(merged.value !== undefined && merged.value !== rule.value?.default && { value: merged.value }),
    };
    const { [id]: _, ...others } = draft.rules;
    setDraft({ ...draft, rules: Object.keys(own).length > 0 ? { ...others, [id]: own } : others });
  };
  const save = async () => {
    setPending(true);
    const problem = await onSave(draft);
    setPending(false);
    if (problem) setError(problem);
    else onClose();
  };
  const themes = (Object.keys(THEMES) as Theme[]).filter((t) => RULE_IDS.some((id) => RULES[id].theme === t));

  return (
    <form
      // Les valeurs sont ramenées dans leurs limites à la saisie : 9,2 m² est un seuil valable.
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      className="flex max-h-[calc(100dvh-2rem)] flex-col"
    >
      <header className="border-b border-line px-6 py-4">
        <h2 id={titleId} className="font-display text-lg font-semibold">
          Règles du projet
        </h2>
        <p className="mt-1 text-sm text-ink-soft">
          Choisissez l&apos;effet de chaque règle et son seuil. Les seuils tirés d&apos;un texte officiel le citent ; les autres sont des repères à régler selon votre cahier des charges.
        </p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {themes.map((theme) => (
          <section key={theme} aria-label={THEMES[theme]} className="mb-5">
            <h3 className="mb-1 text-sm font-semibold">{THEMES[theme]}</h3>
            <ul>
              {RULE_IDS.filter((id) => RULES[id].theme === theme).map((id) => {
                const rule: Rule = RULES[id];
                const { level, threshold } = ruleFor(draft, id);
                return (
                  <li key={id} className="grid gap-x-4 gap-y-2 border-t border-line py-3 sm:grid-cols-[1fr_auto]">
                    <div>
                      <p className="text-sm font-medium">{rule.title}</p>
                      <p className="mt-0.5 text-xs text-ink-soft">
                        {rule.help}
                        {rule.source && <SourceLink source={rule.source} />}
                      </p>
                    </div>
                    <div className="flex items-start gap-2">
                      {rule.value && (
                        <label className="flex items-center gap-1.5 text-sm text-ink-soft">
                          <span className="sr-only">Seuil : {rule.title}</span>
                          <input
                            key={`${id}-${threshold}`}
                            type="number"
                            min={rule.value.min}
                            max={rule.value.max}
                            step={rule.value.step}
                            defaultValue={threshold}
                            // Entrée valide le seuil saisi, sans envoyer le formulaire avec l'ancien.
                            onKeyDown={(e) => {
                              if (e.key !== "Enter") return;
                              e.preventDefault();
                              e.currentTarget.blur();
                            }}
                            onBlur={(e) => {
                              const { valueAsNumber: value } = e.target;
                              if (!Number.isFinite(value)) e.target.value = String(threshold);
                              else change(id, { value: Math.min(rule.value!.max, Math.max(rule.value!.min, value)) });
                            }}
                            className={`${field} w-20`}
                          />
                          {rule.value.unit}
                        </label>
                      )}
                      <label>
                        <span className="sr-only">Effet : {rule.title}</span>
                        <select value={level} onChange={(e) => change(id, { level: e.target.value as Level | "off" })} className={`${field} w-36`}>
                          {LEVELS.map((l) => (
                            <option key={l} value={l}>
                              {LEVEL_LABELS[l].one}
                            </option>
                          ))}
                          <option value="off">Désactivée</option>
                        </select>
                      </label>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <section aria-label="Vos prix unitaires">
          <h3 className="text-sm font-semibold">Vos prix unitaires</h3>
          <p className="mt-0.5 text-xs text-ink-soft">Facultatif. L&apos;application ne propose aucun prix : sans les vôtres, elle affiche les quantités et aucun coût.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {(Object.keys(PRICES) as (keyof UnitPrices)[]).map((key) => (
              <label key={key} className="text-xs font-medium text-ink-soft">
                {PRICES[key]} (€)
                <input
                  type="number"
                  min={1}
                  max={100000}
                  step="any"
                  placeholder="Non renseigné"
                  value={draft.prices[key] ?? ""}
                  onChange={(e) => {
                    const { valueAsNumber: value } = e.target;
                    setDraft({ ...draft, prices: { ...draft.prices, [key]: value > 0 ? Math.min(value, 100000) : null } });
                  }}
                  className={`${field} mt-1 w-full`}
                />
              </label>
            ))}
          </div>
        </section>
      </div>
      <footer className="border-t border-line px-6 py-4">
        {error && (
          <Notice tone="error" className="mb-3">
            {error}
          </Notice>
        )}
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => setDraft(DEFAULT_DESIGN)} className="mr-auto text-sm font-semibold text-navy underline underline-offset-4">
            Valeurs de départ
          </button>
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "Enregistrement…" : "Enregistrer les règles"}
          </Button>
        </div>
      </footer>
    </form>
  );
}
