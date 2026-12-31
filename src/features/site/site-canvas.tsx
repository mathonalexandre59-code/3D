"use client";

import { clsx } from "clsx";
import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { floating } from "@/components/ui/floating";
import type { BuildingLayout } from "@/domain/building";
import { levelFor, type Envelope } from "@/domain/changes";
import { tilesOver } from "@/domain/land";
import { formatNumber } from "@/domain/program";
import {
  buildingQuads,
  distance,
  labelPoint,
  mid,
  moveBuilding,
  moveKeepOut,
  moveKeepOutCorner,
  moveVertex,
  nearestOnOutline,
  outside,
  pointOnEdge,
  siteEdges,
  type Site,
  type SiteMeasure,
  type SitePoint,
} from "@/domain/site";
import { photoUrl } from "../land/tiles";
import { SITE_COLORS, SitePlan, planFrame, regionPath, toPath } from "./site-plan";

/** Les trois étapes de l'écran : chacune rend manipulable ce dont elle parle. */
export type SiteTab = "plot" | "constraints" | "layout";
export type SiteSelection = { type: "edge" | "vertex" | "building" | "zone"; index: number } | null;
type Handle = { type: "vertex" | "building" | "turn" | "zone"; index: number } | { type: "corner"; index: number; corner: number } | { type: "vehicleAccess" | "pedestrianAccess" };

const ARROWS: Record<string, SitePoint> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
const BLUE = "#1d5bbf";
const meters = (value: number) => `${formatNumber(Math.round(value * 10) / 10)} m`;

/**
 * Le terrain, à modifier directement : ses coins, ses rues, ses accès et ses bâtiments. Chaque geste
 * modifie le brouillon ; les mesures, elles, viennent du moteur.
 */
