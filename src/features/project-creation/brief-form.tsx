"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { ChevronDown, X } from "lucide-react";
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
  type Program,
  type Typology,
} from "@/domain/program";
import type { NewDocument } from "@/domain/documents";
import { checkRequirements, describeExpected, describeRequirement, measureProgram, requirementLabel, subjectInfo } from "@/domain/requirements";
import { findCommunes } from "@/server/market/actions";
import { createProject } from "@/server/projects/actions";
import { remoteLibrary } from "../documents/library";
import { UploadProgress } from "../documents/plan-picker";
import { CommuneField } from "../market/commune-field";
import { CheckLine } from "../requirements/check-row";
import { PlotPreview, SiteThumbnail } from "../site/site-plan";
import {
  RULES,
  assumptionsFor,
  otherRequirements,
  previewProgram,
  siteOf,
  toBriefInput,
  totalUnits,
  validateBrief,
  withReading,
  type BriefFormState,
} from "./brief-form-state";
import { LandFields, RuleField } from "./land-fields";
import { ReadingPanel, type ReadingChoice } from "./reading-panel";
import { TypologyInputs } from "./typology-inputs";

type TextKey = "name" | "city" | "brief" | "floorCount" | "commonArea" | "pricePerSqm" | "budget";

/** Un plan choisi avant la création du projet, à y joindre ensuite. */
export interface PendingPlan {
  document: NewDocument;
  file: File;
}

