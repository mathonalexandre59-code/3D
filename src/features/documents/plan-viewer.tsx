"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus, RotateCw } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Notice } from "@/components/ui/notice";
import type { DocumentFormat } from "@/domain/documents";
import { PlanError, openPlan, type PlanFile, type PlanPage } from "./plan-file";
import {
  fitView,
  fitZoom,
  maxZoom,
  moveBy,
  pagePointAt,
  placeView,
  rotatedSize,
  turn,
  visibleRegion,
  zoomAt,
  type PlanView,
  type Point,
  type Rotation,
  type Size,
} from "./plan-view";

export type LoadPlan = (signal: AbortSignal, onProgress: (progress: number) => void) => Promise<Blob>;

/** La page consultée, et les quarts de tour qu'on lui a donnés pour la lire. */
export interface SheetChoice {
  page: number;
  rotation: Rotation;
}
/** Ce qui permet de dessiner par-dessus la page. */
export interface TracingStage {
  /** Pixels à l'écran par unité de la page. */
  scale: number;
  /** L'endroit visé, en unités de la page. */
  aim: Point | null;
  toPage: (event: PointerEvent) => Point;
}
/** Un tracé par-dessus la page, comme sur un calque. La visionneuse n'en connaît pas le sens. */
export interface Tracing {
  /** Pourquoi la page ne peut plus changer. `null` si elle le peut. */
  locked: string | null;
  /** Un clic, en unités de la page. */
  onPoint: (at: Point) => void;
  draw: (stage: TracingStage) => ReactNode;
}

type State =
  | { status: "loading"; progress: number | null }
  | { status: "failed"; message: string }
  | { status: "ready"; plan: PlanFile };

/**
 * Consultation d'un plan : déplacement, zoom, rotation, pages. Rien n'y est mesuré ni
 * interprété. Changer de plan demande une nouvelle `key`.
 */
export function PlanViewer({ load, format, ...stage }: { format: DocumentFormat; load: LoadPlan } & Omit<StageProps, "plan">) {
  const [state, setState] = useState<State>({ status: "loading", progress: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let plan: PlanFile | null = null;
    const open = async () => {
      const file = await load(controller.signal, (progress) => setState({ status: "loading", progress }));
      plan = await openPlan(file, format);
      if (controller.signal.aborted) plan.close();
      else setState({ status: "ready", plan });
    };
    open().catch((cause) => {
      if (controller.signal.aborted) return;
      if (!(cause instanceof PlanError)) console.error("[plans] ouverture impossible :", cause);
      const message = cause instanceof PlanError ? cause.message : "Le plan n'a pas pu être chargé. Vérifiez votre connexion.";
      setState({ status: "failed", message });
    });
    return () => {
      controller.abort();
      plan?.close();
    };
  }, [load, format, attempt]);

  if (state.status === "ready") return <PlanStage {...stage} plan={state.plan} />;
  return (
    <div className="grid h-full place-items-center bg-[#e4e9ef] p-6" aria-busy={state.status === "loading"}>
      {state.status === "failed" ? (
        <Notice tone="error" className="max-w-md">
          {state.message}{" "}
          <button
            type="button"
            className="font-semibold underline underline-offset-4"
            onClick={() => {
              setState({ status: "loading", progress: null });
              setAttempt((n) => n + 1);
            }}
          >
            Réessayer
          </button>
        </Notice>
      ) : (
        <p role="status" className="text-sm text-ink-muted tabular-nums">
          Chargement du plan…{state.progress !== null && state.progress < 1 && ` ${Math.round(state.progress * 100)} %`}
        </p>
      )}
    </div>
  );
}

const floating = "pointer-events-auto flex items-center rounded-xl border border-line bg-surface/95 p-1 shadow-float";
const NO_SIZE: Size = { width: 0, height: 0 };
const KEY_STEP = 80;
const ZOOM_STEP = 1.4;

/** L'endroit du pointeur dans un élément, en pixels. */
function placeIn(element: Element, event: { clientX: number; clientY: number }): Point {
  const { left, top } = element.getBoundingClientRect();
  return { x: event.clientX - left, y: event.clientY - top };
}
/** Un clic un peu tremblé reste un clic, en pixels. */
const CLICK_TOLERANCE = 5;

interface StageProps {
  name: string;
  plan: PlanFile;
  /** La page et le sens affichés, quand l'écran qui contient le plan doit les connaître. */
  sheet?: SheetChoice;
  onSheet?: (sheet: SheetChoice) => void;
  tracing?: Tracing;
}

