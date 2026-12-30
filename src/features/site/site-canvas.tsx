"use client";

import { clsx } from "clsx";
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { BuildingLayout } from "@/domain/building";
import { formatNumber } from "@/domain/program";
import {
  buildingQuads,
  distance,
  mid,
  moveBuilding,
  moveVertex,
  nearestOnOutline,
  pointOnEdge,
  siteEdges,
  type Site,
  type SiteMeasure,
  type SitePoint,
} from "@/domain/site";
import { SITE_COLORS, SitePlan, planFrame, toPath } from "./site-plan";

export type SiteSelection = { type: "edge" | "vertex" | "building"; index: number } | null;
type Handle = { type: "vertex" | "building" | "turn"; index: number } | { type: "vehicleAccess" | "pedestrianAccess" };

const ARROWS: Record<string, SitePoint> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
const BLUE = "#1d5bbf";
const meters = (value: number) => `${formatNumber(Math.round(value * 10) / 10)} m`;

/**
 * Le terrain, à modifier directement : ses coins, ses rues, ses accès et ses bâtiments. Chaque geste
 * modifie le brouillon ; les mesures, elles, viennent du moteur.
 */
export function SiteCanvas({ site, layout, measure, stale, retreat, selection, onSelect, onChange }: {
  site: Site;
  layout: BuildingLayout;
  measure: SiteMeasure;
  /** Vrai quand le stationnement affiché date d'avant le geste en cours. */
  stale: boolean;
  /** Les retraits demandés, en mètres : la bande où l'on ne construit pas. */
  retreat: { street: number; boundary: number };
  selection: SiteSelection;
  onSelect: (selection: SiteSelection) => void;
  /** `isGesture` : la suite d'un même geste. */
  onChange: (site: Site, isGesture: boolean) => void;
}) {
  const clipId = useId();
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  useLayoutEffect(() => {
    const element = svg.current!;
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const gesture = useRef<{ handle: Handle; start: Site; at: SitePoint; moved: boolean } | null>(null);
  /** Pendant un geste, le cadre ne bouge pas : sinon le terrain fuirait sous le pointeur. */
  const [heldFrame, setHeldFrame] = useState<ReturnType<typeof planFrame> | null>(null);
  const ownFrame = useMemo(() => planFrame(site.outline, 14), [site.outline]);
  const frame = heldFrame ?? ownFrame;
  const scale = Math.max(0.01, Math.min(size.width / frame.width, size.height / frame.height));
  const px = (n: number) => n / scale;
  const edges = siteEdges(site);

  const toSite = useCallback((event: PointerEvent): SitePoint => {
    const matrix = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
    return { x: p.x, y: p.y };
  }, []);

  const drag = (at: SitePoint, isFine: boolean) => {
    const { handle, start, at: from, moved } = gesture.current!;
    const by = { x: at.x - from.x, y: at.y - from.y };
    if (!moved && Math.hypot(by.x, by.y) * scale < 3) return;
    gesture.current!.moved = true;
    const next = ((): Site | null => {
      switch (handle.type) {
        case "vertex": {
          const p = start.outline[handle.index];
          const step = isFine ? 0.1 : 0.5;
          return moveVertex(start, handle.index, { x: Math.round((p.x + by.x) / step) * step, y: Math.round((p.y + by.y) / step) * step });
        }
        case "building": {
          const b = start.buildings[handle.index];
          return moveBuilding(start, handle.index, { x: b.x + by.x, y: b.y + by.y });
        }
        case "turn": {
          const b = start.buildings[handle.index];
          const angleOf = (p: SitePoint) => (Math.atan2(p.y - b.y, p.x - b.x) * 180) / Math.PI;
          const step = isFine ? 1 : 5;
          return moveBuilding(start, handle.index, { angle: Math.round((b.angle + angleOf(at) - angleOf(from)) / step) * step });
        }
        default:
          return { ...start, [handle.type]: nearestOnOutline(start, at) };
      }
    })();
    if (next) onChange(next, moved);
  };
  const end = () => {
    gesture.current = null;
    setHeldFrame(null);
  };
  const grip = (handle: Handle, select?: SiteSelection) => ({
    onPointerDown: (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      gesture.current = { handle, start: site, at: toSite(event), moved: false };
      setHeldFrame(frame);
      if (select) onSelect(select);
    },
    onPointerMove: (event: PointerEvent) => gesture.current && drag(toSite(event), event.shiftKey),
    onPointerUp: end,
    onPointerCancel: end,
  });
  const nudge = (event: KeyboardEvent, run: (by: SitePoint) => Site | null) => {
    const way = ARROWS[event.key];
    if (!way) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.5;
    const next = run({ x: way.x * step, y: way.y * step });
    if (next) onChange(next, false);
  };
  const press = (event: KeyboardEvent, run: () => void) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    run();
  };

  const buildings = buildingQuads(layout);
  const north = site.north;

  return (
    <div className="relative h-full bg-[#f4f6f9]">
      <svg
        ref={svg}
        viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
        className="block h-full w-full touch-none select-none"
        role="group"
        aria-label="Plan du terrain, à modifier"
        onPointerDown={() => onSelect(null)}
      >
        <defs>
          <clipPath id={clipId}>
            <path d={toPath(site.outline)} />
          </clipPath>
        </defs>
        <SitePlan site={site} layout={layout} measure={measure} activeBuilding={selection?.type === "building" ? selection.index : null} faded={stale} />

        {/* La bande où les retraits interdisent de construire. */}
        <g clipPath={`url(#${clipId})`} pointerEvents="none">
          {edges.map(({ index, a, b, street }) => {
            const width = street ? retreat.street : retreat.boundary;
            return width > 0 ? <path key={index} d={toPath([a, b], false)} stroke="#b4530a" strokeOpacity={0.13} strokeWidth={2 * width} strokeLinecap="square" /> : null;
          })}
        </g>

        {edges.map(({ index, a, b, length, street, inward }) => {
          const isActive = selection?.type === "edge" && selection.index === index;
          const center = mid(a, b);
          const label = { x: center.x - inward.x * px(16), y: center.y - inward.y * px(16) };
          const select = () => onSelect({ type: "edge", index });
          return (
            <g key={index}>
              {isActive && <path d={toPath([a, b], false)} stroke={BLUE} strokeWidth={px(4)} pointerEvents="none" />}
              <path
                d={toPath([a, b], false)}
                stroke="transparent"
                strokeWidth={px(18)}
                role="button"
                tabIndex={0}
                aria-pressed={isActive}
                aria-label={`Côté ${index + 1}, ${meters(length)}${street ? ", sur rue" : ""}`}
                className="cursor-pointer outline-none focus-visible:stroke-[#1d5bbf55]"
                onPointerDown={(event) => {
                  event.stopPropagation();
                  select();
                }}
                onKeyDown={(event) => press(event, select)}
              />
              <Label at={label} px={px} color={isActive ? BLUE : "#42526a"}>{street ? `Rue · ${meters(length)}` : meters(length)}</Label>
            </g>
          );
        })}

        {buildings.map(({ building: { index, x, z, angle, width }, quads }) => {
          const isActive = selection?.type === "building" && selection.index === index;
          const rad = (angle * Math.PI) / 180;
          // La poignée de rotation, au bout du bâtiment.
          const turn = { x: x + Math.cos(rad) * (width / 2 + px(20)), y: z + Math.sin(rad) * (width / 2 + px(20)) };
          const name = `Bâtiment ${index + 1}`;
          return (
            <g key={index}>
              <g
                role="button"
                tabIndex={0}
                aria-pressed={isActive}
                aria-label={`${name}, à déplacer`}
                className="cursor-move outline-none focus-visible:opacity-80"
                {...grip({ type: "building", index }, { type: "building", index })}
                onKeyDown={(event) => {
                  press(event, () => onSelect({ type: "building", index }));
                  const b = site.buildings[index];
                  nudge(event, (by) => moveBuilding(site, index, { x: b.x + by.x, y: b.y + by.y }));
                }}
              >
                {quads.map((quad, i) => <path key={i} d={toPath(quad)} fill="transparent" stroke={isActive ? "#fff" : "none"} strokeWidth={px(1.5)} />)}
              </g>
              <g pointerEvents="none">
                <circle cx={x} cy={z} r={px(11)} fill="#fff" />
                <text x={x} y={z} dy={px(4.5)} textAnchor="middle" fontSize={px(13)} fontWeight={700} fill={SITE_COLORS.active}>
                  {index + 1}
                </text>
              </g>
              {isActive && (
                <g className="cursor-grab" {...grip({ type: "turn", index })} aria-hidden>
                  <path d={toPath([{ x: x + Math.cos(rad) * (width / 2), y: z + Math.sin(rad) * (width / 2) }, turn], false)} stroke={BLUE} strokeWidth={px(1.5)} />
                  <circle cx={turn.x} cy={turn.y} r={px(8)} fill="#fff" stroke={BLUE} strokeWidth={px(2)} />
                  <path d={arc(turn, px(3.6))} stroke={BLUE} strokeWidth={px(1.4)} fill="none" />
                </g>
              )}
            </g>
          );
        })}

        {site.outline.map((p, index) => {
          const isActive = selection?.type === "vertex" && selection.index === index;
          return (
            <circle
              key={index}
              cx={p.x}
              cy={p.y}
              r={px(isActive ? 7.5 : 6)}
              fill={isActive ? BLUE : "#fff"}
              stroke={isActive ? "#fff" : SITE_COLORS.limit}
              strokeWidth={px(2)}
              role="button"
              tabIndex={0}
              aria-pressed={isActive}
              aria-label={`Coin ${index + 1}, à déplacer`}
              className="cursor-move outline-none focus-visible:fill-[#1d5bbf]"
              {...grip({ type: "vertex", index }, { type: "vertex", index })}
              onKeyDown={(event) => {
                press(event, () => onSelect({ type: "vertex", index }));
                nudge(event, (by) => moveVertex(site, index, { x: p.x + by.x, y: p.y + by.y }));
              }}
            />
          );
        })}

        {(["vehicleAccess", "pedestrianAccess"] as const).map((type) => {
          const own = site[type];
          const at = own ? pointOnEdge(edges[own.edge], own.at) : type === "vehicleAccess" ? measure.vehicleEntry : measure.pedestrianEntry;
          if (!at || (type === "vehicleAccess" && measure.spacesNeeded === 0 && !own)) return null;
          const isCar = type === "vehicleAccess";
          return (
            <g key={type} className="cursor-grab" {...grip({ type })} role="img" aria-label={isCar ? "Entrée des véhicules" : "Entrée des piétons"}>
              <title>{isCar ? "Entrée des véhicules : à faire glisser" : "Entrée des piétons : à faire glisser"}</title>
              <circle cx={at.x} cy={at.y} r={px(11)} fill={isCar ? "#42526a" : "#8a6a1f"} stroke="#fff" strokeWidth={px(2)} />
              <text x={at.x} y={at.y} dy={px(4.5)} textAnchor="middle" fontSize={px(12)} fontWeight={700} fill="#fff" pointerEvents="none">
                {isCar ? "V" : "P"}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="pointer-events-none absolute top-3 right-3 flex flex-col items-center gap-1 rounded-xl bg-surface/90 px-2.5 py-2 text-[11px] font-semibold shadow-float" aria-hidden>
        <svg viewBox="-12 -12 24 24" className={clsx("size-9", north === null && "opacity-30")} style={{ transform: `rotate(${north ?? 0}deg)` }}>
          <path d="M0 -10 L4.5 7 L0 3.5 L-4.5 7 Z" fill="#0e1b2e" />
        </svg>
        {north === null ? "Nord ?" : "Nord"}
      </div>
      {/* En haut : le bas de l'écran est pris par la barre d'enregistrement. */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col items-start gap-2">
        <ScaleBar scale={scale} />
        <p className="hidden gap-3 rounded-lg bg-surface/90 px-2.5 py-1.5 text-[11px] text-ink-soft shadow-float sm:flex">
          <Key color="#42526a" text="V" label="Véhicules" />
          <Key color="#8a6a1f" text="P" label="Piétons" />
          {(retreat.street > 0 || retreat.boundary > 0) && (
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm bg-[#b4530a]/25" aria-hidden />
              Retraits
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

function Key({ color, text, label }: { color: string; text: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="grid size-4 place-items-center rounded-full text-[9px] font-bold text-white" style={{ background: color }} aria-hidden>
        {text}
      </span>
      {label}
    </span>
  );
}

/** Une flèche circulaire, dans la poignée de rotation. */
const arc = ({ x, y }: SitePoint, r: number) => `M${x + r} ${y} A${r} ${r} 0 1 1 ${x} ${y - r}`;

function Label({ at, px, color, children }: { at: SitePoint; px: (n: number) => number; color: string; children: string }) {
  return (
    <text x={at.x} y={at.y} dy={px(4)} textAnchor="middle" fontSize={px(12)} fontWeight={600} fill={color} stroke="#f4f6f9" strokeWidth={px(4)} paintOrder="stroke" strokeLinejoin="round" pointerEvents="none">
      {children}
    </text>
  );
}

/** Une règle graduée : 10 m, 20 m ou 50 m selon la taille du terrain. */
function ScaleBar({ scale }: { scale: number }) {
  const length = [5, 10, 20, 50, 100, 200].find((n) => n * scale >= 60) ?? 200;
  return (
    <div className="rounded-lg bg-surface/90 px-2.5 py-1.5 text-center text-[11px] text-ink-soft shadow-float">
      <div className="mb-0.5 border-x border-b border-ink-soft" style={{ width: length * scale, height: 5 }} />
      {length} m
    </div>
  );
}

/** La distance de deux points, écrite : utilisée par le panneau. */
export const edgeLength = (a: SitePoint, b: SitePoint) => meters(distance(a, b));
