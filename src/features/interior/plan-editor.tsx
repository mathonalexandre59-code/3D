"use client";

import { clsx } from "clsx";
import { useEffect, useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { removedSpans } from "@/domain/design";
import {
  addDoor,
  addFixture,
  addItem,
  clamp,
  drawWall,
  FIXTURE_LABELS,
  fixtureArea,
  FURNITURE,
  FURNITURE_TYPES,
  gapsBeside,
  isBearing,
  itemArea,
  lengthOf,
  moveDoor,
  moveFixture,
  moveItem,
  moveWall,
  placeDoors,
  pointOn,
  resizeWall,
  roomAt,
  roomsBeside,
  sectionsOf,
  snapSpan,
  spanOf,
  turnItem,
  wallLock,
  wallOf,
  wallArea,
  type FurnitureType,
  type Interior,
  type Point,
  type Span,
} from "@/domain/interior";
import { formatArea, formatNumber } from "@/domain/program";
import { FurnitureSymbol } from "./furniture-symbol";
import { DoorLeaf, EntranceLeaf, Envelope, FixtureSymbol, FloorPatterns, FormerWalls, itemTransform, marginOf, rect, RoomFloor, Walls } from "./plan-drawing";
import type { OpenStudio, Selection } from "./use-studio";

const BLUE = "#1d5bbf";
/** Pas de déplacement : les cotes restent rondes. */
const STEP = 0.05;
const round = (v: number) => Math.round(v / STEP) * STEP;
/** « 3,42 m » */
export const meters = (value: number) => `${formatNumber(Math.round(value * 100) / 100)} m`;

export const DRAG_TYPE = "application/x-archi-meuble";

type Drag =
  | { kind: "pan"; start: { x: number; y: number }; center: Point }
  | { kind: "draw"; from: Point }
  | { kind: "item" | "wall" | "door" | "fixture"; id: string; from: Point; plan: Interior; origin: Point; moved: boolean }
  | { kind: "end"; id: string; end: "from" | "to"; plan: Interior };

/** Le plan vu de dessus, que l'on modifie à la souris, au doigt ou au clavier. */
export function PlanEditor({ studio }: { studio: OpenStudio }) {
  const { shell, plan, settled, rooms, selection, tool } = studio;
  const patternId = useId();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const [sketch, setSketch] = useState<Span | null>(null);
  const [size, setSize] = useState({ width: 900, height: 600 });
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState<Point | null>(null);

  // Cadre : le logement, son balcon et les cotes.
  const margin = marginOf(shell);
  const full = { width: shell.width + 2 * margin.side, height: shell.depth + margin.top + margin.bottom };
  const base = Math.min(size.width / full.width, size.height / full.height);
  /** Pixels par mètre : les textes et les poignées gardent la même taille à l'écran. */
  const scale = base * zoom;
  const px = (n: number) => n / scale;
  const view = { width: size.width / scale, height: size.height / scale };
  const middle = center ?? { x: shell.width / 2, y: (shell.depth + margin.bottom - margin.top) / 2 };
  const viewBox = `${middle.x - view.width / 2} ${middle.y - view.height / 2} ${view.width} ${view.height}`;

  useEffect(() => {
    const element = svg.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(element);
    // La molette zoome sur le plan au lieu de faire défiler la page.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setZoom((z) => clamp(z * Math.exp(-event.deltaY * 0.0012), 1, 6));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener("wheel", onWheel);
    };
  }, []);

  const toPlan = (event: { clientX: number; clientY: number }): Point => {
    const box = svg.current!.getBoundingClientRect();
    return {
      x: middle.x + (event.clientX - box.left - box.width / 2) / scale,
      y: middle.y + (event.clientY - box.top - box.height / 2) / scale,
    };
  };

  // ───────────── Gestes ─────────────

  const grab = (event: ReactPointerEvent, next: Drag) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    svg.current!.setPointerCapture(event.pointerId);
    drag.current = next;
  };
  const isSelected = (type: Selection["type"], id: string) => selection?.type === type && selection.id === id;

  const onBackground = (event: ReactPointerEvent) => {
    const at = toPlan(event);
    if (tool === "wall") return grab(event, { kind: "draw", from: { x: clamp(at.x, 0, shell.width), y: clamp(at.y, 0, shell.depth) } });
    if (tool === "column" || tool === "shaft") {
      const added = addFixture(settled, shell, tool, { x: round(at.x), y: round(at.y) });
      if (!added) return;
      studio.edit(added.plan);
      studio.select({ type: "fixture", id: added.fixtureId });
      return studio.setTool("select");
    }
    const room = roomAt(rooms, at);
    studio.select(room ? { type: "room", id: room.id } : null);
    grab(event, { kind: "pan", start: { x: event.clientX, y: event.clientY }, center: middle });
  };

  const onMove = (event: ReactPointerEvent) => {
    const current = drag.current;
    if (!current) return;
    const at = toPlan(event);
    switch (current.kind) {
      case "pan":
        if (zoom > 1) {
          setCenter({
            x: clamp(current.center.x - (event.clientX - current.start.x) / scale, 0, shell.width),
            y: clamp(current.center.y - (event.clientY - current.start.y) / scale, 0, shell.depth),
          });
        }
        return;
      case "draw":
        return setSketch(snapSpan(settled, shell, current.from, at));
      case "end": {
        const wall = current.plan.walls.find((w) => w.id === current.id)!;
        return studio.preview(resizeWall(current.plan, shell, current.id, current.end, round(spanOf(wall).vertical ? at.y : at.x)));
      }
    }
    const [dx, dy] = [at.x - current.from.x, at.y - current.from.y];
    // Un simple clic, même un peu tremblé, ne déplace rien.
    if (!current.moved && Math.hypot(dx, dy) * scale < 4) return;
    current.moved = true;
    const to = { x: current.origin.x + dx, y: current.origin.y + dy };
    if (current.kind === "item") return studio.preview(moveItem(current.plan, shell, current.id, { x: round(to.x), y: round(to.y) }));
    if (current.kind === "fixture") return studio.preview(moveFixture(current.plan, shell, current.id, { x: round(to.x), y: round(to.y) }));
    if (current.kind === "door") {
      const placed = placeDoors(current.plan).find((d) => d.door.id === current.id)!;
      return studio.preview(moveDoor(current.plan, current.id, round(placed.span.vertical ? to.y : to.x)));
    }
    const wall = current.plan.walls.find((w) => w.id === current.id)!;
    studio.preview(moveWall(current.plan, shell, current.id, round(spanOf(wall).vertical ? to.x : to.y)));
  };

  const onEnd = () => {
    const current = drag.current;
    drag.current = null;
    if (current?.kind === "draw") {
      const drawn = sketch && drawWall(settled, sketch);
      setSketch(null);
      if (!drawn) return;
      studio.edit(drawn.plan);
      studio.setTool("select");
      studio.select({ type: "wall", id: drawn.wallId, along: (sketch.from + sketch.to) / 2 });
      return;
    }
    if (current && current.kind !== "pan") studio.edit(plan);
  };

  const onCancel = () => {
    drag.current = null;
    setSketch(null);
    studio.preview(null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const arrows: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const step = arrows[event.key];
    if (!step || !selection || selection.type === "room") return;
    event.preventDefault();
    const by = event.shiftKey ? 0.5 : 0.1;
    if (selection.type === "item") {
      const item = settled.items.find((i) => i.id === selection.id);
      if (item) studio.edit(moveItem(settled, shell, item.id, { x: item.x + step.x * by, y: item.y + step.y * by }, false));
    } else if (selection.type === "fixture") {
      const fixture = settled.fixtures.find((f) => f.id === selection.id);
      if (fixture) studio.edit(moveFixture(settled, shell, fixture.id, { x: fixture.x + step.x * by, y: fixture.y + step.y * by }, false));
    } else if (selection.type === "wall") {
      const wall = settled.walls.find((w) => w.id === selection.id);
      if (!wall) return;
      const { vertical, line } = spanOf(wall);
      studio.edit(moveWall(settled, shell, wall.id, line + (vertical ? step.x : step.y) * by));
    } else {
      const placed = placeDoors(settled).find((d) => d.door.id === selection.id);
      if (placed) studio.edit(moveDoor(settled, selection.id, (placed.from + placed.to) / 2 + (placed.span.vertical ? step.y : step.x) * by));
    }
  };

  const onDrop = (event: DragEvent) => {
    const type = event.dataTransfer.getData(DRAG_TYPE) as FurnitureType;
    if (!FURNITURE_TYPES.includes(type)) return;
    event.preventDefault();
    const at = toPlan(event);
    const added = addItem(settled, shell, type, roomAt(rooms, at)?.id);
    if (!added) return;
    studio.edit(moveItem(added.plan, shell, added.itemId, at));
    studio.select({ type: "item", id: added.itemId });
  };

  // ───────────── Ce qui est dessiné ─────────────

  const doors = useMemo(() => placeDoors(plan), [plan]);
  const sections = useMemo(
    () =>
      plan.walls.flatMap((wall) =>
        sectionsOf(plan.walls, wall).map((span) => {
          const along = (span.from + span.to) / 2;
          const beside = roomsBeside(rooms, { span, center: pointOn(span, along) });
          return { wall, span, along, label: beside.map((r) => r?.name ?? "extérieur").join(" et ") };
        }),
      ),
    [plan.walls, rooms],
  );
  const selectedWall = selection?.type === "wall" ? plan.walls.find((w) => w.id === selection.id) : undefined;
  const selectedSection = selection?.type === "wall" ? (sections.find((s) => s.wall.id === selection.id && selection.along >= s.span.from && selection.along <= s.span.to) ?? sections.find((s) => s.wall.id === selection.id)) : undefined;
  const items = [...plan.items].sort((a, b) => Number(Boolean(FURNITURE[b.type].flat)) - Number(Boolean(FURNITURE[a.type].flat)));
  const sketchWall = sketch && wallOf("trace", sketch);
  const former = useMemo(() => (studio.dirty ? removedSpans(studio.saved.plan, plan) : []), [studio.dirty, studio.saved.plan, plan]);

  return (
    <svg
      ref={svg}
      viewBox={viewBox}
      role="group"
      aria-label={`Plan du logement ${shell.label}`}
      onPointerDown={onBackground}
      onPointerMove={onMove}
      onPointerUp={onEnd}
      onPointerCancel={onCancel}
      onKeyDown={onKeyDown}
      onDragOver={(event) => event.dataTransfer.types.includes(DRAG_TYPE) && event.preventDefault()}
      onDrop={onDrop}
      className={clsx("h-full w-full touch-none select-none", tool === "select" || tool === "door" ? "cursor-default" : "cursor-crosshair")}
    >
      <FloorPatterns id={patternId} />
      <Outdoor studio={studio} px={px} />
      {rooms.map((room) => (
        <g key={room.id}>
          <RoomFloor room={room} patternId={patternId} selected={isSelected("room", room.id)} />
        </g>
      ))}

      {items.map((item) => (
        <g
          key={item.id}
          transform={itemTransform(item)}
          role="button"
          tabIndex={0}
          aria-label={FURNITURE[item.type].label}
          aria-pressed={isSelected("item", item.id)}
          className={clsx("outline-none", tool === "select" && "cursor-grab")}
          onFocus={(event) => event.target.matches(":focus-visible") && studio.select({ type: "item", id: item.id })}
          onPointerDown={(event) => {
            if (tool !== "select") return;
            studio.select({ type: "item", id: item.id });
            grab(event, { kind: "item", id: item.id, from: toPlan(event), origin: item, plan: settled, moved: false });
          }}
          onDoubleClick={() => studio.edit(turnItem(settled, shell, item.id))}
        >
          <rect
            x={-FURNITURE[item.type].width / 2}
            y={-FURNITURE[item.type].depth / 2}
            width={FURNITURE[item.type].width}
            height={FURNITURE[item.type].depth}
            fill="transparent"
          />
          <FurnitureSymbol type={item.type} />
          <title>{FURNITURE[item.type].label}</title>
        </g>
      ))}

      <Envelope shell={shell} />
      <EntranceLeaf shell={shell} />
      <FormerWalls spans={former} />
      <Walls plan={plan} />

      {/* Zones sensibles des cloisons, plus larges que le trait pour être faciles à attraper. */}
      {sections.map(({ wall, span, along, label }) => (
        <line
          key={`${wall.id}-${span.from}`}
          {...(span.vertical ? { x1: span.line, x2: span.line, y1: span.from, y2: span.to } : { x1: span.from, x2: span.to, y1: span.line, y2: span.line })}
          stroke={selectedSection?.wall.id === wall.id ? BLUE : "transparent"}
          strokeOpacity={selectedSection?.wall.id === wall.id ? (selectedSection.span.from === span.from ? 1 : 0.35) : 1}
          strokeWidth={selectedSection?.wall.id === wall.id ? 0.1 : Math.max(0.16, px(14))}
          pointerEvents="stroke"
          role="button"
          tabIndex={0}
          aria-label={`${isBearing(wall) ? "Mur porteur" : "Cloison"} entre ${label}`}
          aria-pressed={selectedSection?.wall.id === wall.id && selectedSection.span.from === span.from}
          className={clsx("outline-none", tool === "door" ? "cursor-copy" : tool === "select" && (wallLock(plan, wall.id) ? "cursor-pointer" : span.vertical ? "cursor-ew-resize" : "cursor-ns-resize"))}
          onFocus={(event) => event.target.matches(":focus-visible") && studio.select({ type: "wall", id: wall.id, along })}
          onPointerDown={(event) => {
            if (tool !== "select" && tool !== "door") return;
            const at = toPlan(event);
            const position = span.vertical ? at.y : at.x;
            if (tool === "door") {
              event.stopPropagation();
              const added = addDoor(settled, wall.id, position);
              if (!added) return;
              studio.edit(added.plan);
              studio.select({ type: "door", id: added.doorId });
              studio.setTool("select");
              return;
            }
            studio.select({ type: "wall", id: wall.id, along: position });
            grab(event, { kind: "wall", id: wall.id, from: at, origin: pointOn(span, position), plan: settled, moved: false });
          }}
        />
      ))}

      {doors.map((placed) => {
        const { door, span, from, to, center: at } = placed;
        const beside = roomsBeside(rooms, placed).map((r) => r?.name ?? "extérieur");
        const selected = isSelected("door", door.id);
        return (
          <g key={door.id}>
            {selected && (
              <g stroke={BLUE}>
                <DoorLeaf placed={placed} />
              </g>
            )}
            <rect
              {...(span.vertical ? { x: span.line - 0.1, y: from, width: 0.2, height: to - from } : { x: from, y: span.line - 0.1, width: to - from, height: 0.2 })}
              fill={BLUE}
              fillOpacity={selected ? 0.3 : 0}
              stroke={BLUE}
              strokeOpacity={selected ? 1 : 0}
              strokeWidth={px(1.5)}
              role="button"
              tabIndex={0}
              aria-label={`${door.kind === "opening" ? "Passage" : "Porte"} entre ${beside.join(" et ")}`}
              aria-pressed={selected}
              className={clsx("outline-none", tool === "select" && "cursor-grab")}
              onFocus={(event) => event.target.matches(":focus-visible") && studio.select({ type: "door", id: door.id })}
              onPointerDown={(event) => {
                if (tool !== "select") return;
                studio.select({ type: "door", id: door.id });
                grab(event, { kind: "door", id: door.id, from: toPlan(event), origin: at, plan: settled, moved: false });
              }}
            />
          </g>
        );
      })}

      {plan.fixtures.map((fixture) => {
        const selected = isSelected("fixture", fixture.id);
        const area = fixtureArea(fixture);
        const pad = px(3);
        return (
          <g
            key={fixture.id}
            role="button"
            tabIndex={0}
            aria-label={FIXTURE_LABELS[fixture.kind]}
            aria-pressed={selected}
            className={clsx("outline-none", tool === "select" && "cursor-grab")}
            onFocus={(event) => event.target.matches(":focus-visible") && studio.select({ type: "fixture", id: fixture.id })}
            onPointerDown={(event) => {
              if (tool !== "select") return;
              studio.select({ type: "fixture", id: fixture.id });
              grab(event, { kind: "fixture", id: fixture.id, from: toPlan(event), origin: fixture, plan: settled, moved: false });
            }}
          >
            <FixtureSymbol fixture={fixture} />
            {/* Un poteau est petit : sa zone sensible déborde. */}
            <rect
              {...rect({ x0: area.x0 - pad, y0: area.y0 - pad, x1: area.x1 + pad, y1: area.y1 + pad })}
              fill="transparent"
              stroke={selected ? BLUE : "none"}
              strokeWidth={px(2)}
              rx={px(3)}
            />
            <title>{FIXTURE_LABELS[fixture.kind]}</title>
          </g>
        );
      })}

      <g pointerEvents="none">
        {rooms.map((room) => {
          const width = room.bounds.x1 - room.bounds.x0;
          // Une petite pièce n'a la place que d'un petit texte.
          const fits = clamp((width * scale) / (room.name.length * 6.4), 0.68, 1);
          const font = px(12.5 * fits);
          return (
            <text
              key={room.id}
              x={room.center.x}
              y={room.center.y}
              textAnchor="middle"
              fontSize={font}
              fontWeight={650}
              fill="#0e1b2e"
              stroke="#ffffff"
              strokeOpacity={0.88}
              strokeWidth={px(3.5)}
              paintOrder="stroke"
              strokeLinejoin="round"
            >
              {room.name}
              <tspan x={room.center.x} dy={font * 1.25} fontSize={font * 0.92} fontWeight={450} fill="#42526a">
                {formatArea(Math.round(room.area * 10) / 10)}
              </tspan>
            </text>
          );
        })}
        <Dimension from={{ x: 0, y: shell.depth + 0.95 }} to={{ x: shell.width, y: shell.depth + 0.95 }} px={px} />
        <Dimension from={{ x: -0.6, y: 0 }} to={{ x: -0.6, y: shell.depth }} px={px} />
        {selectedWall &&
          gapsBeside(plan.walls, shell, selectedWall, gaugeAt(selectedSection?.span))
            .filter((g) => g.length > 0.2)
            .map((g, i) => <Dimension key={i} from={g.from} to={g.to} px={px} active />)}
      </g>

      {selection?.type === "item" && <ItemHandles studio={studio} px={px} />}
      {selectedWall && tool === "select" && !isBearing(selectedWall) && (
        <g>
          {(["from", "to"] as const).map((end) => {
            const span = spanOf(selectedWall);
            const at = pointOn(span, span[end]);
            return (
              <circle
                key={end}
                cx={at.x}
                cy={at.y}
                r={px(7)}
                fill="#ffffff"
                stroke={BLUE}
                strokeWidth={px(2.5)}
                className={span.vertical ? "cursor-ns-resize" : "cursor-ew-resize"}
                onPointerDown={(event) => grab(event, { kind: "end", id: selectedWall.id, end, plan: settled })}
              >
                <title>Allonger ou raccourcir la cloison</title>
              </circle>
            );
          })}
        </g>
      )}

      {sketch && sketchWall && lengthOf(sketch) > 0.05 && (
        <g pointerEvents="none">
          <rect {...rect(wallArea(sketchWall))} fill={BLUE} />
          <Dimension from={shift(sketch, sketch.from)} to={shift(sketch, sketch.to)} px={px} active />
        </g>
      )}
    </svg>
  );
}

