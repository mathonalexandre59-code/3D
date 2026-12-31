"use client";

import { X } from "lucide-react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import { Field, TextArea, TextInput } from "@/components/ui/field";
import { describeRequirement } from "@/domain/requirements";
import { findCommunes } from "@/server/market/actions";
import { CommuneField } from "../market/commune-field";
import { otherRequirements, withReading, type BriefFormState } from "./brief-form-state";
import type { PendingPlan } from "./new-project";
import { ReadingPanel, type ReadingChoice } from "./reading-panel";

/** Première étape : le nom et la ville. Un brief ou un document, si l'on en a un, remplit la suite. */
export function ProjectStep({ state, errors, plan, showsSources, onShowSources, setState, children }: {
  state: BriefFormState;
  errors: Record<string, string>;
  plan: PendingPlan | null;
  showsSources: boolean;
  onShowSources: (shows: boolean) => void;
  setState: Dispatch<SetStateAction<BriefFormState>>;
  /** Le choix d'un fichier. */
  children: ReactNode;
}) {
  const keepReading = ({ reading, kept, source }: ReadingChoice) => {
    const next = withReading(state, reading, kept, source);
    setState(next);
    if (next.communeCode || next.city === state.city) return;
    // Un nom porté par une seule commune la désigne ; sinon, l'utilisateur choisit dans la liste.
    void findCommunes(next.city)
      .catch(() => null)
      .then((found) => {
        const same = (found ?? []).filter((c) => c.name.localeCompare(next.city, "fr", { sensitivity: "base" }) === 0);
        if (same.length === 1) setState((s) => (s.city === next.city ? { ...s, city: same[0].name, communeCode: same[0].code } : s));
      });
  };
  return (
    <div className="space-y-6">
      <div className="grid gap-5 @md:grid-cols-2">
        <Field id="name" label="Nom du projet" error={errors.name}>
          {(props) => <TextInput {...props} value={state.name} onChange={(event) => setState((s) => ({ ...s, name: event.target.value }))} autoComplete="off" />}
        </Field>
        <Field id="city" label="Ville" error={errors.city} hint={state.communeCode ? "Commune reconnue." : state.city ? "Choisissez-la dans la liste." : undefined}>
          {(props) => (
            <CommuneField
              {...props}
              value={state.city}
              // Un nom modifié à la main ne désigne plus la commune choisie.
              onType={(city) => setState((s) => ({ ...s, city, communeCode: null }))}
              onSelect={({ name, code }) => setState((s) => ({ ...s, city: name, communeCode: code }))}
            />
          )}
        </Field>
      </div>
      <div className="border-y border-line">
        <Disclosure flush title="J'ai un brief ou un document" value={state.brief.trim() || plan ? "" : "Facultatif"} open={showsSources} onToggle={onShowSources}>
          <Field id="brief" label="Brief" error={errors.brief} hint="Collez vos consignes : l'application remplit la suite pour vous, gratuitement et sans IA.">
            {(props) => (
              <TextArea
                {...props}
                rows={4}
                value={state.brief}
                onChange={(event) => setState((s) => ({ ...s, brief: event.target.value }))}
                placeholder="Exemple : résidence à Lille, terrain de 2 500 m². 10 T2 et 20 T3 en R+3, hauteur maximale 12 m."
              />
            )}
          </Field>
          <div className="mt-3 space-y-4">
            <ReadingPanel brief={state.brief} plan={plan} onKeep={keepReading} />
            <OtherRequirements state={state} setState={setState} />
            {children}
          </div>
        </Disclosure>
      </div>
    </div>
  );
}

/** Les consignes lues dans un texte qui n'ont pas de case dans le formulaire. */
function OtherRequirements({ state, setState }: { state: BriefFormState; setState: Dispatch<SetStateAction<BriefFormState>> }) {
  const others = otherRequirements(state);
  if (others.length === 0) return null;
  return (
    <div>
      <h3 className="text-sm font-medium">Autres consignes reprises</h3>
      <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-surface text-sm">
        {others.map((r) => (
          <li key={r.id} className="flex items-start gap-3 px-3 py-2">
            <span className="flex-1">{describeRequirement(r)}</span>
            <button
              type="button"
              aria-label={`Retirer : ${describeRequirement(r)}`}
              onClick={() => setState((s) => ({ ...s, requirements: s.requirements.filter((o) => o.id !== r.id) }))}
              className="-m-1 rounded p-1 text-ink-muted hover:text-danger"
            >
              <X className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
