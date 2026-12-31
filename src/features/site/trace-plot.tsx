"use client";

import { clsx } from "clsx";
import { ArrowRight, Check, Eraser, FileText, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { MetersInput } from "@/components/ui/meters-input";
import { Notice } from "@/components/ui/notice";
import { Screen } from "@/components/ui/screen";
import type { DocumentFormat } from "@/domain/documents";
import { formatNumber } from "@/domain/program";
import { SITE_LIMITS, traceRatio, tracedPlot, type Site, type SitePoint, type TracedPlot } from "@/domain/site";
import { readPlan } from "../documents/library";
import { PlanPicker } from "../documents/plan-picker";
import { PlanViewer, type LoadPlan, type SheetChoice, type TracingStage } from "../documents/plan-viewer";
import type { Documents } from "../documents/use-documents";
import { Action } from "../interior/action";
import { Dot, Label, Line } from "../survey/survey-sheet";

interface PlanSource {
  key: string;
  name: string;
  format: DocumentFormat;
  load: LoadPlan;
}
type Step = "scale" | "outline" | "streets";
const STEPS: [Step, string][] = [
  ["scale", "Échelle"],
  ["outline", "Contour"],
  ["streets", "Rues"],
];
interface Trace {
  a: SitePoint | null;
  b: SitePoint | null;
  meters: number | null;
  points: SitePoint[];
  closed: boolean;
  streets: number[];
}
const EMPTY: Trace = { a: null, b: null, meters: null, points: [], closed: false, streets: [] };
const GREEN = "#3c6a43";
const length = (n: number) => `${formatNumber(Math.round(n * 10) / 10)} m`;

export type TracedLand = Pick<Site, "outline" | "assumedShape" | "streets" | "reference" | "north">;

/** Reprendre le terrain sur un plan de masse ou un plan de géomètre, comme sur un calque. */
export function TracePlot({ documents, onDone, onClose }: { documents: Documents; onDone: (land: TracedLand) => void; onClose: () => void }) {
  const [source, setSource] = useState<PlanSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (source) return <Tracing key={source.key} source={source} onDone={onDone} onClose={onClose} />;
  const choose = async ([file]: File[]) => {
    const plan = await readPlan(file);
    if (plan.ok) setSource({ key: plan.document.id, name: file.name, format: plan.document.format, load: async () => file });
    else setError(plan.message);
  };
  return (
    <Screen title="Tracer le terrain sur un plan" lead="Un plan de masse ou un plan de géomètre. Vous donnez une longueur connue, puis vous cliquez sur les coins du terrain." actions={<Button variant="secondary" onClick={onClose}>Fermer</Button>}>
      <div className="max-w-xl">
        {error && <Notice tone="error" className="mb-4">{error}</Notice>}
        {documents.documents.length > 0 && (
          <ul aria-label="Plans du projet" className="mb-5 divide-y divide-line rounded-xl border border-line">
            {documents.documents.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium hover:bg-tint/60"
                  onClick={() => setSource({ key: d.id, name: d.name, format: d.format, load: (signal, onProgress) => documents.load(d, signal, onProgress) })}
                >
                  <FileText className="size-4 shrink-0 text-ink-muted" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{d.name}</span>
                  <ArrowRight className="size-4 text-ink-muted" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <PlanPicker label="Choisir un plan de cet ordinateur" isPrimary={documents.documents.length === 0} onFiles={(files) => void choose(files)} />
        <p className="mt-4 text-xs text-ink-muted">Le fichier reste sur votre ordinateur. L&apos;application n&apos;y lit aucune dimension : tout vient de votre échelle et de vos clics.</p>
      </div>
    </Screen>
  );
}

function Tracing({ source, onDone, onClose }: { source: PlanSource; onDone: (land: TracedLand) => void; onClose: () => void }) {
  const [step, setStep] = useState<Step>("scale");
  const [trace, setTrace] = useState(EMPTY);
  const [past, setPast] = useState<Trace[]>([]);
  const [sheet, setSheet] = useState<SheetChoice>({ page: 1, rotation: 0 });
  const [isNorthUp, setNorthUp] = useState(false);
  const { a, b, meters, points, closed, streets } = trace;
  const scale = useMemo(() => (a && b && meters ? { a, b, meters } : null), [a, b, meters]);
  const plot = useMemo(() => (scale && closed ? tracedPlot(points, streets, scale) : null), [scale, closed, points, streets]);

  const change = (next: Partial<Trace>) => {
    setPast((list) => [...list, trace].slice(-60));
    setTrace({ ...trace, ...next });
  };
  const undo = useCallback(() => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setTrace(last);
    // On ne reste pas sur une étape que le tracé ne permet plus.
    if (!last.closed) setStep((s) => (s === "streets" ? "outline" : s));
    if (!last.meters) setStep("scale");
  }, [past]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
      if (isTyping || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo]);

  const click = (at: SitePoint) => {
    if (step === "scale" && !a) change({ a: at });
    else if (step === "scale" && !b) change({ b: at });
    else if (step === "outline" && !closed && points.length < SITE_LIMITS.maxPoints) change({ points: [...points, at] });
  };
  const canReach = (next: Step) => next === "scale" || (scale !== null && (next === "outline" || (plot !== null && plot.problem === null)));
  const finish = (done: TracedPlot) =>
    onDone({ outline: done.outline, streets: done.streets, assumedShape: false, north: isNorthUp ? 0 : null, reference: `Tracé sur « ${source.name} »`.slice(0, 200) });

  return (
    <section aria-label="Tracer le terrain" className="flex h-full flex-col bg-surface">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-2 pr-2 pl-5">
        <h2 className="min-w-0 flex-1 truncate font-display text-base font-semibold" title={source.name}>
          Tracer le terrain
          <span className="ml-2 hidden text-sm font-medium text-ink-muted xl:inline">{source.name}</span>
        </h2>
        <ol aria-label="Étapes" className="order-last flex w-full gap-1 md:order-none md:w-auto">
          {STEPS.map(([id, label], i) => (
            <li key={id} className="flex-1 md:flex-none">
              <button
                type="button"
                aria-current={id === step ? "step" : undefined}
                disabled={!canReach(id)}
                onClick={() => setStep(id)}
                className={clsx(
                  "flex h-8 w-full items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors sm:text-sm",
                  id === step ? "bg-navy text-white" : "text-ink-soft enabled:hover:bg-tint enabled:hover:text-navy disabled:opacity-45",
                )}
              >
                <span className="tabular-nums">{i + 1}.</span>
                {label}
              </button>
            </li>
          ))}
        </ol>
        <div className="flex items-center">
          <button type="button" aria-label="Annuler le dernier tracé (Ctrl+Z)" title="Annuler le dernier tracé (Ctrl+Z)" disabled={past.length === 0} onClick={undo} className="grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-tint hover:text-navy disabled:opacity-40">
            <Undo2 className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={onClose} className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-navy hover:bg-tint">
            <X className="size-4" aria-hidden />
            Fermer
          </button>
        </div>
      </header>

      <div className="flex min-h-[5.25rem] flex-wrap items-center gap-x-5 gap-y-3 border-b border-line bg-tint/40 px-5 py-3">
        {step === "scale" && (
          <>
            <Guide detail={!a ? "Une cote écrite sur le plan, ou l'échelle graphique. Prenez la plus longue. Zoomez avec la molette pour viser juste." : "Toutes les dimensions du terrain viendront de cette longueur."}>
              {!a ? "Cliquez sur une extrémité d'une longueur que vous connaissez." : !b ? "Cliquez sur l'autre extrémité." : "Quelle est la longueur réelle entre ces deux points ?"}
            </Guide>
            {a && b && <MetersInput label="Longueur réelle" value={meters} min={1} max={1000} placeholder="25" autoFocus={meters === null} onChange={(value) => change({ meters: value })} />}
            {a && (
              <Action icon={Eraser} onClick={() => change({ a: null, b: null, meters: null })}>
                Recommencer
              </Action>
            )}
            <Next disabled={!scale} onClick={() => setStep("outline")}>
              Continuer
            </Next>
          </>
        )}
        {step === "outline" && (
          <>
            <Guide detail={closed ? "Faites glisser un coin pour le corriger." : points.length < 3 ? "Suivez la limite du terrain, dans l'ordre." : "Revenez sur le premier coin pour fermer le contour."}>
              {closed ? `Terrain de ${formatNumber(Math.round(plot?.area ?? 0))} m²` : points.length === 0 ? "Cliquez sur un premier coin du terrain." : "Cliquez sur le coin suivant."}
            </Guide>
            {points.length > 0 && (
              <Action icon={Eraser} onClick={() => change({ points: [], closed: false, streets: [] })}>
                Recommencer
              </Action>
            )}
            {closed ? (
              <Next disabled={plot?.problem !== null} onClick={() => setStep("streets")}>
                Continuer
              </Next>
            ) : (
              <Button variant="secondary" className="ml-auto h-9 px-3" disabled={points.length < 3} onClick={() => change({ closed: true })}>
                Fermer le contour
              </Button>
            )}
          </>
        )}
        {step === "streets" && plot && (
          <>
            <Guide detail="Les retraits sur rue et les accès en dépendent.">{streets.length === 0 ? "Cliquez sur chaque côté qui longe une rue." : streets.length === 1 ? "1 côté sur rue. Un autre ?" : `${streets.length} côtés sur rue.`}</Guide>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isNorthUp} onChange={(event) => setNorthUp(event.target.checked)} className="size-4 accent-navy" />
              Le nord est en haut de la page
            </label>
            <Button className="ml-auto h-9 px-3" disabled={streets.length === 0 || plot.problem !== null} onClick={() => finish(plot)}>
              <Check className="size-4" aria-hidden />
              Utiliser ce terrain
            </Button>
          </>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        <PlanViewer
          name={source.name}
          format={source.format}
          load={source.load}
          sheet={sheet}
          onSheet={setSheet}
          tracing={{
            locked: a || points.length > 0 ? "Effacez le tracé pour changer de page ou la tourner." : null,
            onPoint: click,
            draw: (stage) => (
              <TraceLayer
                trace={trace}
                step={step}
                ratio={scale ? traceRatio(scale) : null}
                stage={stage}
                onClosePlot={() => change({ closed: true })}
                onMove={(index, at, isFirst) => {
                  const next = { ...trace, points: points.map((p, i) => (i === index ? at : p)) };
                  if (isFirst) setPast((list) => [...list, trace].slice(-60));
                  setTrace(next);
                }}
                onStreet={(index) => change({ streets: streets.includes(index) ? streets.filter((i) => i !== index) : [...streets, index] })}
              />
            ),
          }}
        />
        {plot?.problem && (
          <p role="alert" className="absolute top-3 left-3 max-w-xs rounded-xl border border-danger/30 bg-danger-tint px-3.5 py-2.5 text-sm font-medium text-danger shadow-float">
            {plot.problem}
          </p>
        )}
      </div>
    </section>
  );
}

const Guide = ({ children, detail }: { children: ReactNode; detail: string }) => (
  <div role="status" className="min-w-56 flex-1 basis-72">
    <p className="text-sm font-semibold">{children}</p>
    <p className="mt-0.5 text-xs text-ink-soft">{detail}</p>
  </div>
);
const Next = (props: { children: ReactNode; disabled: boolean; onClick: () => void }) => (
  <Button className="ml-auto h-9 px-3" disabled={props.disabled} onClick={props.onClick}>
    {props.children}
    <ArrowRight className="size-4" aria-hidden />
  </Button>
);

function TraceLayer({ trace: { a, b, meters, points, closed, streets }, step, ratio, stage, onClosePlot, onMove, onStreet }: {
  trace: Trace;
  step: Step;
  ratio: number | null;
  stage: TracingStage;
  onClosePlot: () => void;
  onMove: (index: number, at: SitePoint, isFirst: boolean) => void;
  onStreet: (index: number) => void;
}) {
  const px = (n: number) => n / stage.scale;
  const { aim } = stage;
  const grip = useRef<{ index: number; moved: boolean } | null>(null);
  const middle = (p: SitePoint, q: SitePoint) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  const measured = (p: SitePoint, q: SitePoint) => (ratio === null ? "" : length(Math.hypot(q.x - p.x, q.y - p.y) * ratio));
  const sides = points.slice(0, closed ? points.length : -1).map((p, i) => ({ p, q: points[(i + 1) % points.length] }));
  const last = points.at(-1);
  const hold = (event: PointerEvent) => event.stopPropagation();
  return (
    <g>
      {step === "scale" && a && (
        <g pointerEvents="none">
          {(b ?? aim) && <Line a={a} b={(b ?? aim)!} px={px} dashed={!b} />}
          <Dot at={a} px={px} />
          {b && <Dot at={b} px={px} />}
          {b && meters && (
            <Label at={middle(a, b)} px={px}>
              {length(meters)}
            </Label>
          )}
        </g>
      )}
      {step !== "scale" && points.length > 0 && (
        <g>
          {closed && <path d={`M${points.map((p) => `${p.x} ${p.y}`).join("L")}Z`} fill={GREEN} fillOpacity={0.16} pointerEvents="none" />}
          {sides.map(({ p, q }, i) => {
            const isStreet = streets.includes(i);
            return (
              <g key={i}>
                <path d={`M${p.x} ${p.y}L${q.x} ${q.y}`} stroke="#fff" strokeOpacity={0.85} strokeWidth={px(6)} strokeLinecap="round" pointerEvents="none" />
                <path d={`M${p.x} ${p.y}L${q.x} ${q.y}`} stroke={isStreet ? "#1d5bbf" : GREEN} strokeWidth={px(isStreet ? 4.5 : 2.5)} strokeLinecap="round" pointerEvents="none" />
                {(step === "outline" || isStreet) && (
                  <Label at={middle(p, q)} px={px} color={isStreet ? "#1d5bbf" : GREEN}>
                    {isStreet ? `Rue, ${measured(p, q)}` : measured(p, q)}
                  </Label>
                )}
                {step === "streets" && (
                  <path
                    d={`M${p.x} ${p.y}L${q.x} ${q.y}`}
                    stroke="transparent"
                    strokeWidth={px(24)}
                    role="checkbox"
                    aria-checked={isStreet}
                    aria-label={`Côté ${i + 1}, ${measured(p, q)}, longe une rue`}
                    tabIndex={0}
                    className="cursor-pointer outline-none focus-visible:stroke-[#1d5bbf44]"
                    onPointerDown={hold}
                    onClick={() => onStreet(i)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      event.stopPropagation();
                      onStreet(i);
                    }}
                  />
                )}
              </g>
            );
          })}
          {step === "outline" && !closed && last && aim && (
            <g pointerEvents="none">
              <Line a={last} b={aim} px={px} dashed />
              <Label at={middle(last, aim)} px={px}>
                {measured(last, aim)}
              </Label>
            </g>
          )}
          {step === "outline" &&
            points.map((p, i) => {
              const closes = !closed && i === 0 && points.length >= 3;
              return (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={px(closes ? 9 : 6)}
                  fill={closes ? GREEN : "#fff"}
                  stroke={closes ? "#fff" : GREEN}
                  strokeWidth={px(2)}
                  className={closes ? "cursor-pointer" : "cursor-move"}
                  aria-label={closes ? "Fermer le contour" : `Coin ${i + 1}`}
                  onPointerDown={(event) => {
                    hold(event);
                    event.currentTarget.setPointerCapture(event.pointerId);
                    grip.current = { index: i, moved: false };
                  }}
                  onPointerMove={(event) => {
                    const held = grip.current;
                    if (!held || held.index !== i) return;
                    const at = stage.toPage(event);
                    if (!held.moved && Math.hypot(at.x - p.x, at.y - p.y) * stage.scale < 4) return;
                    onMove(i, at, !held.moved);
                    held.moved = true;
                  }}
                  onPointerUp={(event) => {
                    hold(event);
                    if (closes && !grip.current?.moved) onClosePlot();
                    grip.current = null;
                  }}
                />
              );
            })}
        </g>
      )}
    </g>
  );
}