/** Où mesurer les cotes d'une cloison : près d'une extrémité, pour ne pas couvrir le nom des pièces. */
const gaugeAt = (span?: Span) => (span ? span.from + lengthOf(span) * 0.2 : 0);

/** Un point le long d'un tracé, légèrement écarté pour que la cote reste lisible. */
const shift = (span: Span, along: number): Point => {
  const p = pointOn(span, along);
  return span.vertical ? { x: p.x + 0.35, y: p.y } : { x: p.x, y: p.y + 0.35 };
};

/** Une cote : un trait entre deux points, et sa longueur. */
function Dimension({ from, to, px, active = false }: { from: Point; to: Point; px: (n: number) => number; active?: boolean }) {
  const vertical = Math.abs(from.x - to.x) < 1e-6;
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const color = active ? BLUE : "#8795aa";
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const tick = px(4);
  const cross = (p: Point) => (vertical ? `M${p.x - tick} ${p.y} H${p.x + tick}` : `M${p.x} ${p.y - tick} V${p.y + tick}`);
  return (
    <g>
      <path d={`M${from.x} ${from.y} L${to.x} ${to.y} ${cross(from)} ${cross(to)}`} stroke={color} strokeWidth={px(1.2)} fill="none" />
      <text
        x={middle.x}
        y={middle.y}
        transform={vertical ? `rotate(-90 ${middle.x} ${middle.y})` : undefined}
        dy={px(4)}
        textAnchor="middle"
        fontSize={px(12)}
        fontWeight={active ? 700 : 500}
        fill={active ? BLUE : "#607089"}
        stroke={active ? "#ffffff" : "#eef2f7"}
        strokeWidth={px(6)}
        paintOrder="stroke"
      >
        {meters(length)}
      </text>
    </g>
  );
}