export function BriefForm({ state, setState, plan, landFirst }: {
  state: BriefFormState;
  setState: Dispatch<SetStateAction<BriefFormState>>;
  plan: PendingPlan | null;
  /** Vrai si l'on part d'un terrain : ses informations passent avant le programme. */
  landFirst: boolean;
}) {
  const router = useRouter();
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState<number | null>(null);
  /** Projet déjà créé, mais dont le plan n'est pas arrivé : un nouvel essai ne le recrée pas. */
  const createdId = useRef<string>(null);
  const screen = useRef<string>(null);
  const [isCreated, setIsCreated] = useState(false);

  /** Renvoie un message en cas d'échec. */
  const createAndOpen = async (): Promise<string | undefined> => {
    if (!createdId.current) {
      const { id, open, error } = await createProject(toBriefInput(state));
      if (!id) return error;
      createdId.current = id;
      screen.current = open ?? null;
    }
    const address = `/projets/${createdId.current}`;
    if (!plan) {
      router.push(screen.current ? `${address}?${screen.current}=1` : address);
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
  const site = useMemo(() => siteOf(state), [state]);
  const [showsLand, setShowsLand] = useState(false);
  const hasLand = Object.entries(state.land).some(([key, value]) => key !== "parking" && value !== "") || Object.values(state.rules).some((v) => v !== "");

  const setText = (key: TextKey) => (event: { target: { value: string } }) =>
    setState((s) => ({ ...s, [key]: event.target.value }));
  const setTypology = (key: "mix" | "areas", typology: Typology, value: string) =>
    setState((s) => {
      const field = key === "mix" && s.toStudy ? "shares" : key;
      return { ...s, [field]: { ...s[field], [typology]: value } };
    });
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

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    setServerError(undefined);
    const [firstError] = Object.keys(validateBrief(state));
    if (firstError) {
      // Amène directement au premier champ à corriger.
      setShowsLand((shown) => shown || firstError.startsWith("land.") || firstError.startsWith("rules."));
      // Le terrain était peut-être replié : son champ n'existe qu'une fois affiché.
      requestAnimationFrame(() => document.getElementById(firstError === "mix" ? "mix.T1" : firstError)?.focus());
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
              hint="Collez ou écrivez vos consignes : l'application en tire les chiffres du projet, gratuitement et sans IA."
            >
              {(props) => (
                <TextArea
                  {...props}
                  rows={4}
                  value={state.brief}
                  onChange={setText("brief")}
                  placeholder="Exemple : résidence à Lille, terrain de 2 500 m². 10 T2 et 20 T3 en R+3. Hauteur maximale 12 m, 30 % d'espaces verts, 1 place par logement."
                />
              )}
            </Field>
            <div className="mt-3">
              <ReadingPanel brief={state.brief} plan={plan} onKeep={keepReading} />
            </div>
            <OtherRequirements state={state} setState={setState} />
          </div>
        </section>

        {landFirst && (
          <section className="space-y-5">
            <h2 className="font-display text-lg font-semibold">Terrain</h2>
            <LandFields state={state} errors={errors} onChange={setState} />
          </section>
        )}

        <section className="space-y-5">
          <h2 className="font-display text-lg font-semibold">Programme</h2>
          {(landFirst || state.toStudy || site) && (
            <fieldset className="grid gap-3 @md:grid-cols-2">
              <legend className="sr-only">Programme connu ou à déterminer</legend>
              {(
                [
                  [true, "À déterminer par l'étude", "L'application cherche jusqu'à trois implantations et crée un scénario pour chacune."],
                  [false, "Je connais le programme", "Vous donnez le nombre de logements ; l'étude restera possible ensuite."],
                ] as const
              ).map(([toStudy, title, text]) => (
                <label key={title} className={`flex cursor-pointer gap-3 rounded-xl border bg-surface px-4 py-3 ${state.toStudy === toStudy ? "border-navy ring-1 ring-navy" : "border-line-strong"}`}>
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
          )}
          <TypologyInputs state={state} errors={errors} onChange={setTypology} />
          {state.toStudy ? (
            <Assumptions state={state} setState={setState} />
          ) : (
            <Checkbox checked={state.keepsGoals} onChange={(keepsGoals) => setState((s) => ({ ...s, keepsGoals }))}>
              <span className="font-medium">Garder ces chiffres comme objectifs</span> : l&apos;application signalera chaque modification qui s&apos;en éloigne.
            </Checkbox>
          )}
        </section>

        {!landFirst && (
          <section>
            <button
              type="button"
              aria-expanded={showsLand || hasLand}
              disabled={hasLand}
              onClick={() => setShowsLand((v) => !v)}
              className="flex w-full items-center gap-2 text-left disabled:cursor-default"
            >
              <h2 className="font-display text-lg font-semibold">Terrain et règles</h2>
              <span className="text-sm text-ink-muted">(facultatif)</span>
              {!hasLand && <ChevronDown className={`ml-auto size-5 text-ink-soft transition-transform ${showsLand ? "rotate-180" : ""}`} aria-hidden />}
            </button>
            {showsLand || hasLand ? (
              <div className="mt-4">
                <LandFields state={state} errors={errors} onChange={setState} />
              </div>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">Parcelle, hauteur maximale, retraits, espaces verts, stationnement : ils placeront le bâtiment et encadreront les modifications.</p>
            )}
          </section>
        )}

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
          {state.toStudy ? (
            site ? (
              <PlotPreview site={site} height={190} />
            ) : (
              <p className="grid h-36 place-items-center text-center text-sm text-ink-muted">Indiquez la surface du terrain pour voir la parcelle.</p>
            )
          ) : program?.site ? (
            <SiteThumbnail program={program} height={190} />
          ) : program ? (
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
          {state.toStudy ? (
            <p className="text-sm text-ink-soft">
              À la création, l&apos;application calcule ce qui tient sur le terrain, puis ouvre la comparaison des scénarios. Tout restera modifiable.
            </p>
          ) : (
            <Summary program={program} />
          )}
          {serverError && <Notice tone="error">{serverError}</Notice>}
          {submitted && Object.keys(errors).length > 0 && (
            <Notice tone="error">Certaines informations sont à corriger dans le formulaire.</Notice>
          )}
          {progress !== null && <UploadProgress label="Envoi du plan" progress={progress} />}
          <Button type="submit" className="w-full" disabled={pending}>
            {isCreated ? "Renvoyer le plan" : pending ? (state.toStudy ? "Recherche des implantations…" : "Création…") : state.toStudy ? "Étudier le terrain et créer le projet" : "Créer le projet"}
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

/** Les consignes lues dans un texte qui n'ont pas de case dans le formulaire. */
function OtherRequirements({ state, setState }: { state: BriefFormState; setState: Dispatch<SetStateAction<BriefFormState>> }) {
  const others = otherRequirements(state);
  if (others.length === 0) return null;
  return (
    <div className="mt-4">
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
      {program && (program.site || program.requirements.length > 0) && <Gaps program={program} />}
      {metrics &&
        checkProgram(metrics).map((warning) => (
          <Notice key={warning.message} tone="warning">
            {warning.message}
          </Notice>
        ))}
    </>
  );
}

/** Les consignes que le programme de départ ne respecte pas : mieux vaut le savoir avant de créer le projet. */
function Gaps({ program }: { program: Program }) {
  const broken = checkRequirements(measureProgram(program)).filter((c) => c.state === "broken");
  // Ce qui dépend de l'implantation se règle à la création : le bâtiment n'est encore posé que provisoirement.
  const settled = broken.filter(({ requirement }) => requirement.id !== "inside" && !subjectInfo(requirement.subject).site);
  return (
    <>
      {settled.length > 0 && (
        <ul aria-label="Consignes non respectées" className="space-y-2">
          {settled.map((check) => (
            <CheckLine key={check.requirement.id} check={check} />
          ))}
        </ul>
      )}
      {broken.length > settled.length && (
        <p className="text-xs text-ink-soft">Emplacement provisoire : à la création, l&apos;application cherche où poser ces logements pour respecter vos consignes.</p>
      )}
      {broken.length === 0 && <p className="text-sm font-semibold text-good">Consignes respectées</p>}
    </>
  );
}
