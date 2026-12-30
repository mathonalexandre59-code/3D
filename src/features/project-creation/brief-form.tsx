"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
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
import type { NewDocument } from "@/domain/documents";
import { createProject } from "@/server/projects/actions";
import { remoteLibrary } from "../documents/library";
import { UploadProgress } from "../documents/plan-picker";
import { CommuneField } from "../market/commune-field";
import {
  INITIAL_BRIEF,
  previewProgram,
  toBriefInput,
  totalUnits,
  validateBrief,
  type BriefFormState,
} from "./brief-form-state";
import { TypologyInputs } from "./typology-inputs";

type TextKey = Exclude<keyof BriefFormState, "mix" | "areas" | "communeCode">;

/** Un plan choisi avant la création du projet, à y joindre ensuite. */
export interface PendingPlan {
  document: NewDocument;
  file: File;
}

export function BriefForm({ plan = null }: { plan?: PendingPlan | null }) {
  const router = useRouter();
  const [state, setState] = useState(INITIAL_BRIEF);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState<number | null>(null);
  /** Projet déjà créé, mais dont le plan n'est pas arrivé : un nouvel essai ne le recrée pas. */
  const createdId = useRef<string>(null);
  const [isCreated, setIsCreated] = useState(false);

  /** Renvoie un message en cas d'échec. */
  const createAndOpen = async (): Promise<string | undefined> => {
    if (!createdId.current) {
      const { id, error } = await createProject(toBriefInput(state));
      if (!id) return error;
      createdId.current = id;
    }
    const address = `/projets/${createdId.current}`;
    if (!plan) {
      router.push(address);
      return;
    }
    const result = await remoteLibrary(createdId.current)
      .add(plan.document, plan.file, { onProgress: setProgress, signal: new AbortController().signal })
      .catch(() => ({ status: "error" as const, message: "La connexion a échoué pendant l'envoi." }))
      .finally(() => setProgress(null));
    if (result.status === "saved") {
      router.push(`${address}?plan=${plan.document.id}`);
      return;
    }
    setIsCreated(true);
    return `Le projet est créé, mais le plan n'a pas été enregistré. ${result.message}`;
  };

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
      setServerError(await createAndOpen().catch(() => "La connexion a échoué. Vérifiez votre réseau, puis réessayez."));
    });
  };

  return (
    <form onSubmit={submit} noValidate className="grid items-start gap-8 @4xl:grid-cols-[1fr_22rem]">
      <div className="space-y-8">
        <section className="grid gap-5 @md:grid-cols-2">
          <Field id="name" label="Nom du projet" error={errors.name}>
            {(props) => <TextInput {...props} value={state.name} onChange={setText("name")} autoComplete="off" />}
          </Field>
          <Field
            id="city"
            label="Ville"
            error={errors.city}
            hint={
              state.communeCode
                ? "Commune reconnue : les données de marché seront disponibles."
                : "Choisissez-la dans la liste pour disposer des données de marché."
            }
          >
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
          <div className="@md:col-span-2">
            <Field
              id="brief"
              label="Brief"
              optional
              error={errors.brief}
              hint="Enregistré avec le projet et affiché dans la conversation. Il ne remplit pas encore le formulaire."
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
          <div className="mt-4 grid gap-5 @xl:grid-cols-3">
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

      <aside className="rounded-xl border border-line bg-surface @4xl:sticky @4xl:top-6" aria-label="Aperçu du programme">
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
          {progress !== null && <UploadProgress label="Envoi du plan" progress={progress} />}
          <Button type="submit" className="w-full" disabled={pending}>
            {isCreated ? "Renvoyer le plan" : pending ? "Création…" : "Créer le projet"}
          </Button>
          {isCreated && !pending && (
            <Button variant="secondary" className="w-full" onClick={() => router.push(`/projets/${createdId.current}`)}>
              Ouvrir le projet sans le plan
            </Button>
          )}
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