/** Le balcon, la terrasse ou le garde-corps, et le nom des côtés : ils situent le logement. */
function Outdoor({ studio: { shell }, px }: { studio: OpenStudio; px: (n: number) => number }) {
  const { outdoor, width, exterior } = shell;
  const depth = outdoor.kind === "railing" ? 0.35 : 1.45;
  const label = { terrace: "Terrasse", balcony: "Balcon", railing: null }[outdoor.kind];
  const text = { fontSize: px(11.5), textAnchor: "middle" as const, fill: "#607089" };
  const entrance = shell.openings.find((o) => o.kind === "entrance")!;
  return (
    <g pointerEvents="none">
      <rect
        x={outdoor.at - outdoor.width / 2}
        y={-0.22 - depth}
        width={outdoor.width}
        height={depth}
        fill={outdoor.kind === "terrace" ? "#e4eadf" : "#e6ebf2"}
        stroke="#9fb0c4"
        strokeWidth={0.03}
      />
      {label && (
        <text x={outdoor.at} y={-0.22 - depth / 2 + px(4)} {...text}>
          {label}
        </text>
      )}
      {entrance.side === "back" && !exterior.back && (
        <text x={entrance.at} y={shell.depth + 0.42 + px(4)} {...text} fontSize={px(10.5)}>
          Entrée
        </text>
      )}
      {width > 3 && outdoor.width < width - 2 && (
        <text x={outdoor.at < width / 2 ? width - 0.9 : 0.9} y={-0.45} {...text} fontSize={px(10.5)}>
          Façade
        </text>
      )}
    </g>
  );
}

