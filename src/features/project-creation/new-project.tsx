"use client";

import { clsx } from "clsx";
import { Box, FileText, FileUp, LandPlot } from "lucide-react";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { readPlan } from "../documents/library";
import { PlanDropZone, PlanPicker } from "../documents/plan-picker";
import { PlanViewer } from "../documents/plan-viewer";
import { BriefForm, type PendingPlan } from "./brief-form";
import { INITIAL_BRIEF } from "./brief-form-state";

const STARTS = [
  { id: "brief", icon: FileText, title: "Partir d'un brief", text: "Description et chiffres clés" },
  { id: "land", icon: LandPlot, title: "Partir d'un terrain", text: "Que peut-on y construire ?" },
  { id: "plan", icon: FileUp, title: "Importer un plan", text: "PDF ou image, à côté du formulaire" },
] as const;

/** Création d'un projet : le point de départ, puis le formulaire. */
export function NewProject() {
  const [start, setStart] = useState<(typeof STARTS)[number]["id"]>("brief");
  const [state, setState] = useState(INITIAL_BRIEF);
  const [plan, setPlan] = useState<PendingPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const showsPlan = start === "plan";

  const choose = async ([file]: File[]) => {
    const result = await readPlan(file).catch(() => ({ ok: false as const, message: "Ce fichier n'a pas pu être lu." }));
    setError(result.ok ? null : result.message);
    if (result.ok) setPlan({ document: result.document, file });
  };

  return (
    <>
      <ul className="mt-6 mb-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Point de départ">
        {STARTS.map(({ id, icon: Icon, title, text }) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={start === id}
              onClick={() => {
                setStart(id);
                setState((s) => ({ ...s, toStudy: id === "land" }));
              }}
              className={clsx(
                "flex h-full w-full items-center gap-3 rounded-xl border bg-surface px-4 py-3.5 text-left transition-colors",
                start === id ? "border-navy ring-1 ring-navy" : "border-line-strong hover:border-navy",
              )}
            >
              <Icon className="size-5 shrink-0 text-navy" aria-hidden />
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="block text-xs text-ink-muted">{text}</span>
              </span>
            </button>
          </li>
        ))}
        <li className="flex items-center gap-3 rounded-xl border border-dashed border-line-strong px-4 py-3.5 text-ink-muted">
          <Box className="size-5 shrink-0" aria-hidden />
          <div>
            <p className="text-sm font-semibold">Importer un fichier BIM</p>
            <p className="text-xs">Format IFC · pas encore disponible</p>
          </div>
        </li>
      </ul>

      {/* Le formulaire reste le même : changer de point de départ n'efface pas la saisie. */}
      <div className={clsx("grid items-start gap-8", showsPlan && "lg:grid-cols-[minmax(0,1fr)_24rem]")}>
        {showsPlan && (
          <section aria-label="Plan à importer" className="space-y-4 lg:sticky lg:top-6">
            {error && <Notice tone="error">{error}</Notice>}
            <PlanDropZone
              onFiles={(files) => void choose(files)}
              className={clsx(
                "overflow-hidden rounded-xl border border-line-strong",
                plan ? "h-[60dvh] lg:h-[calc(100dvh-10rem)]" : "grid min-h-72 place-items-center border-dashed bg-surface p-8",
              )}
            >
              {plan ? (
                <PendingPlanViewer key={plan.document.id} plan={plan} />
              ) : (
                <div className="max-w-xs text-center">
                  <p className="mb-4 text-sm text-ink-soft">Glissez un plan ici, ou choisissez un fichier.</p>
                  <PlanPicker label="Choisir un plan" onFiles={(files) => void choose(files)} />
                </div>
              )}
            </PlanDropZone>
            {plan && (
              <div className="flex items-center gap-3">
                <p className="min-w-0 flex-1 truncate text-sm font-medium">{plan.document.name}</p>
                <Button variant="secondary" onClick={() => setPlan(null)}>
                  Changer de plan
                </Button>
              </div>
            )}
            <Notice>
              Le dessin est affiché, jamais mesuré. Si le PDF contient du texte (notice, règlement, cahier des charges), « Lire le texte du PDF » en
              tire les consignes, que vous validez une par une.
            </Notice>
          </section>
        )}
        {/* `@container` : le formulaire s'adapte à la place que le plan lui laisse. */}
        <div className="@container">
          <BriefForm state={state} setState={setState} plan={showsPlan ? plan : null} landFirst={start === "land"} />
        </div>
      </div>
    </>
  );
}

/** Le fichier est encore sur l'ordinateur de l'utilisateur : rien n'est envoyé avant la création. */
function PendingPlanViewer({ plan: { document, file } }: { plan: PendingPlan }) {
  const load = useCallback(async () => file, [file]);
  return <PlanViewer name={document.name} format={document.format} load={load} />;
}
