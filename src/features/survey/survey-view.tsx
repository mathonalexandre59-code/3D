"use client";

import { clsx } from "clsx";
import { ArrowRight, Check, Eraser, RotateCcw, Scissors, Trash2, Undo2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { MetersInput } from "@/components/ui/meters-input";
import type { PlacedUnit } from "@/domain/building";
import type { ProjectDocument } from "@/domain/documents";
import {
  measuredArea,
  openingRange,
  removeOpening,
  setOpeningHeights,
  setOpeningKind,
  setOutline,
  stretchOpening,
  SURVEY_LIMITS,
  type Surveyed,
  type SurveyOpening,
} from "@/domain/interior";
import { floorLabel, formatArea, formatNumber, plural, TYPOLOGIES, type Typology } from "@/domain/program";
import { PlanViewer } from "../documents/plan-viewer";
import type { Documents } from "../documents/use-documents";
import { usePlanLoader } from "../documents/use-plan-loader";
import { Action } from "../interior/action";
import { OPENING_LABELS, SurveySheet } from "./survey-sheet";
import { canReach, frameOf, hasEntrance, MAX_METERS, MIN_METERS, type OpenSurvey, type SurveyStep } from "./use-survey";

const STEPS: [SurveyStep, string][] = [
  ["scale", "Échelle"],
  ["outline", "Contour"],
  ["openings", "Ouvertures"],
  ["unit", "Logement"],
];

export interface SurveyViewProps {
  survey: OpenSurvey;
  document: ProjectDocument;
  documents: Documents;
  units: readonly PlacedUnit[];
  /** Les logements qui ont déjà un plan enregistré. */
  arrangedUnitIds: ReadonlySet<string>;
  /** Le logement choisi dans la maquette, s'il y en a un. */
  suggestedUnitId: string | null;
  /** Referme le calque. Le tracé reste en mémoire. */
  onClose: () => void;
  onDone: (plan: Surveyed, unitId: string, typology: Typology) => void;
}

/** Redessiner un logement par-dessus un plan importé, comme sur un calque. */
export function SurveyView({ survey, document, documents, units, arrangedUnitIds, suggestedUnitId, onClose, onDone }: SurveyViewProps) {
  const { draft, undo, cancelPoint } = survey;
  const { step, trace, unitId } = draft;
  const load = usePlanLoader(document, documents);
  const revised = units.find((u) => u.unitId === unitId);
  const steps = unitId ? STEPS.slice(0, 3) : STEPS;
  const selected = trace.plan?.survey.openings.find((o) => o.id === draft.openingId);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (isTyping || window.document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") return cancelPoint();
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") {
        event.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, cancelPoint]);

  return (
    <section aria-label="Redessiner un logement" className="flex h-full flex-col bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2 pr-2 pl-5">
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-semibold" title={document.name}>
          {revised ? `Relevé du ${revised.label}` : "Redessiner un logement"}
          <span className="ml-2 hidden text-sm font-medium text-ink-muted xl:inline">{document.name}</span>
        </h2>
        <ol aria-label="Étapes" className="order-last flex w-full gap-1 md:order-none md:w-auto">
          {steps.map(([id, label], i) => {
            const isCurrent = id === step;
            return (
              <li key={id} className="flex-1 md:flex-none">
                <button
                  type="button"
                  aria-current={isCurrent ? "step" : undefined}
                  disabled={!canReach(draft, id)}
                  onClick={() => survey.goTo(id)}
                  className={clsx(
                    "flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors sm:text-sm",
                    isCurrent ? "bg-navy text-white" : "text-ink-soft enabled:hover:bg-tint enabled:hover:text-navy disabled:opacity-45",
                  )}
                >
                  <span className="tabular-nums">{i + 1}.</span>
                  {label}
                </button>
              </li>
            );
          })}
        </ol>
        <div className="flex items-center">
          <IconButton label="Annuler le dernier tracé (Ctrl+Z)" icon={Undo2} disabled={draft.past.length === 0 && !draft.pending} onClick={undo} />
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold whitespace-nowrap text-navy transition-colors hover:bg-tint"
          >
            <X className="size-4" aria-hidden />
            Fermer
          </button>
        </div>
      </header>

      {/* Hauteur réservée d'avance : le plan ne bouge pas entre deux clics quand la consigne change. */}
      <div className="flex min-h-[12.625rem] flex-wrap items-center gap-x-5 gap-y-3 border-b border-line bg-tint/40 px-5 py-3 sm:min-h-[9.625rem] xl:min-h-[5.25rem]">
        {step === "scale" && <ScaleStep survey={survey} />}
        {step === "outline" && <OutlineStep survey={survey} />}
        {step === "openings" && <OpeningsStep survey={survey} onDone={revised ? (plan) => onDone(plan, revised.unitId, revised.typology) : null} />}
        {step === "unit" && trace.plan && (
          <UnitStep plan={trace.plan} units={units} arrangedUnitIds={arrangedUnitIds} suggestedUnitId={suggestedUnitId} onDone={onDone} />
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        <PlanViewer
          key={document.id}
          name={document.name}
          format={document.format}
          load={load}
          sheet={draft.sheet}
          onSheet={survey.setSheet}
          tracing={{
            locked: trace.a || trace.plan ? "Effacez le tracé pour changer de page ou la tourner." : null,
            onPoint: survey.click,
            draw: (stage) => <SurveySheet survey={survey} stage={stage} />,
          }}
        />
        {/* Par-dessus le plan, et non au-dessus : la page ne bouge pas sous le pointeur. */}
        <div className="pointer-events-none absolute top-3 left-3 flex max-w-[min(19rem,calc(100%-1.5rem))] flex-col gap-2">
          {draft.message && (
            <p role="alert" className="pointer-events-auto rounded-xl border border-danger/30 bg-danger-tint px-3.5 py-2.5 text-sm font-medium text-danger shadow-float">
              {draft.message}
            </p>
          )}
          {step === "openings" && trace.plan && selected && <OpeningCard key={selected.id} survey={survey} plan={trace.plan} opening={selected} />}
        </div>
      </div>
    </section>
  );
}

/** Ce qu'il faut faire maintenant. Annoncé aux lecteurs d'écran à chaque étape. */
const Guide = ({ children, detail }: { children: ReactNode; detail?: ReactNode }) => (
  <div role="status" className="min-w-56 flex-1 basis-72">
    <p className="text-sm font-semibold">{children}</p>
    {detail && <p className="mt-0.5 text-xs text-ink-soft">{detail}</p>}
  </div>
);
const Next = ({ children = "Continuer", ...props }: { children?: ReactNode; disabled?: boolean; onClick: () => void }) => (
  <Button className="ml-auto h-9 px-3" {...props}>
    {children}
    <ArrowRight className="size-4" aria-hidden />
  </Button>
);

function ScaleStep({ survey }: { survey: OpenSurvey }) {
  const { draft } = survey;
  const { mode, pending, trace } = draft;
  const { a, b, meters, angle, plan } = trace;
  if (mode === "straighten") {
    return (
      <>
        <Guide detail="Le contour suivra l'inclinaison de ce mur. Le fichier n'est pas modifié.">
          {pending ? "Cliquez plus loin sur le même mur." : "Choisissez un long mur, et cliquez sur un premier point de ce mur."}
        </Guide>
        <Action icon={X} onClick={() => survey.setMode("scale")}>
          Ne pas redresser
        </Action>
      </>
    );
  }
  return (
    <>
      <Guide
        detail={
          !a
            ? "Prenez la cote la plus longue que vous connaissez. Zoomez avec la molette pour viser juste ; faites glisser le plan pour vous déplacer."
            : b
              ? "Les deux points se font glisser. Toutes les dimensions du logement viendront de cette longueur."
              : "Les deux points n'ont pas besoin d'être dans le logement."
        }
      >
        {!a ? "Cliquez sur une extrémité d'une longueur que vous connaissez." : !b ? "Cliquez sur l'autre extrémité." : "Quelle est la longueur réelle entre ces deux points ?"}
      </Guide>
      {a && b && (
        <MetersInput label="Longueur réelle" value={meters} min={MIN_METERS} max={MAX_METERS} placeholder="8,40" autoFocus={meters === null} onChange={(value) => survey.change({ meters: value })} />
      )}
      <div className="flex flex-wrap gap-2">
        {angle === 0 ? (
          <Action icon={RotateCcw} onClick={() => survey.setMode("straighten")}>
            Le plan est de travers ?
          </Action>
        ) : (
          <Action icon={X} onClick={() => survey.change({ angle: 0 })}>
            Redressé de {formatNumber(Math.abs(angle))}° : annuler
          </Action>
        )}
        {(a || plan) && !draft.unitId && (
          <Action icon={Eraser} onClick={survey.clear}>
            Tout effacer
          </Action>
        )}
      </div>
      <Next disabled={frameOf(draft) === null} onClick={() => survey.goTo("outline")} />
    </>
  );
}

function OutlineStep({ survey }: { survey: OpenSurvey }) {
  const { mode, pending, trace } = survey.draft;
  const { plan } = trace;
  if (!plan) {
    return (
      <Guide detail="Restez du côté intérieur des murs extérieurs. Un coin qui manque se retire ensuite.">
        {pending ? "Cliquez sur le coin opposé." : "Cliquez sur un coin du logement, puis sur le coin opposé."}
      </Guide>
    );
  }
  if (mode === "void") {
    return (
      <>
        <Guide detail="Palier, gaine commune, loggia ou partie du voisin : tout ce qui n'est pas dans le logement.">
          {pending ? "Cliquez sur le coin opposé de la partie à retirer." : "Cliquez sur un coin de la partie à retirer."}
        </Guide>
        <Action icon={X} onClick={() => survey.setMode("outline")}>
          Ne rien retirer
        </Action>
      </>
    );
  }
  const resize = (size: { width?: number; depth?: number }) => {
    const next = setOutline(plan, { x0: 0, y0: 0, x1: size.width ?? plan.width, y1: size.depth ?? plan.depth });
    if (next) survey.change({ plan: next });
  };
  const { min, max } = SURVEY_LIMITS;
  return (
    <>
      <Guide detail="Faites glisser les côtés et les coins. Comparez les dimensions et la surface avec celles écrites sur le plan.">Ajustez le contour, du côté intérieur des murs.</Guide>
      <div className="flex gap-3">
        <MetersInput label="Largeur" value={plan.width} min={min} max={max} onChange={(width) => resize({ width })} />
        <MetersInput label="Profondeur" value={plan.depth} min={min} max={max} onChange={(depth) => resize({ depth })} />
        <Measure label="Surface">{formatArea(Math.round(measuredArea(plan) * 10) / 10)}</Measure>
      </div>
      <Action icon={Scissors} onClick={() => survey.setMode("void")}>
        Retirer une partie
      </Action>
      <Next onClick={() => survey.goTo("openings")} />
    </>
  );
}

const Measure = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="text-xs font-medium text-ink-soft">
    {label}
    <p className="mt-1 flex h-9 items-center text-sm font-semibold whitespace-nowrap text-ink tabular-nums">{children}</p>
  </div>
);

const KINDS = ["entrance", "window", "french"] as const;

function OpeningsStep({ survey, onDone }: { survey: OpenSurvey; onDone: ((plan: Surveyed) => void) | null }) {
  const { mode, pending, trace } = survey.draft;
  const plan = trace.plan!;
  const { openings } = plan.survey;
  const windows = openings.filter((o) => o.kind !== "entrance").length;
  const ready = hasEntrance(plan);
  const name = { entrance: "la porte d'entrée", window: "une fenêtre", french: "une porte-fenêtre" }[mode as (typeof KINDS)[number]];
  return (
    <>
      <Guide
        detail={
          ready
            ? `${plural(windows, "fenêtre")} et la porte d'entrée. Une ouverture se choisit d'un clic, puis se fait glisser.`
            : "Le logement a besoin d'une porte d'entrée. Les portes intérieures se placent ensuite, avec les cloisons."
        }
      >
        {pending ? "Cliquez sur l'autre bord." : `Cliquez sur les deux bords de ${name}, le long du contour bleu.`}
      </Guide>
      <div role="group" aria-label="Ouverture à placer" className="flex rounded-lg border border-line bg-surface p-0.5">
        {KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={mode === kind}
            onClick={() => survey.setMode(kind)}
            className={clsx("flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap", mode === kind ? "bg-navy text-white" : "text-ink-soft hover:bg-canvas")}
          >
            {kind === "entrance" && ready && <Check className="size-3.5" aria-hidden />}
            {OPENING_LABELS[kind]}
          </button>
        ))}
      </div>
      {onDone ? (
        <Next disabled={!ready} onClick={() => onDone(plan)}>
          Revenir au logement
        </Next>
      ) : (
        <Next disabled={!ready} onClick={() => survey.goTo("unit")} />
      )}
    </>
  );
}