function ItemHandles({ studio, px }: { studio: OpenStudio; px: (n: number) => number }) {
  const { shell, plan, settled, selection } = studio;
  const item = plan.items.find((i) => i.id === selection?.id);
  if (!item) return null;
  const area = itemArea(item);
  const pad = px(3);
  const knob = { x: area.x1 + px(4), y: area.y0 - px(4) };
  return (
    <g>
      <rect
        {...rect({ x0: area.x0 - pad, y0: area.y0 - pad, x1: area.x1 + pad, y1: area.y1 + pad })}
        fill="none"
        stroke={BLUE}
        strokeWidth={px(2)}
        rx={px(4)}
        pointerEvents="none"
      />
      <g
        role="button"
        aria-label="Tourner le meuble"
        className="cursor-pointer"
        onPointerDown={(event) => {
          event.stopPropagation();
          studio.edit(turnItem(settled, shell, item.id));
        }}
      >
        <circle cx={knob.x} cy={knob.y} r={px(12)} fill={BLUE} />
        <path
          transform={`translate(${knob.x} ${knob.y}) scale(${px(1)})`}
          d="M4.6 -2.6 A5.3 5.3 0 1 0 5.3 1 M5.2 -5.6 V-2.4 H2"
          fill="none"
          stroke="#ffffff"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <title>Tourner (R)</title>
      </g>
    </g>
  );
}
