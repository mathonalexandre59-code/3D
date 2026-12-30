import type { Dispatch, ReactNode, SetStateAction } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import { Field, TextInput } from "@/components/ui/field";
import type { Typology } from "@/domain/program";
import { describeExpected, requirementLabel } from "@/domain/requirements";
import { RULES, assumptionsFor, type BriefFormState } from "./brief-form-state";
import { RuleField } from "./land-fields";
import { TypologyInputs } from "./typology-inputs";

const MONEY = [
  ["commonArea", "Parties communes (m²)"],
  ["pricePerSqm", "Prix au m² habitable (€)"],
  ["budget", "Budget prévisionnel (€)"],
] as const;

/** Troisième étape : combien de logements, ou ce que l'étude du terrain doit chercher. */
export function ProgramStep({ state, errors, hasSite, setState }: {
  state: BriefFormState;
  errors: Record<string, string>;
  /** Sans terrain, il n'y a rien à étudier : le programme est forcément connu. */
  hasSite: boolean;
  setState: Dispatch<SetStateAction<BriefFormState>>;
}) {
  const setText = (key: "floorCount" | (typeof MONEY)[number][0]) => (event: { target: { value: string } }) => setState((s) => ({ ...s, [key]: event.target.value }));
  const setTypology = (key: "mix" | "areas", typology: Typology, value: string) =>
    setState((s) => {
      const field = key === "mix" && s.toStudy ? "shares" : key;
      return { ...s, [field]: { ...s[field], [typology]: value } };
    });
  const filled = MONEY.filter(([key]) => state[key].trim() !== "").length;
  return (
    <div className="space-y-7">
      {hasSite && (
        <fieldset className="grid gap-3 @md:grid-cols-2">
          <legend className="sr-only">Programme connu ou à déterminer</legend>
          {(
            [
              [true, "À déterminer par l'étude", "Jusqu'à trois implantations, à comparer."],
              [false, "Je connais le programme", "Vous donnez le nombre de logements."],
            ] as const
          ).map(([toStudy, title, text]) => (
            <label key={title} className={`flex cursor-pointer gap-3 rounded-xl border bg-surface px-4 py-3.5 ${state.toStudy === toStudy ? "border-navy ring-1 ring-navy" : "border-line-strong"}`}>
              <input type="radio" name="toStudy" checked={state.toStudy === toStudy} onChange={() => setState((s) => ({ ...s, toStudy }))} className="mt-0.5 size-4 shrink-0 accent-navy" />
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs text-ink-muted">{text}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {state.toStudy ? (
        <div className="max-w-48">
          <RuleField rule={RULES.find((r) => r.subject === "units")!} state={state} errors={errors} onChange={setState} />
        </div>
      ) : (
        <Field id="floorCount" label="Nombre de niveaux" hint="Rez-de-chaussée compris : 3 niveaux pour un bâtiment R+2." error={errors.floorCount}>
          {(props) => <TextInput {...props} inputMode="numeric" value={state.floorCount} onChange={setText("floorCount")} className="max-w-24 tabular-nums" autoComplete="off" />}
        </Field>
      )}
      <TypologyInputs state={state} errors={errors} onChange={setTypology} />
      {state.toStudy ? (
        <Assumptions state={state} setState={setState} />
      ) : (
        <Checkbox checked={state.keepsGoals} onChange={(keepsGoals) => setState((s) => ({ ...s, keepsGoals }))}>
          <span className="font-medium text-ink">Garder ces chiffres comme objectifs</span> : chaque modification qui s&apos;en éloigne sera signalée.
        </Checkbox>
      )}
      <div className="border-t border-line">
        <Disclosure flush title="Budget et parties communes" value={filled > 0 ? `${filled} sur ${MONEY.length}` : "Facultatif"} startsOpen={filled > 0 || MONEY.some(([key]) => errors[key])}>
          <p className="mb-4 text-sm text-ink-soft">Laissez vide ce que vous ne connaissez pas : rien ne sera estimé à votre place.</p>
          <div className="grid gap-5 @xl:grid-cols-3">
            {MONEY.map(([key, label]) => (
              <Field key={key} id={key} label={label} error={errors[key]}>
                {(props) => <TextInput {...props} inputMode="decimal" value={state[key]} onChange={setText(key)} autoComplete="off" />}
              </Field>
            ))}
          </div>
        </Disclosure>
      </div>
    </div>
  );
}

function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-soft">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-1 size-4 shrink-0 accent-navy" />
      <span>{children}</span>
    </label>
  );
}

/** Les règles que l'utilisateur n'a pas données, et les valeurs de travail qui les remplacent pendant l'étude. */
function Assumptions({ state, setState }: { state: BriefFormState; setState: Dispatch<SetStateAction<BriefFormState>> }) {
  const missing = assumptionsFor(state);
  if (missing.length === 0) return null;
  return (
    <Checkbox checked={state.completes} onChange={(completes) => setState((s) => ({ ...s, completes }))}>
      <span className="font-medium">Compléter les règles manquantes par des hypothèses de travail</span> :{" "}
      {missing.map((r) => `${requirementLabel(r).toLocaleLowerCase("fr")} ${describeExpected(r)}`).join(", ")}. Elles ne viennent pas du PLU : vous les remplacerez dans « Consignes ».
    </Checkbox>
  );
}
