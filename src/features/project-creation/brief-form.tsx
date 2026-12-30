"use client";

import { useMemo, useState, useTransition } from "react";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { Button } from "@/components/ui/button";
import { Field, TextArea, TextInput } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import {
  checkProgram,
  computeMetrics,
  formatArea,
  formatEuros,
  formatNumber,
  type Typology,
} from "@/domain/program";
import { createProject } from "@/server/projects/actions";
import {
  INITIAL_BRIEF,
  previewProgram,
  toBriefInput,
  totalUnits,
  validateBrief,
  type BriefFormState,
} from "./brief-form-state";
import { TypologyInputs } from "./typology-inputs";

type TextKey = Exclude<keyof BriefFormState, "mix" | "areas">;

export function BriefForm() {
  const [state, setState] = useState(INITIAL_BRIEF);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();

  const errors = useMemo(() => (submitted ? validateBrief(state) : {}), [state, submitted]);
  const program = useMemo(() => previewProgram(state), [state]);

  const setText = (key: TextKey) => (event: { target: { value: string } }) =>
    setState((s) => ({ ...s, [key]: event.target.value }));
  const setTypology = (key: "mix" | "areas", typology: Typology, value: string) =>
    setState((s) => ({ ...s, [key]: { ...s[key], [typology]: value } }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setServerError(undefined);
    const [firstError] = Object.keys(validateBrief(state));
    if (firstError) {
      // Amène directement au premier champ à corriger.
      document.getElementById(firstError === "mix" ? "mix.T1" : firstError)?.focus();
      return;
    }
    startTransition(async () => {
      const result = await createProject(toBriefInput(state));
      setServerError(result?.error);
    });
  };

  return (
    <form onSubmit={submit} noValidate className="grid items-start gap-8 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-8">
        <section className="grid gap-5 sm:grid-cols-2">
          <Field id="name" label="Nom du projet" error={errors.name}>
            {(props) => <TextInput {...props} value={state.name} onChange={setText("name")} autoComplete="off" />}
          </Field>
          <Field id="city" label="Ville" error={errors.city}>
            {(props) => <TextInput {...props} value={state.city} onChange={setText("city")} autoComplete="off" />}
          </Field>
          <div className="sm:col-span-2">
            <Field
              id="brief"
              label="Brief"
              optional
              error={errors.brief}
              hint="Enregistré avec le projet. Il servira de contexte à l'assistant ; il ne remplit pas encore le formulaire."
            >
              {(props) => (
                <TextArea
                  {...props}
                  rows={4}
                  value={state.brief}
                  onChange={setText("brief")}
                  placeholder="Contexte, public visé, contraintes du terrain, attentes du bailleur…"
                />
              )}
            </Field>
          </div>
        </section>

        <section className="space-y-5">
          <h2 className="font-display text-lg font-semibold">Programme</h2>
          <Field
            id="floorCount"
            label="Nombre de niveaux"
            hint="Rez-de-chaussée compris : 3 niveaux correspondent à un bâtiment R+2."
            error={errors.floorCount}
          >
            {(props) => (
              <TextInput {...props} inputMode="numeric" value={state.floorCount} onChange={setText("floorCount")} className="max-w-24 tabular-nums" autoComplete="off" />
            )}
          </Field>
          <TypologyInputs state={state} errors={errors} onChange={setTypology} />
        </section>

        <section>
          <h2 className="font-display text-lg font-semibold">Données complémentaires</h2>
          <p className="mt-1 text-sm text-ink-soft">
            Laissez vide ce que vous ne connaissez pas : rien ne sera estimé à votre place.
          </p>
          <div className="mt-4 grid gap-5 sm:grid-cols-3">
            <Field id="commonArea" label="Parties communes (m²)" error={errors.commonArea}>
              {(props) => <TextInput {...props} inputMode="decimal" value={state.commonArea} onChange={setText("commonArea")} autoComplete="off" />}
            </Field>
            <Field id="pricePerSqm" label="Prix au m² habitable (€)" error={errors.pricePerSqm}>
              {(props) => <TextInput {...props} inputMode="decimal" value={state.pricePerSqm} onChange={setText("pricePerSqm")} autoComplete="off" />}
            </Field>
            <Field id="budget" label="Budget prévisionnel (€)" error={errors.budget}>
              {(props) => <TextInput {...props} inputMode="decimal" value={state.budget} onChange={setText("budget")} autoComplete="off" />}
            </Field>
          </div>
        </section>
      </div>

      <aside className="rounded-xl border border-line bg-surface lg:sticky lg:top-6" aria-label="Aperçu du programme">
        <div className="rounded-t-xl bg-linear-to-b from-[#eaf0f7] to-[#f7f9fb] p-5">
          {program ? (
            <ProgramElevation program={program} height={150} showLabels />
          ) : (
            <p className="grid h-36 place-items-center text-center text-sm text-ink-muted">
              {totalUnits(state) === 0
                ? "Ajoutez des logements pour voir leur répartition par niveau."
                : "Complétez les données chiffrées pour voir l'aperçu."}
            </p>
          )}
        </div>
        <div className="space-y-4 p-5">
          <Summary program={program} />
          {serverError && <Notice tone="error">{serverError}</Notice>}
          {submitted && Object.keys(errors).length > 0 && (
            <Notice tone="error">Certaines informations sont à corriger dans le formulaire.</Notice>
          )}
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Création…" : "Créer le projet"}
          </Button>
        </div>
      </aside>
    </form>
  );
}

function Summary({ program }: { program: ReturnType<typeof previewProgram> }) {
  const metrics = program && computeMetrics(program);
  const rows: [string, string][] = [
    ["Logements", metrics ? formatNumber(metrics.totalUnits) : "–"],
    ["Surface habitable", metrics ? formatArea(metrics.habitableArea) : "–"],
    ["Surface moyenne", metrics?.averageUnitArea ? formatArea(metrics.averageUnitArea) : "–"],
  ];
  if (metrics?.estimatedAmount != null) rows.push(["Montant estimatif", formatEuros(metrics.estimatedAmount)]);
  return (
    <>
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {metrics &&
        checkProgram(metrics).map((warning) => (
          <Notice key={warning.message} tone="warning">
            {warning.message}
          </Notice>
        ))}
    </>
  );
}
