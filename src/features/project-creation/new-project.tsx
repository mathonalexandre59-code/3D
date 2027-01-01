"use client";

import { clsx } from "clsx";
import { ArrowLeft, Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { FullScreen } from "@/components/ui/full-screen";
import { Notice } from "@/components/ui/notice";
import type { NewDocument } from "@/domain/documents";
import { createProject } from "@/server/projects/actions";
import { readPlan, remoteLibrary } from "../documents/library";
import { PlanDropZone, PlanPicker, UploadProgress } from "../documents/plan-picker";
import { PlanViewer } from "../documents/plan-viewer";
import { INITIAL_BRIEF, givenRequirements, hasLand, previewProgram, siteOf, toBriefInput, totalUnits, validateBrief, withParcel, withRequirements } from "./brief-form-state";
import { ParcelPicker } from "../land/parcel-picker";
import { RegulationView } from "../land/regulation-view";
import { LandFields } from "./land-fields";
import { ProgramPreview } from "./program-preview";
import { ProgramStep } from "./program-step";
import { ProjectStep } from "./project-step";

/** Un plan choisi avant la création du projet, à y joindre ensuite. */
export interface PendingPlan {
  document: NewDocument;
  file: File;
}

const STEPS = [
  { id: "project", label: "Projet", title: "Votre projet", lead: "Un nom et une ville suffisent pour commencer." },
  { id: "land", label: "Terrain", title: "Le terrain et ses règles", lead: "Une adresse suffit. Vous pouvez aussi passer cette étape." },
  { id: "program", label: "Programme", title: "Le programme", lead: "Les logements à construire. Tout restera modifiable." },
] as const;

/** L'étape où se trouve un champ, pour y ramener l'utilisateur en cas d'erreur. */
const stepOf = (field: string) => (["name", "city", "brief"].includes(field) ? 0 : field.startsWith("land.") || (field.startsWith("rules.") && field !== "rules.units") ? 1 : 2);

/** La création d'un projet, en trois étapes. On revient en arrière sans rien perdre. */
export function NewProject() {
  const router = useRouter();
  const [state, setState] = useState(INITIAL_BRIEF);
  const [step, setStep] = useState(0);
  /** Les étapes déjà validées une fois : leurs erreurs s'affichent au fil de la saisie. */
  const [checked, setChecked] = useState(-1);
  const [plan, setPlan] = useState<PendingPlan | null>(null);
  /** Le brief et les documents : la rubrique s'ouvre à la demande, ou dès qu'un fichier est déposé. */
  const [showsSources, setShowsSources] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const [progress, setProgress] = useState<number | null>(null);
  /** Projet déjà créé, mais dont le plan n'est pas arrivé : un nouvel essai ne le recrée pas. */
  const createdId = useRef<string>(null);
  const screen = useRef<string>(null);
  const [isCreated, setIsCreated] = useState(false);
  /** La carte du cadastre ou le règlement, sur tout l'écran. */
  const [overlay, setOverlay] = useState<"map" | "rules" | null>(null);

  const allErrors = useMemo(() => validateBrief(state), [state]);
  const errors = Object.fromEntries(Object.entries(allErrors).filter(([field]) => stepOf(field) <= checked));
  const site = useMemo(() => siteOf(state), [state]);
  const program = useMemo(() => previewProgram(state), [state]);
  const { id, title, lead } = STEPS[step];
  const isLast = step === STEPS.length - 1;

  const heading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const choosePlan = async ([file]: File[]) => {
    const result = await readPlan(file).catch(() => ({ ok: false as const, message: "Ce fichier n'a pas pu être lu." }));
    setPlanError(result.ok ? null : result.message);
    setShowsSources(true);
    if (result.ok) setPlan({ document: result.document, file });
  };

  /** Va à une étape, si les précédentes n'ont rien à corriger. Sinon, montre la première erreur. */
  const goTo = (next: number) => {
    const wrong = Object.keys(allErrors).filter((field) => stepOf(field) < next).sort((a, b) => stepOf(a) - stepOf(b))[0];
    if (next > step && wrong) return showError(wrong);
    setChecked((c) => Math.max(c, next - 1));
    // Un terrain sans nombre de logements : c'est à l'étude de trouver le programme. Sans terrain, rien à étudier.
    if (next === 2) setState((s) => ({ ...s, toStudy: siteOf(s) !== null && (s.toStudy || totalUnits(s) === 0) }));
    setStep(next);
  };
  const showError = (field: string) => {
    const at = stepOf(field);
    setChecked((c) => Math.max(c, at));
    setStep(at);
    if (field === "brief") setShowsSources(true);
    // Le champ n'existe qu'une fois son étape affichée.
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(field === "mix" ? "mix.T1" : field)?.focus()));
  };

  /** Renvoie un message en cas d'échec. */
  const createAndOpen = async (): Promise<string | undefined> => {
    if (!createdId.current) {
      const { id, open, error } = await createProject(toBriefInput(state));
      if (!id) return error;
      createdId.current = id;
      screen.current = open ?? null;
    }
    const address = `/projets/${createdId.current}`;
    // « Précédent » ramène à la liste des projets, et non à un formulaire déjà envoyé.
    if (!plan) {
      router.replace(screen.current ? `${address}?ecran=${screen.current}` : address);
      return;
    }
    const result = await remoteLibrary(createdId.current)
      .add(plan.document, plan.file, { onProgress: setProgress, signal: new AbortController().signal })
      .catch(() => ({ status: "error" as const, message: "La connexion a échoué pendant l'envoi." }))
      .finally(() => setProgress(null));
    if (result.status === "saved") {
      router.replace(`${address}?plan=${plan.document.id}`);
      return;
    }
    setIsCreated(true);
    return `Le projet est créé, mais le plan n'a pas été enregistré. ${result.message}`;
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!isLast) return goTo(step + 1);
    setChecked(STEPS.length);
    setServerError(undefined);
    const [first] = Object.keys(allErrors).sort((a, b) => stepOf(a) - stepOf(b));
    if (first) return showError(first);
    startTransition(async () => {
      setServerError(await createAndOpen().catch(() => "La connexion a échoué. Vérifiez votre réseau, puis réessayez."));
    });
  };

  return (
    <PlanDropZone disabled={plan !== null || pending} onFiles={(files) => void choosePlan(files)}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Nouveau projet</h1>
        <ol aria-label="Étapes" className="flex items-center gap-1 text-sm sm:gap-2">
          {STEPS.map(({ id, label }, i) => (
            <li key={id} className="flex items-center gap-1 sm:gap-2">
              {i > 0 && <span className="h-px w-3 bg-line-strong sm:w-8" aria-hidden />}
              <button
                type="button"
                aria-current={i === step ? "step" : undefined}
                disabled={pending || isCreated}
                onClick={() => i !== step && goTo(i)}
                className={clsx("flex items-center gap-2 rounded-lg px-1.5 py-1 font-semibold transition-colors sm:px-2", i === step ? "text-navy" : "text-ink-muted hover:text-ink")}
              >
                <span className={clsx("grid size-6 place-items-center rounded-full text-xs tabular-nums", i === step ? "bg-navy text-white" : i <= checked ? "bg-tint text-navy" : "border border-line-strong")}>
                  {i < step && i <= checked ? <Check className="size-3.5" aria-hidden /> : i + 1}
                </span>
                {label}
              </button>
            </li>
          ))}
        </ol>
      </div>

      <form
        onSubmit={submit}
        noValidate
        aria-label={title}
        className={clsx("mt-8 grid items-start gap-x-10 gap-y-6 lg:grid-rows-[auto_1fr]", plan ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]" : "lg:grid-cols-[minmax(0,1fr)_22rem]")}
      >
        {/* `@container` : les champs s'adaptent à la place que le plan leur laisse. */}
        <div className="@container max-w-2xl min-w-0">
          <h2 ref={heading} tabIndex={-1} className="font-display text-xl font-semibold outline-none">
            {title}
          </h2>
          <p className="mt-1 mb-7 text-sm text-ink-soft">{lead}</p>

          {id === "project" && (
            <ProjectStep state={state} errors={errors} plan={plan} setState={setState} showsSources={showsSources} onShowSources={setShowsSources}>
              {!plan && (
                <section aria-label="Plan à importer" className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-dashed border-line-strong p-4">
                  <div className="min-w-52 flex-1 text-sm">
                    <p className="font-medium">Plan, règlement ou cahier des charges</p>
                    <p className="text-xs text-ink-muted">Glissez-le ici. PDF ou image ; le format BIM (IFC) n&apos;est pas encore disponible.</p>
                  </div>
                  <PlanPicker label="Choisir un fichier" hint={null} onFiles={(files) => void choosePlan(files)} />
                </section>
              )}
              {planError && <Notice tone="error">{planError}</Notice>}
            </ProjectStep>
          )}
          {id === "land" && <LandFields state={state} errors={errors} onChange={setState} onOpenMap={() => setOverlay("map")} onOpenRules={() => setOverlay("rules")} />}
          {id === "program" && <ProgramStep state={state} errors={errors} hasSite={site !== null} setState={setState} />}

        </div>

        <div className="max-w-2xl min-w-0 space-y-5 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {plan && (
            <section aria-label="Plan à importer">
              <div className="h-[22rem] overflow-hidden rounded-xl border border-line lg:h-[26rem]">
                <PendingPlanViewer key={plan.document.id} plan={plan} />
              </div>
              <div className="mt-2 flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{plan.document.name}</span>
                <button type="button" aria-label="Retirer ce plan" title="Retirer ce plan" disabled={pending || isCreated} onClick={() => setPlan(null)} className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-surface hover:text-ink">
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <p className="text-xs text-ink-muted">Le dessin est affiché, jamais mesuré. Il sera joint au projet.</p>
            </section>
          )}
          {/* L'aperçu n'apparaît que lorsqu'il y a quelque chose à voir. */}
          {(id === "program" || (id === "land" && site)) && <ProgramPreview state={state} site={site} program={program} step={id} />}
        </div>

        <div className="max-w-2xl min-w-0 space-y-5 lg:col-start-1">
          {serverError && (
            <Notice tone="error">
              {serverError}
            </Notice>
          )}
          {Object.keys(errors).some((field) => stepOf(field) === step) && (
            <Notice tone="error">
              Certaines informations sont à corriger.
            </Notice>
          )}
          {progress !== null && (
            <div>
              <UploadProgress label="Envoi du plan" progress={progress} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            {step > 0 && !isCreated && (
              <Button variant="quiet" className="-ml-3" disabled={pending} onClick={() => goTo(step - 1)}>
                <ArrowLeft className="size-4" aria-hidden />
                Retour
              </Button>
            )}
            {isCreated && !pending && (
              <Button variant="secondary" onClick={() => router.replace(`/projets/${createdId.current}`)}>
                Ouvrir le projet sans le plan
              </Button>
            )}
            {/* Sans terrain, l'action principale est de le trouver, pas de passer. */}
            <Button type="submit" variant={id === "land" && !hasLand(state) ? "secondary" : "primary"} className="ml-auto" disabled={pending}>
              {!isLast
                ? id === "land" && !hasLand(state)
                  ? "Passer cette étape"
                  : "Continuer"
                : isCreated
                  ? "Renvoyer le plan"
                  : pending
                    ? state.toStudy
                      ? "Recherche des implantations…"
                      : "Création…"
                    : state.toStudy
                      ? "Étudier le terrain et créer le projet"
                      : "Créer le projet"}
            </Button>
          </div>
        </div>
      </form>
      {overlay === "map" && (
        <FullScreen label="Choisir la parcelle" onClose={() => setOverlay(null)}>
          <ParcelPicker
            communeCode={state.communeCode}
            communeName={state.city || null}
            onClose={() => setOverlay(null)}
            onPick={({ facts }) => {
              setState((s) => withParcel(s, facts));
              setOverlay(null);
            }}
          />
        </FullScreen>
      )}
      {overlay === "rules" && (
        <FullScreen label="Règles du PLU" onClose={() => setOverlay(null)}>
          <RegulationView land={state.land.facts?.land ?? null} requirements={givenRequirements(state)} documents={null} onChange={(requirements) => setState((s) => withRequirements(s, requirements))} onClose={() => setOverlay(null)} />
        </FullScreen>
      )}
    </PlanDropZone>
  );
}

/** Le fichier est encore sur l'ordinateur de l'utilisateur : rien n'est envoyé avant la création. */
function PendingPlanViewer({ plan: { document, file } }: { plan: PendingPlan }) {
  const load = useCallback(async () => file, [file]);
  return <PlanViewer name={document.name} format={document.format} load={load} />;
}