function PlanStage({ name, plan, sheet: chosenSheet, onSheet, tracing }: StageProps) {
  const [ownSheet, setOwnSheet] = useState<SheetChoice>({ page: 1, rotation: 0 });
  const { page: number, rotation } = chosenSheet ?? ownSheet;
  const setSheet = onSheet ?? setOwnSheet;
  /** Où se trouve le pointeur dans le cadre. « center » : on vise au clavier, avec le milieu du cadre. */
  const [hover, setHover] = useState<Point | "center" | null>(null);
  const press = useRef<{ at: Point; moved: boolean } | null>(null);
  const [loaded, setLoaded] = useState<{ number: number; page: PlanPage } | null>(null);
  const [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState(NO_SIZE);
  /** `null` : toute la page est visible, quelle que soit la taille de la fenêtre. */
  const [moved, setMoved] = useState<PlanView | null>(null);
  const [drawnKey, setDrawnKey] = useState<string | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setFrame({ width, height });
    });
    observer.observe(area.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let current = true;
    plan.page(number).then(
      (page) => current && setLoaded({ number, page }),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [plan, number]);

  const page = loaded?.number === number && frame.width > 0 ? loaded.page : null;
  const size = page && rotatedSize(page.size, rotation);
  const { width = 1, height = 1 } = size ?? {};
  const sheet = { width, height };
  const view = moved ? placeView(moved, sheet, frame) : fitView(sheet, frame);
  const isFitted = view.zoom <= fitZoom(sheet, frame);
  const isClosest = view.zoom >= maxZoom(sheet, frame);
  const key = `${number}-${rotation}`;

  /** Modifie la vue à partir de sa valeur la plus récente : les gestes arrivent très vite. */
  const isReady = page !== null;
  const change = (update: (view: PlanView, page: Size) => PlanView) => {
    if (isReady) setMoved((moved) => update(moved ? placeView(moved, sheet, frame) : fitView(sheet, frame), sheet));
  };
  const zoom = (factor: number, at: Point = { x: frame.width / 2, y: frame.height / 2 }) =>
    change((view, page) => zoomAt(view, factor, at, page, frame));

  // React n'autorise pas à retenir le défilement de la page : l'écoute est posée à la main.
  const onWheel = useEffectEvent((event: WheelEvent, element: Element) => {
    event.preventDefault();
    const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1;
    // Le pincement du pavé tactile arrive comme un défilement avec « Ctrl », bien plus fin.
    const speed = event.ctrlKey ? 0.01 : 0.0015;
    zoom(Math.exp(-event.deltaY * lines * speed), placeIn(element, event));
  });
  useEffect(() => {
    const element = area.current!;
    const listener = (event: WheelEvent) => onWheel(event, element);
    element.addEventListener("wheel", listener, { passive: false });
    return () => element.removeEventListener("wheel", listener);
  }, []);

  const onPage = (at: Point) => pagePointAt(view, sheet, at);
  const onPointerMove = (event: PointerEvent) => {
    const after = placeIn(event.currentTarget, event);
    if (tracing) setHover(after);
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    // Tant que le geste ressemble à un clic, la page ne bouge pas : le point visé resterait flou.
    const start = press.current;
    if (tracing && start && !start.moved && pointers.current.size === 1) {
      if (Math.hypot(after.x - start.at.x, after.y - start.at.y) < CLICK_TOLERANCE) return;
      start.moved = true;
    }
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, after);
    if (!other) return change((view, page) => moveBy(view, after.x - before.x, after.y - before.y, page, frame));
    // Deux doigts : l'écart donne l'échelle, le milieu donne la position.
    const distance = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
    const middle = { x: (after.x + other.x) / 2, y: (after.y + other.y) / 2 };
    change((view, page) =>
      zoomAt(
        moveBy(view, (after.x - before.x) / 2, (after.y - before.y) / 2, page, frame),
        distance(after) / distance(before),
        middle,
        page,
        frame,
      ),
    );
  };
  const release = (event: PointerEvent) => {
    pointers.current.delete(event.pointerId);
    const start = press.current;
    press.current = null;
    if (event.type === "pointerup" && start && !start.moved && tracing && page) tracing.onPoint(onPage(start.at));
    // Le doigt levé ne vise plus rien.
    if (event.pointerType !== "mouse") setHover(null);
  };

  const goTo = (next: number) => {
    if (next < 1 || next > plan.pageCount || next === number || tracing?.locked) return;
    setSheet({ page: next, rotation });
    setMoved(null);
    setFailed(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    // Pour viser au clavier, « Maj » déplace la page point par point.
    const step = tracing && event.shiftKey ? 2 : KEY_STEP;
    const move = (dx: number, dy: number) => {
      if (tracing) setHover("center");
      change((view, page) => moveBy(view, dx * step, dy * step, page, frame));
    };
    const actions: Record<string, () => void> = {
      ArrowLeft: () => move(1, 0),
      ArrowRight: () => move(-1, 0),
      ArrowUp: () => move(0, 1),
      ArrowDown: () => move(0, -1),
      ...(tracing && {
        Enter: () => {
          if (page && hover === "center") tracing.onPoint(onPage({ x: frame.width / 2, y: frame.height / 2 }));
          setHover("center");
        },
      }),
      "+": () => zoom(ZOOM_STEP),
      "=": () => zoom(ZOOM_STEP),
      "-": () => zoom(1 / ZOOM_STEP),
      "0": () => setMoved(null),
      PageUp: () => goTo(number - 1),
      PageDown: () => goTo(number + 1),
    };
    const action = event.ctrlKey || event.metaKey || event.altKey ? undefined : actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  return (
    <div className="relative h-full overflow-hidden bg-[#e4e9ef]" aria-busy={!failed && drawnKey !== key}>
      <div
        ref={area}
        role="group"
        tabIndex={0}
        aria-label={`Plan « ${name} ». Flèches pour se déplacer, plus et moins pour zoomer, zéro pour tout voir.${tracing ? " Entrée pour poser un point au milieu de l'écran." : ""}`}
        className={clsx("absolute inset-0 touch-none -outline-offset-2 select-none", tracing ? "cursor-crosshair" : isFitted ? "cursor-default" : "cursor-grab active:cursor-grabbing")}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const at = placeIn(event.currentTarget, event);
          pointers.current.set(event.pointerId, at);
          press.current = pointers.current.size === 1 ? { at, moved: false } : null;
        }}
        onPointerLeave={() => tracing && setHover(null)}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onDoubleClick={(event) => {
          // En traçant, deux clics proches sont deux points.
          if (tracing) return;
          zoom(2, placeIn(event.currentTarget, event));
        }}
        onKeyDown={onKeyDown}
      >
        {page && !failed && (
          <Sheet
            key={key}
            page={page}
            size={sheet}
            rotation={rotation}
            view={view}
            frame={frame}
            onDrawn={() => setDrawnKey(key)}
            onError={() => setFailed(true)}
          />
        )}
        {page && !failed && tracing && (
          <svg
            className="absolute inset-0 size-full"
            viewBox={`${-view.x / view.zoom} ${-view.y / view.zoom} ${frame.width / view.zoom} ${frame.height / view.zoom}`}
            preserveAspectRatio="none"
          >
            {tracing.draw({
              scale: view.zoom,
              aim: hover === null ? null : onPage(hover === "center" ? { x: frame.width / 2, y: frame.height / 2 } : hover),
              toPage: (event) => onPage(placeIn(event.currentTarget.closest("svg")!, event)),
            })}
          </svg>
        )}
      </div>
      {tracing && hover === "center" && <Crosshair />}

      {failed ? (
        <div className="absolute inset-0 grid place-items-center p-6">
          <Notice tone="error" className="max-w-md">
            Cette page ne peut pas être affichée. Elle est peut-être abîmée.
          </Notice>
        </div>
      ) : (
        drawnKey !== key && (
          <p role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-ink-muted">
            Affichage du plan…
          </p>
        )
      )}

      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-end justify-end gap-2">
        {plan.pageCount > 1 && (
          <div role="group" aria-label="Pages" className={clsx(floating, "mr-auto")}>
            <ToolButton label="Page précédente" icon={ChevronLeft} disabled={number === 1 || Boolean(tracing?.locked)} hint={tracing?.locked} onClick={() => goTo(number - 1)} />
            <span className="px-1 text-sm font-medium whitespace-nowrap tabular-nums" aria-live="polite">
              Page {number} / {plan.pageCount}
            </span>
            <ToolButton label="Page suivante" icon={ChevronRight} disabled={number === plan.pageCount || Boolean(tracing?.locked)} hint={tracing?.locked} onClick={() => goTo(number + 1)} />
          </div>
        )}
        <div role="group" aria-label="Commandes du plan" className={floating}>
          <ToolButton label="Dézoomer" icon={Minus} disabled={isFitted} onClick={() => zoom(1 / ZOOM_STEP)} />
          <span className="hidden w-12 text-center text-sm sm:block font-medium tabular-nums">{Math.round(view.zoom * 100)}&nbsp;%</span>
          <ToolButton label="Zoomer" icon={Plus} disabled={isClosest} onClick={() => zoom(ZOOM_STEP)} />
          <span className="mx-1 h-6 w-px bg-line" />
          <ToolButton label="Voir toute la page" icon={Maximize} onClick={() => setMoved(null)} />
          <ToolButton
            label="Tourner d'un quart de tour"
            icon={RotateCw}
            disabled={Boolean(tracing?.locked)}
            hint={tracing?.locked}
            onClick={() => {
              setSheet({ page: number, rotation: turn(rotation) });
              setMoved(null);
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** Le point visé au clavier : le milieu du cadre. */
const Crosshair = () => (
  <svg viewBox="-20 -20 40 40" aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 size-10 -translate-1/2 text-navy">
    <path d="M-18 0 H-4 M4 0 H18 M0 -18 V-4 M0 4 V18" stroke="currentColor" strokeWidth={2} />
  </svg>
);

function ToolButton({ label, icon: Icon, hint, ...props }: { label: string; icon: typeof Plus; disabled?: boolean; hint?: string | null; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint ?? label}
      className="grid size-9 place-items-center rounded-lg text-ink-soft transition-colors enabled:hover:bg-tint enabled:hover:text-navy disabled:opacity-40"
      {...props}
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}

/** Plus grand côté de l'image d'ensemble, en pixels. */
const OVERVIEW_SIZE = 2000;
/** Attente après un geste avant de redessiner en détail, en millisecondes. */
const SETTLE_DELAY = 120;

/**
 * La feuille, en deux couches : une image d'ensemble qui suit le geste sans attendre, et
 * par-dessus la partie visible, redessinée nette dès que le mouvement s'arrête. Un plan A0
 * reste ainsi lisible à fort zoom sans saturer la mémoire.
 */
function Sheet({
  page,
  size,
  rotation,
  view,
  frame,
  onDrawn,
  onError,
}: {
  page: PlanPage;
  size: Size;
  rotation: Rotation;
  view: PlanView;
  frame: Size;
  onDrawn: () => void;
  onError: () => void;
}) {
  const overview = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const events = useRef({ onDrawn, onError });
  useEffect(() => {
    events.current = { onDrawn, onError };
  });

  const { width, height } = size;
  const overviewScale = OVERVIEW_SIZE / Math.max(width, height);
  useEffect(() => {
    const canvas = newLayer();
    const region = { x: 0, y: 0, width: width * overviewScale, height: height * overviewScale };
    return draw(page, canvas, { region, scale: overviewScale, rotation }, events.current.onError, () => {
      overview.current?.replaceChildren(canvas);
      events.current.onDrawn();
    });
  }, [page, rotation, width, height, overviewScale]);

  const { x, y, zoom } = view;
  useEffect(() => {
    const density = Math.min(window.devicePixelRatio || 1, 3);
    const visible = visibleRegion({ x, y, zoom }, { width, height }, frame);
    // L'image d'ensemble suffit si sa finesse convient. Trop réduite, elle hacherait les traits fins.
    const excess = overviewScale / (zoom * density);
    if ((excess >= 1 && excess <= 2) || visible.width < 1 || visible.height < 1) {
      detail.current?.replaceChildren();
      return;
    }
    let stop = () => {};
    const timer = setTimeout(() => {
      const canvas = newLayer();
      // Placée en unités de la page : elle suit ensuite la feuille, comme l'image d'ensemble.
      Object.assign(canvas.style, {
        left: `${visible.x / zoom}px`,
        top: `${visible.y / zoom}px`,
        width: `${visible.width / zoom}px`,
        height: `${visible.height / zoom}px`,
      });
      const region = {
        x: visible.x * density,
        y: visible.y * density,
        width: visible.width * density,
        height: visible.height * density,
      };
      stop = draw(page, canvas, { region, scale: zoom * density, rotation }, events.current.onError, () =>
        detail.current?.replaceChildren(canvas),
      );
    }, SETTLE_DELAY);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [page, rotation, width, height, overviewScale, x, y, zoom, frame]);

  return (
    <div
      className="absolute top-0 left-0 origin-top-left bg-white shadow-float"
      style={{ width, height, transform: `translate(${x}px, ${y}px) scale(${zoom})` }}
    >
      <div ref={overview} className="absolute inset-0" />
      <div ref={detail} className="absolute inset-0" />
    </div>
  );
}

function newLayer() {
  const canvas = document.createElement("canvas");
  canvas.className = "absolute inset-0 size-full";
  return canvas;
}

/** Dessine, puis appelle `onDone`. Renvoie de quoi tout abandonner. */
function draw(
  page: PlanPage,
  canvas: HTMLCanvasElement,
  drawing: Parameters<PlanPage["draw"]>[1],
  onError: () => void,
  onDone: () => void,
) {
  let current = true;
  const { done, cancel } = page.draw(canvas, drawing);
  done.then(
    () => current && onDone(),
    (cause) => {
      if (!current) return;
      console.error("[plans] affichage impossible :", cause);
      onError();
    },
  );
  return () => {
    current = false;
    cancel();
  };
}
