"use client";

import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Maximize, Minus, Plus, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Notice } from "@/components/ui/notice";
import type { DocumentFormat } from "@/domain/documents";
import { PlanError, openPlan, type PlanFile, type PlanPage } from "./plan-file";
import {
  fitView,
  fitZoom,
  maxZoom,
  moveBy,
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

type State =
  | { status: "loading"; progress: number | null }
  | { status: "failed"; message: string }
  | { status: "ready"; plan: PlanFile };

/**
 * Consultation d'un plan : déplacement, zoom, rotation, pages. Rien n'y est mesuré ni
 * interprété. Changer de plan demande une nouvelle `key`.
 */
export function PlanViewer({ name, format, load }: { name: string; format: DocumentFormat; load: LoadPlan }) {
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

  if (state.status === "ready") return <PlanStage name={name} plan={state.plan} />;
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

function PlanStage({ name, plan }: { name: string; plan: PlanFile }) {
  const [number, setNumber] = useState(1);
  const [loaded, setLoaded] = useState<{ number: number; page: PlanPage } | null>(null);
  const [failed, setFailed] = useState(false);
  const [rotation, setRotation] = useState<Rotation>(0);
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
  const change = useCallback(
    (update: (view: PlanView, page: Size) => PlanView) => {
      if (!isReady) return;
      setMoved((moved) => {
        const page = { width, height };
        return update(moved ? placeView(moved, page, frame) : fitView(page, frame), page);
      });
    },
    [isReady, width, height, frame],
  );
  const zoom = useCallback(
    (factor: number, at: Point = { x: frame.width / 2, y: frame.height / 2 }) =>
      change((view, page) => zoomAt(view, factor, at, page, frame)),
    [change, frame],
  );

  // React n'autorise pas à retenir le défilement de la page : l'écoute est posée à la main.
  useEffect(() => {
    const element = area.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 20 : 1;
      // Le pincement du pavé tactile arrive comme un défilement avec « Ctrl », bien plus fin.
      const speed = event.ctrlKey ? 0.01 : 0.0015;
      const { left, top } = element.getBoundingClientRect();
      zoom(Math.exp(-event.deltaY * lines * speed), { x: event.clientX - left, y: event.clientY - top });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [zoom]);

  const local = (event: PointerEvent): Point => {
    const { left, top } = area.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const onPointerMove = (event: PointerEvent) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const after = local(event);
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
  const release = (event: PointerEvent) => pointers.current.delete(event.pointerId);

  const goTo = (next: number) => {
    if (next < 1 || next > plan.pageCount || next === number) return;
    setNumber(next);
    setMoved(null);
    setFailed(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const move = (dx: number, dy: number) => change((view, page) => moveBy(view, dx, dy, page, frame));
    const actions: Record<string, () => void> = {
      ArrowLeft: () => move(KEY_STEP, 0),
      ArrowRight: () => move(-KEY_STEP, 0),
      ArrowUp: () => move(0, KEY_STEP),
      ArrowDown: () => move(0, -KEY_STEP),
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
        aria-label={`Plan « ${name} ». Flèches pour se déplacer, plus et moins pour zoomer, zéro pour tout voir.`}
        className={clsx("absolute inset-0 touch-none -outline-offset-2 select-none", isFitted ? "cursor-default" : "cursor-grab active:cursor-grabbing")}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          pointers.current.set(event.pointerId, local(event));
        }}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onDoubleClick={(event) => {
          const { left, top } = event.currentTarget.getBoundingClientRect();
          zoom(2, { x: event.clientX - left, y: event.clientY - top });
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
      </div>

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
            <ToolButton label="Page précédente" icon={ChevronLeft} disabled={number === 1} onClick={() => goTo(number - 1)} />
            <span className="px-1 text-sm font-medium whitespace-nowrap tabular-nums" aria-live="polite">
              Page {number} / {plan.pageCount}
            </span>
            <ToolButton label="Page suivante" icon={ChevronRight} disabled={number === plan.pageCount} onClick={() => goTo(number + 1)} />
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
            onClick={() => {
              setRotation(turn(rotation));
              setMoved(null);
            }}
          />
        </div>
      </div>
    </div>
  );
}

function ToolButton({ label, icon: Icon, ...props }: { label: string; icon: typeof Plus; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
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