export function SiteCanvas({ site, tab, layout, measure, envelope, stale, highlight, photo, selection, onPhoto, onSelect, onChange }: {
  site: Site;
  tab: SiteTab;
  layout: BuildingLayout;
  measure: SiteMeasure;
  /** Où les consignes permettent de construire. */
  envelope: Envelope;
  /** Vrai quand le stationnement affiché date d'avant le geste en cours. */
  stale: boolean;
  /** Une contrainte à montrer sur le plan. Vide : elle couvre tout le terrain. */
  highlight: SitePoint[][] | null;
  /** Vrai si la photo aérienne remplace le plan des abords. */
  photo: boolean;
  selection: SiteSelection;
  onPhoto: (photo: boolean) => void;
  onSelect: (selection: SiteSelection) => void;
  /** `isGesture` : la suite d'un même geste. */
  onChange: (site: Site, isGesture: boolean) => void;
}) {
  const hatchId = useId();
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
  // Sur un petit écran, l'échelle et le nord couvriraient le haut du terrain : on le descend d'autant.
  const headroom = size.height < 420 ? 56 : 0;
  const ownFrame = useMemo(() => {
    const plan = planFrame(site.outline, site.land ? 24 : 14);
    const above = (plan.height * headroom) / Math.max(1, size.height - headroom);
    return { ...plan, y: plan.y - above, height: plan.height + above };
  }, [site.outline, site.land, headroom, size.height]);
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
        case "zone":
          return moveKeepOut(start, handle.index, by);
        case "corner": {
          const p = start.keepOut[handle.index].outline[handle.corner];
          return moveKeepOutCorner(start, handle.index, handle.corner, { x: p.x + by.x, y: p.y + by.y });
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
  const levels = Math.max(1, ...layout.buildings.map((b) => b.levels));
  const free = useMemo(() => levelFor(envelope, levels)?.regions ?? [], [envelope, levels]);
  const hasRules = regionPath(free) !== regionPath([{ outer: site.outline, holes: [] }]);
  /** Ce qui déborde de la zone constructible. Pendant un geste, la zone date d'avant : on attend. */
  const wrong = useMemo(() => (stale ? [] : buildingQuads(layout).flatMap(({ quads }) => quads.flatMap((quad) => outside(quad, free)))), [stale, layout, free]);
  const tiles = useMemo(() => {
    if (!photo || !site.land) return null;
    // Le dessin remplit l'écran : la photo aussi.
    const [width, height] = [size.width / scale, size.height / scale];
    const view = { x: frame.x + frame.width / 2 - width / 2, y: frame.y + frame.height / 2 - height / 2, width, height };
    return tilesOver(site.land.anchor, view);
  }, [photo, site.land, size, scale, frame]);
  const showsCorners = tab === "plot";

  return (
    <div className={clsx("relative h-full", site.land ? "bg-[#e2e7ed]" : "bg-[#f4f6f9]")}>
      <svg
        ref={svg}
        viewBox={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
        className="block h-full w-full touch-none select-none"
        role="group"
        aria-label="Plan du terrain, à modifier"
        onPointerDown={() => onSelect(null)}
      >
        <defs>
          <pattern id={hatchId} width={1.6} height={1.6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <path d="M0 0V1.6" stroke={SITE_COLORS.reserved} strokeWidth={0.45} />
          </pattern>
        </defs>
        <SitePlan
          site={site}
          layout={layout}
          measure={measure}
          activeBuilding={selection?.type === "building" ? selection.index : null}
          faded={stale}
          quiet={tab === "plot"}
          background={tiles && tiles.map((tile) => <image key={`${tile.z}/${tile.x}/${tile.y}`} href={photoUrl(tile)} x={tile.at.x} y={tile.at.y} width={tile.width * 1.002} height={tile.height * 1.002} preserveAspectRatio="none" />)}
        >
          {/* Ce que les retraits et les zones réservées retirent, puis la limite de la zone constructible. */}
          {hasRules && (
            <g pointerEvents="none">
              <path d={`${toPath(site.outline)} ${regionPath(free)}`} fill="#b4530a" fillOpacity={0.14} fillRule="evenodd" />
              <path d={regionPath(free)} stroke="#b4530a" strokeOpacity={0.75} strokeWidth={px(1.25)} strokeDasharray={`${px(6)} ${px(4)}`} />
            </g>
          )}
          {site.keepOut.map((zone) => <path key={zone.id} d={toPath(zone.outline)} fill={`url(#${hatchId})`} fillOpacity={0.55} stroke={SITE_COLORS.reserved} strokeWidth={px(1.25)} pointerEvents="none" />)}
        </SitePlan>
        {tab !== "plot" && wrong.length > 0 && <path d={regionPath(wrong)} fill={SITE_COLORS.out} fillOpacity={0.85} fillRule="evenodd" pointerEvents="none" />}
        {highlight && <path d={(highlight.length > 0 ? highlight : [site.outline]).map((ring) => toPath(ring)).join(" ")} fill={BLUE} fillOpacity={0.24} stroke={BLUE} strokeWidth={px(2)} pointerEvents="none" />}

        {tab === "plot" && site.land && site.land.existing.length > 0 && (
          <path d={site.land.existing.map(({ outline }) => toPath(outline)).join(" ")} fill="#42526a" fillOpacity={0.12} stroke="#42526a" strokeWidth={px(1.25)} strokeDasharray={`${px(3)} ${px(3)}`} pointerEvents="none" />
        )}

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
              {(isActive || length * scale > (street ? 74 : 46)) && <Label at={label} px={px} color={isActive ? BLUE : "#42526a"}>{street ? `Rue · ${meters(length)}` : meters(length)}</Label>}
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

        {tab === "constraints" &&
          site.keepOut.map((zone, index) => {
            const isActive = selection?.type === "zone" && selection.index === index;
            const center = labelPoint(zone.outline);
            return (
              <g key={zone.id}>
                <path
                  d={toPath(zone.outline)}
                  fill="transparent"
                  stroke={isActive ? BLUE : "none"}
                  strokeWidth={px(2)}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isActive}
                  aria-label={`${zone.label}, à déplacer`}
                  className="cursor-move outline-none focus-visible:stroke-[#1d5bbf]"
                  {...grip({ type: "zone", index }, { type: "zone", index })}
                  onKeyDown={(event) => {
                    press(event, () => onSelect({ type: "zone", index }));
                    nudge(event, (by) => moveKeepOut(site, index, by));
                  }}
                />
                <Label at={center} px={px} color={SITE_COLORS.reserved}>{zone.label}</Label>
                {isActive &&
                  zone.outline.map((p, corner) => (
                    <circle key={corner} cx={p.x} cy={p.y} r={px(6)} fill="#fff" stroke={BLUE} strokeWidth={px(2)} className="cursor-move" {...grip({ type: "corner", index, corner })} aria-hidden />
                  ))}
              </g>
            );
          })}

        {showsCorners && site.outline.map((p, index) => {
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

        {tab === "layout" && (["vehicleAccess", "pedestrianAccess"] as const).map((type) => {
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
      {site.land && (
        <div role="radiogroup" aria-label="Fond du plan" className={clsx(floating, "absolute top-3 right-20 flex p-1 text-xs font-semibold")}>
          {([[false, "Plan"], [true, "Photo"]] as const).map(([value, label]) => (
            <button key={label} type="button" role="radio" aria-checked={photo === value} onClick={() => onPhoto(value)} className="h-7 rounded-lg px-2.5 text-ink-soft aria-checked:bg-navy aria-checked:text-white">
              {label}
            </button>
          ))}
        </div>
      )}
      {site.land && <p className="pointer-events-none absolute right-2 bottom-1.5 text-[10px] text-ink-muted">{photo ? "Photo : IGN" : "Cadastre et bâtiments : IGN"}</p>}
      {/* En haut : le bas de l'écran est pris par la barre d'enregistrement. */}
      <div className="pointer-events-none absolute top-3 left-3 flex flex-col items-start gap-2">
        <ScaleBar scale={scale} />
        <p className="hidden gap-3 rounded-lg bg-surface/90 px-2.5 py-1.5 text-[11px] text-ink-soft shadow-float sm:flex">
          {tab === "layout" && (
            <>
              <Key color="#42526a" text="V" label="Véhicules" />
              <Key color="#8a6a1f" text="P" label="Piétons" />
            </>
          )}
          {hasRules ? (
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-sm border border-dashed border-[#b4530a] bg-[#b4530a]/20" aria-hidden />
              Non constructible
            </span>
          ) : (
            tab !== "layout" && "Retraits à renseigner"
          )}
          {tab !== "plot" && wrong.length > 0 && (
            <span className="flex items-center gap-1.5 font-semibold text-danger">
              <span className="size-3 rounded-sm bg-danger" aria-hidden />
              Hors zone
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
