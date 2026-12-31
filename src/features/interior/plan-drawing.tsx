import { memo, useId, type ReactNode } from "react";
import {
  edgeArea,
  edgesOf,
  FLOOR_LABELS,
  fixtureArea,
  isAcross,
  openingLine,
  FURNITURE,
  placeDoors,
  solidWalls,
  type Area,
  type Fixture,
  type FloorFinish,
  type Interior,
  type Item,
  type PlacedDoor,
  type Room,
  type Shell,
  type ShellOpening,
  type Span,
} from "@/domain/interior";
import { FurnitureSymbol } from "./furniture-symbol";
import { PLAN_FLOORS } from "./colors";

/** Épaisseur dessinée des murs extérieurs et mitoyens, en mètres. */
export const OUTER = 0.22;
const INK = "#1b2738";
/** Portes et débattements : plus légers que les murs, plus présents que le mobilier. */
const LEAF = "#5d6878";

export const rect = (a: Area) => ({ x: a.x0, y: a.y0, width: a.x1 - a.x0, height: a.y1 - a.y0 });

/** Motifs discrets : un sol en carrelage ou en parquet se reconnaît sur le plan. */
export function FloorPatterns({ id }: { id: string }) {
  const stroke = { stroke: "#0e1b2e", strokeOpacity: 0.11, strokeWidth: 0.008, fill: "none" };
  const patterns: Record<Exclude<FloorFinish, "carpet">, { size: [number, number]; d: string }> = {
    oak: { size: [1.6, 0.4], d: "M0 0H1.6M0 .2H1.6M.5 0V.2M1.3 .2V.4" },
    walnut: { size: [1.6, 0.3], d: "M0 0H1.6M0 .15H1.6M.5 0V.15M1.3 .15V.3" },
    tile: { size: [0.45, 0.45], d: "M0 0H.45M0 0V.45" },
    stone: { size: [0.8, 0.8], d: "M0 0H.8M0 .4H.8M0 0V.4M.4 .4V.8" },
  };
  return (
    <defs>
      {Object.entries(patterns).map(([name, { size, d }]) => (
        <pattern key={name} id={`${id}-${name}`} width={size[0]} height={size[1]} patternUnits="userSpaceOnUse">
          <path d={d} {...stroke} />
        </pattern>
      ))}
    </defs>
  );
}

export const RoomFloor = memo(function RoomFloor({ room, patternId, selected = false }: { room: Room; patternId?: string; selected?: boolean }) {
  return (
    <>
      {room.cells.map((c, i) => (
        <g key={i}>
          {/* Un léger débord évite les traits blancs entre deux rectangles voisins. */}
          <rect {...rect({ x0: c.x0 - 0.005, y0: c.y0 - 0.005, x1: c.x1 + 0.005, y1: c.y1 + 0.005 })} fill={selected ? "#dce8fb" : PLAN_FLOORS[room.floor]} />
          {patternId && room.floor !== "carpet" && <rect {...rect(c)} fill={`url(#${patternId}-${room.floor})`} />}
        </g>
      ))}
      {patternId && <title>{`${room.name}, ${FLOOR_LABELS[room.floor].toLowerCase()}`}</title>}
    </>
  );
});

export const itemTransform = ({ x, y, rotation }: Pick<Item, "x" | "y" | "rotation">) => `translate(${x} ${y}) rotate(${rotation})`;

export const Furniture = memo(function Furniture({ items }: { items: readonly Item[] }) {
  // Les tapis d'abord : le reste est posé dessus.
  const sorted = [...items].sort((a, b) => Number(Boolean(FURNITURE[b.type].flat)) - Number(Boolean(FURNITURE[a.type].flat)));
  return (
    <>
      {sorted.map((item) => (
        <g key={item.id} transform={itemTransform(item)}>
          <FurnitureSymbol type={item.type} />
        </g>
      ))}
    </>
  );
});

