"use client";

import { MoveHorizontal } from "lucide-react";
import dynamic from "next/dynamic";
import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as Press, type SVGProps } from "react";
import { removedSpans } from "@/domain/design";
import { FURNITURE, lengthOf, moveWall, roomsOf, spanOf, wallLock, wallRange, type Interior, type Item, type Shell, type Span } from "@/domain/interior";
import { formatArea } from "@/domain/program";
import { FurnitureSymbol } from "../interior/furniture-symbol";
import { EntranceLeaf, Envelope, FloorPatterns, FormerWalls, marginOf, OUTER, RoomFloor, Walls } from "../interior/plan-drawing";
import type { Frame } from "./unit-scene";
import { useApproached } from "./use-in-view";
import { useWebglLater } from "./use-settled";

const UnitScene = dynamic(() => import("./unit-scene"), { ssr: false });
const STEP = 0.1;
const clamp = (value: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, value));
/** Une cloison se pose tous les cinq centimètres. */
const snapped = (line: number) => Math.round(line * 20) / 20;

/**
 * Le même logement, deux fois : son plan à gauche du curseur, sa maquette à droite, exactement
 * superposés. Une cloison se tire à la main ; les surfaces suivent.
 */
export function UnitStage({ shell, plan, before, onEdit }: {
  shell: Shell;
  plan: Interior;
  /** Le plan de départ : ce qui a changé se voit. */
  before: Interior;
  onEdit: (plan: Interior) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [split, setSplit] = useState(58);
  const [ready, setReady] = useState(false);
  /** Le plan pendant que l'on tire une cloison. */
  const [live, setLive] = useState<{ plan: Interior; wallId: string } | null>(null);
  const near = useApproached(container);
  const webgl = useWebglLater();
  const patterns = useId();
  const shown = live?.plan ?? plan;
  const rooms = useMemo(() => roomsOf(shown, shell), [shown, shell]);
  const former = useMemo(() => removedSpans(before, shown), [before, shown]);
  const built = useMemo(() => removedSpans(shown, before), [shown, before]);
  const frame = useMemo((): Frame => {
    const { top } = marginOf(shell);
    const [side, bottom] = [OUTER + 0.3, 0.95];
    return { x: -side, y: -top, width: shell.width + 2 * side, height: shell.depth + top + bottom };
  }, [shell]);
  const viewBox = `${frame.x} ${frame.y} ${frame.width} ${frame.height}`;
  const parted = webgl !== false;

  const wallAt = (event: { clientX: number; clientY: number }, vertical: boolean) => {
    const box = svg.current!.getBoundingClientRect();
    return vertical ? frame.x + ((event.clientX - box.left) / box.width) * frame.width : frame.y + ((event.clientY - box.top) / box.height) * frame.height;
  };
  const drag = (event: Press<SVGElement>, wallId: string) => {
    const range = wallRange(plan, shell, wallId);
    if (event.button !== 0 || !range) return;
    event.preventDefault();
    const { vertical, line } = spanOf(plan.walls.find((w) => w.id === wallId)!);
    const start = wallAt(event, vertical);
    let next: Interior | null = null;
    const move = (e: PointerEvent) => {
      next = moveWall(plan, shell, wallId, snapped(clamp(line + wallAt(e, vertical) - start, range)));
      setLive({ plan: next, wallId });
    };
    const end = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      setLive(null);
      if (next && e.type === "pointerup") onEdit(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const nudge = (event: KeyboardEvent, wallId: string) => {
    const { vertical, line } = spanOf(plan.walls.find((w) => w.id === wallId)!);
    const by = { ArrowLeft: vertical ? -1 : 0, ArrowRight: vertical ? 1 : 0, ArrowUp: vertical ? 0 : -1, ArrowDown: vertical ? 0 : 1 }[event.key] ?? 0;
    const range = wallRange(plan, shell, wallId);
    if (by === 0 || !range) return;
    event.preventDefault();
    onEdit(moveWall(plan, shell, wallId, clamp(line + by * STEP, range)));
  };

  const slide = (event: Press<HTMLElement>) => {
    event.preventDefault();
    const box = container.current!.getBoundingClientRect();
    const move = (e: PointerEvent) => setSplit(clamp(((e.clientX - box.left) / box.width) * 100, [0, 100]));
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return (
    <div ref={container} className="lp-sheet relative select-none" style={{ aspectRatio: `${frame.width} / ${frame.height}`, "--split": `${parted ? split : 100}%` } as CSSProperties} data-ready={ready}>
      {webgl && near && (
        <div className="lp-sheet-model absolute inset-0">
          <UnitScene shell={shell} plan={shown} settled={plan} rooms={rooms} frame={frame} onReady={() => setReady(true)} />
        </div>
      )}
      <svg viewBox={viewBox} aria-hidden className="lp-sheet-plan absolute inset-0 size-full bg-white">
        <FloorPatterns id={patterns} />
        {rooms.map((room) => (
          <RoomFloor key={room.id} room={room} patternId={patterns} />
        ))}
        <Pieces items={shown.items} />
        <Envelope shell={shell} />
        <EntranceLeaf shell={shell} />
        <Walls plan={shown} />
        {built.map((span) => (
          <line key={keyOf(span)} {...ends(span)} pathLength={1} className="lp-new-wall" stroke="#1d5bbf" strokeWidth={0.1} />
        ))}
        <FormerWalls spans={former} />
      </svg>
      <svg ref={svg} viewBox={viewBox} className="absolute inset-0 size-full" role="group" aria-label={`Plan du logement, ${rooms.length} pièces`}>
        {rooms.map((room) => {
          const width = room.bounds.x1 - room.bounds.x0;
          const size = Math.min(0.25, Math.max(0.15, (width / room.name.length) * 1.4));
          return (
            <text key={room.id} x={room.center.x} y={room.center.y} textAnchor="middle" fontSize={size} fontWeight={700} fill="#0c2142" stroke="#fff" strokeOpacity={0.9} strokeWidth={size * 0.3} paintOrder="stroke" strokeLinejoin="round">
              {room.name}
              <tspan x={room.center.x} dy={size * 1.2} fontWeight={500} className="tabular-nums">
                {formatArea(Math.round(room.area * 10) / 10)}
              </tspan>
            </text>
          );
        })}
        {plan.walls
          .filter((wall) => !wallLock(plan, wall.id))
          .map((wall) => {
            const span = spanOf(shown.walls.find((w) => w.id === wall.id) ?? wall);
            const range = wallRange(plan, shell, wall.id);
            if (!range || range[1] - range[0] < STEP || lengthOf(span) < 0.8) return null;
            const middle = (span.from + span.to) / 2;
            const [cx, cy] = span.vertical ? [span.line, middle] : [middle, span.line];
            return (
              <g
                key={wall.id}
                role="slider"
                tabIndex={0}
                aria-label="Cloison à déplacer"
                aria-orientation={span.vertical ? "horizontal" : "vertical"}
                aria-valuemin={range[0]}
                aria-valuemax={range[1]}
                aria-valuenow={span.line}
                aria-valuetext={rooms.map((r) => `${r.name} ${formatArea(Math.round(r.area * 10) / 10)}`).join(", ")}
                className="lp-grip"
                data-active={live?.wallId === wall.id}
                style={{ cursor: span.vertical ? "ew-resize" : "ns-resize", touchAction: "none" }}
                onPointerDown={(event) => drag(event, wall.id)}
                onKeyDown={(event) => nudge(event, wall.id)}
              >
                <line {...ends(span)} stroke="transparent" strokeWidth={0.42} />
                <line {...ends(span)} className="lp-grip-wall" stroke="#1d5bbf" strokeWidth={0.12} />
                <g transform={`translate(${cx} ${cy}) rotate(${span.vertical ? 0 : 90})`}>
                  <circle r={0.17} fill="#1d5bbf" stroke="#fff" strokeWidth={0.04} />
                  <path d="M-.05-.07-.12 0l.07.07M.05-.07.12 0 .05.07" fill="none" stroke="#fff" strokeWidth={0.035} strokeLinecap="round" strokeLinejoin="round" />
                </g>
              </g>
            );
          })}
      </svg>
      {parted && (
        <div
          role="slider"
          tabIndex={0}
          aria-label="Curseur entre le plan et la maquette 3D"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split)}
          aria-valuetext={`${Math.round(split)} % de plan`}
          onPointerDown={slide}
          onKeyDown={(event) => {
            const by = { ArrowLeft: -5, ArrowRight: 5 }[event.key];
            if (!by) return;
            event.preventDefault();
            setSplit(clamp(split + by, [0, 100]));
          }}
          className="lp-divider"
        >
          <span className="lp-divider-tab">
            <span>Plan</span>
            <MoveHorizontal className="size-4" aria-hidden />
            <span>3D</span>
          </span>
        </div>
      )}
    </div>
  );
}

const keyOf = ({ vertical, line, from, to }: Span) => `${vertical}-${line}-${from}-${to}`;
const ends = ({ vertical, line, from, to }: Span): SVGProps<SVGLineElement> => (vertical ? { x1: line, x2: line, y1: from, y2: to } : { x1: from, x2: to, y1: line, y2: line });

/** Les meubles : ceux qui restent glissent à leur nouvelle place. */
function Pieces({ items }: { items: readonly Item[] }) {
  // Les tapis d'abord : le reste est posé dessus.
  const sorted = [...items].sort((a, b) => Number(Boolean(FURNITURE[b.type].flat)) - Number(Boolean(FURNITURE[a.type].flat)));
  return sorted.map(({ id, type, x, y, rotation }) => (
    <g key={id} className="lp-piece" style={{ transform: `translate(${x}px, ${y}px) rotate(${rotation}deg)` }}>
      <FurnitureSymbol type={type} />
    </g>
  ));
}