/** L'ouverture choisie : ses dimensions, son type, et de quoi la retirer. */
function OpeningCard({ survey, plan, opening: o }: { survey: OpenSurvey; plan: Surveyed; opening: SurveyOpening }) {
  const [isOpen, setOpen] = useState(() => window.matchMedia("(min-width: 640px)").matches);
  const range = openingRange(plan, o.id);
  const resize = (width: number) => survey.change({ plan: stretchOpening(plan, o.id, "to", o.at - o.width / 2 + width) });
  const isWindow = o.kind !== "entrance";
  const field = "[&>input]:w-20";
  return (
    // Repliée d'avance sur un téléphone, où elle cacherait le plan.
    <details
      aria-label={`${OPENING_LABELS[o.kind]} choisie`}
      open={isOpen}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="pointer-events-auto rounded-xl border border-line bg-surface/95 px-3.5 shadow-float"
    >
      <summary className="cursor-pointer py-3 text-sm font-semibold">
        {OPENING_LABELS[o.kind]} · <span className="tabular-nums">{formatNumber(o.width)} m</span>
      </summary>
      <div className="pb-3.5">
        <div className="flex flex-wrap gap-2">
          <MetersInput label="Largeur" className={field} value={o.width} min={0.3} max={range ? range[1] - range[0] : 20} onChange={resize} />
          {isWindow && (
            <>
              <MetersInput label="Bas" className={field} value={o.bottom} min={0} max={2} onChange={(bottom) => survey.change({ plan: setOpeningHeights(plan, o.id, bottom, o.height) })} />
              <MetersInput label="Hauteur" className={field} value={o.height} min={0.3} max={3.5} onChange={(height) => survey.change({ plan: setOpeningHeights(plan, o.id, o.bottom, height) })} />
            </>
          )}
        </div>
        {isWindow && !o.heightGiven && <p className="mt-2 text-xs text-ink-muted">Un plan vu de dessus ne donne pas les hauteurs : celles-ci sont supposées. Corrigez-les si vous les connaissez.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {isWindow && (
            <Action icon={RotateCcw} onClick={() => survey.change({ plan: setOpeningKind(plan, o.id, o.kind === "window" ? "french" : "window") })}>
              {o.kind === "window" ? "En porte-fenêtre" : "En fenêtre"}
            </Action>
          )}
          <Action
            icon={Trash2}
            onClick={() => {
              survey.change({ plan: removeOpening(plan, o.id) });
              survey.selectOpening(null);
            }}
          >
            Supprimer
          </Action>
        </div>
      </div>
    </details>
  );
}

function UnitStep({
  plan,
  units,
  arrangedUnitIds,
  suggestedUnitId,
  onDone,
}: { plan: Surveyed } & Pick<SurveyViewProps, "units" | "arrangedUnitIds" | "suggestedUnitId" | "onDone">) {
  const [unitId, setUnitId] = useState(units.some((u) => u.unitId === suggestedUnitId) ? suggestedUnitId! : units[0].unitId);
  const [chosen, setTypology] = useState<Typology | null>(null);
  const unit = units.find((u) => u.unitId === unitId)!;
  const typology = chosen ?? unit.typology;
  const floors = [...new Set(units.map((u) => u.floor))];
  const select = "mt-1 block h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm text-ink";
  return (
    <>
      <Guide
        detail={
          arrangedUnitIds.has(unitId)
            ? "Ce logement a déjà un aménagement : il sera remplacé quand vous enregistrerez."
            : "Vous tracerez ensuite les cloisons par-dessus le plan. Rien n'est enregistré avant votre accord."
        }
      >
        À quel logement du projet ce plan correspond-il ?
      </Guide>
      <div className="flex flex-wrap gap-3">
        <label className="text-xs font-medium text-ink-soft">
          Logement
          <select value={unitId} onChange={(event) => setUnitId(event.target.value)} className={select}>
            {floors.map((floor) => (
              <optgroup key={floor} label={floorLabel(floor)}>
                {units
                  .filter((u) => u.floor === floor)
                  .map((u) => (
                    <option key={u.unitId} value={u.unitId}>
                      {u.label} · {u.typology} · {formatArea(u.area)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-ink-soft">
          Type
          <select value={typology} onChange={(event) => setTypology(event.target.value as Typology)} className={select}>
            {TYPOLOGIES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <Measure label="Surface">
          {formatArea(unit.area)} → {formatArea(measuredArea(plan))}
        </Measure>
      </div>
      <Next onClick={() => onDone(plan, unitId, typology)}>Tracer les cloisons</Next>
    </>
  );
}

function IconButton({ label, icon: Icon, disabled, onClick }: { label: string; icon: typeof X; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-ink-soft transition-colors enabled:hover:bg-tint enabled:hover:text-navy disabled:opacity-35"
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}