/** Le battant d'une porte et l'arc de son débattement, dans le repère de la cloison. */
export function DoorLeaf({ placed: { door, span, from, to } }: { placed: PlacedDoor }) {
  const { kind, hinge, swing, width } = door;
  const point = (along: number, across: number) => (span.vertical ? `${span.line + across} ${along}` : `${along} ${span.line + across}`);
  const style = { stroke: LEAF, strokeWidth: 0.02, fill: "none" };
  if (kind === "opening") return <path d={`M${point(from, 0)} L${point(to, 0)}`} {...style} strokeDasharray="0.06 0.08" strokeWidth={0.014} />;
  if (kind === "sliding") {
    const slide = hinge === "start" ? -1 : 1;
    return (
      <path
        d={`M${point(from, 0)} L${point(to, 0)} M${point(from + slide * width * 0.7, 0.06 * swing)} L${point(to + slide * width * 0.7, 0.06 * swing)}`}
        {...style}
      />
    );
  }
  const [pivot, edge] = hinge === "start" ? [from, to] : [to, from];
  // Le sens de l'arc dépend du côté des gonds, du côté d'ouverture et de l'axe de la cloison.
  const sweep = (hinge === "start") === (swing === 1) ? 1 : 0;
  return (
    <>
      <path d={`M${point(edge, 0)} A${width} ${width} 0 0 ${span.vertical ? 1 - sweep : sweep} ${point(pivot, swing * width)}`} {...style} strokeWidth={0.01} strokeOpacity={0.6} />
      <path d={`M${point(pivot, 0)} L${point(pivot, swing * width)}`} {...style} strokeWidth={0.03} />
    </>
  );
}

/** Une ouverture dans un mur extérieur, sous forme de rectangle dans l'épaisseur du mur. */
export function openingArea(shell: Pick<Shell, "width" | "depth">, o: ShellOpening): Area {
  const [a, b] = [o.at - o.width / 2, o.at + o.width / 2];
  const line = openingLine(shell, o);
  switch (o.side) {
    case "front":
      return { x0: a, x1: b, y0: line - OUTER, y1: line };
    case "back":
      return { x0: a, x1: b, y0: line, y1: line + OUTER };
    case "left":
      return { x0: line - OUTER, x1: line, y0: a, y1: b };
    case "right":
      return { x0: line, x1: line + OUTER, y0: a, y1: b };
  }
}

/** Les murs que l'on ne peut pas modifier : façade, murs mitoyens, palier, fenêtres et porte d'entrée. */
export const Envelope = memo(function Envelope({ shell }: { shell: Shell }) {
  const { width: w, depth: d, voids } = shell;
  return (
    <g>
      {voids.length === 0 ? (
        <path
          d={`M${-OUTER} ${-OUTER} H${w + OUTER} V${d + OUTER} H${-OUTER} Z M0 0 V${d} H${w} V0 Z`}
          fill={INK}
          fillRule="evenodd"
        />
      ) : (
        // Un trait très fin de la même couleur évite les jours entre deux murs.
        edgesOf(shell).map((edge, i) => <rect key={i} {...rect(edgeArea(edge, OUTER))} fill={INK} stroke={INK} strokeWidth={0.008} />)
      )}
      {shell.openings.map((o, i) => {
        const area = openingArea(shell, o);
        const horizontal = isAcross(o.side);
        const middle = horizontal ? (area.y0 + area.y1) / 2 : (area.x0 + area.x1) / 2;
        // Le vitrage : deux traits fins, comme sur un plan d'architecte.
        const panes = [middle - 0.025, middle + 0.025];
        if (o.kind === "entrance") return <rect key={i} {...rect(area)} fill="#ffffff" />;
        return (
          <g key={i}>
            <rect {...rect(area)} fill="#ffffff" stroke={INK} strokeWidth={0.016} />
            <path d={panes.map((at) => (horizontal ? `M${area.x0} ${at} H${area.x1}` : `M${at} ${area.y0} V${area.y1}`)).join(" ")} stroke={INK} strokeWidth={0.014} />
          </g>
        );
      })}
    </g>
  );
});

/** Le battant de la porte palière, qui s'ouvre vers l'intérieur. */
export function EntranceLeaf({ shell }: { shell: Shell }) {
  const o = shell.openings.find((e) => e.kind === "entrance");
  if (!o) return null;
  const [a, b] = [o.at - o.width / 2, o.at + o.width / 2];
  const r = o.width;
  const line = openingLine(shell, o);
  const d = {
    front: `M${a} ${line} V${line + r} A${r} ${r} 0 0 0 ${b} ${line}`,
    back: `M${a} ${line} V${line - r} A${r} ${r} 0 0 1 ${b} ${line}`,
    left: `M${line} ${a} H${line + r} A${r} ${r} 0 0 1 ${line} ${b}`,
    right: `M${line} ${a} H${line - r} A${r} ${r} 0 0 0 ${line} ${b}`,
  }[o.side];
  return <path d={d} stroke={LEAF} strokeWidth={0.02} fill="none" />;
}

export const Walls = memo(function Walls({ plan }: { plan: Pick<Interior, "walls" | "doors"> }) {
  return (
    <>
      {solidWalls(plan).map((area, i) => (
        <rect key={i} {...rect(area)} fill={INK} />
      ))}
      {placeDoors(plan).map((placed) => (
        <DoorLeaf key={placed.door.id} placed={placed} />
      ))}
    </>
  );
});

/** Un poteau : plein, comme un mur. Une gaine : un rectangle barré d'une croix. */
export function FixtureSymbol({ fixture }: { fixture: Fixture }) {
  const a = fixtureArea(fixture);
  if (fixture.kind === "column") return <rect {...rect(a)} fill={INK} />;
  return (
    <g stroke={INK} strokeWidth={0.025}>
      <rect {...rect(a)} fill="#eceff3" />
      <path d={`M${a.x0} ${a.y0} L${a.x1} ${a.y1} M${a.x1} ${a.y0} L${a.x0} ${a.y1}`} />
    </g>
  );
}
export const Fixtures = memo(function Fixtures({ fixtures }: { fixtures: readonly Fixture[] }) {
  return fixtures.map((fixture) => <FixtureSymbol key={fixture.id} fixture={fixture} />);
});

/** Les cloisons d'avant, en pointillé : on voit ce qui a bougé. */
export const FormerWalls = memo(function FormerWalls({ spans }: { spans: readonly Span[] }) {
  return (
    <g pointerEvents="none" stroke="#c2410c" strokeWidth={0.05} strokeDasharray="0.16 0.1" fill="none">
      {spans.map(({ vertical, line, from, to }) => (
        <path key={`${vertical}-${line}-${from}`} d={vertical ? `M${line} ${from} V${to}` : `M${from} ${line} H${to}`} />
      ))}
    </g>
  );
});

/** Autour du logement : la place du balcon et des cotes. */
export const marginOf = (shell: Shell) => ({ side: 1, top: shell.outdoor.kind === "railing" || shell.outdoor.kind === "none" ? 1.1 : 2.2, bottom: 1.3 });

/** Le plan en image : pour comparer, et en vignette. `framed` : même cadrage que l'éditeur. */
export function PlanPicture({ shell, plan, rooms, framed = false, className, label, children }: {
  shell: Shell;
  plan: Interior;
  rooms: readonly Room[];
  framed?: boolean;
  className?: string;
  /** Ce que montre l'image. Absent : elle est décorative. */
  label?: string;
  children?: ReactNode;
}) {
  const patternId = useId();
  const pad = OUTER + 0.05;
  const margin = framed ? marginOf(shell) : { side: pad, top: pad, bottom: pad };
  return (
    <svg
      viewBox={`${-margin.side} ${-margin.top} ${shell.width + 2 * margin.side} ${shell.depth + margin.top + margin.bottom}`}
      className={className}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {framed && <FloorPatterns id={patternId} />}
      {rooms.map((room) => (
        <RoomFloor key={room.id} room={room} patternId={framed ? patternId : undefined} />
      ))}
      <Furniture items={plan.items} />
      <Envelope shell={shell} />
      <EntranceLeaf shell={shell} />
      <Walls plan={plan} />
      <Fixtures fixtures={plan.fixtures} />
      {children}
    </svg>
  );
}
