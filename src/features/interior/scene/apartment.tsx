"use client";

import { useThree, type ThreeEvent } from "@react-three/fiber";
import { memo, useLayoutEffect, useMemo } from "react";
import type { BufferGeometry } from "three";
import {
  fixtureArea,
  FURNITURE,
  outdoorDepth,
  placeDoors,
  spanOf,
  type Area,
  type Fixture,
  type Interior,
  type Item,
  type PlacedDoor,
  type Point,
  type Room,
  type Shell,
  type Wall,
} from "@/domain/interior";
import { PAINT_COLORS } from "../colors";
import type { Selection } from "../use-studio";
import { FurnitureModel, type FurnitureModelProps } from "./furniture-model";
import { boxesGeometry, edgeShadeGeometry, flatGeometry, panelsGeometry } from "./geometries";
import {
  boxOn,
  CEILING,
  CUT,
  DOOR_HEIGHT,
  frameOf,
  innerWalls,
  OUTER,
  outerArea,
  outerWalls,
  passage,
  stripOn,
  wallPanels,
  type Box,
} from "./structure";
import { edgeShade, floorTexture, wallMap } from "./textures";

const WALL = "#f4f3ef";
const POCHE = "#25344b";
const SELECTED = "#1d5bbf";
const FRAME = "#3a434e";

/** Un objet fabriqué à partir du plan, libéré dès qu'il est remplacé. */
function useGeometry(make: () => BufferGeometry): BufferGeometry {
  const invalidate = useThree((s) => s.invalidate);
  const geometry = useMemo(() => make(), [make]);
  useLayoutEffect(() => {
    invalidate();
    return () => geometry.dispose();
  }, [geometry, invalidate]);
  return geometry;
}

/** Un clic, et non la fin d'un glissement de la vue. */
export const isClick = (event: ThreeEvent<MouseEvent>) => event.delta < 5;
/** L'endroit du plan que désigne le pointeur. */
export const planPoint = ({ point }: { point: { x: number; z: number } }): Point => ({ x: point.x, y: point.z });

function Boxes({ boxes, color, roughness = 0.9, metalness = 0, ...rest }: {
  boxes: Box[];
  color: string;
  roughness?: number;
  metalness?: number;
  castShadow?: boolean;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
}) {
  const geometry = useGeometry(useMemo(() => () => boxesGeometry(boxes), [boxes]));
  return (
    <mesh geometry={geometry} receiveShadow {...rest}>
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />
    </mesh>
  );
}

/** Le dessus des murs coupés, foncé comme sur un plan d'architecte. */
function Caps({ boxes, color = POCHE }: { boxes: Box[]; color?: string }) {
  const areas = useMemo(
    () =>
      boxes
        .filter(({ at, size }) => at[1] + size[1] / 2 > CUT - 0.001)
        .map(({ at, size }): Area => ({ x0: at[0] - size[0] / 2, x1: at[0] + size[0] / 2, y0: at[2] - size[2] / 2, y1: at[2] + size[2] / 2 })),
    [boxes],
  );
  const geometry = useGeometry(useMemo(() => () => flatGeometry(areas, CUT + 0.003), [areas]));
  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
  );
}

interface RoomModelProps {
  room: Room;
  shell: Shell;
  planWalls: Wall[];
  doors: PlacedDoor[];
  height: number;
  onFloor: (event: ThreeEvent<MouseEvent>, room: Room) => void;
  onWall: (event: ThreeEvent<MouseEvent>, room: Room) => void;
}

const RoomModel = memo(function RoomModel({ room, shell, planWalls, doors, height, onFloor, onWall }: RoomModelProps) {
  const inside = height === CEILING;
  /** Pièce d'eau : murs carrelés. */
  const wet = room.kind === "bathroom" || room.kind === "toilet";
  const panels = useMemo(() => wallPanels(room, shell, planWalls, doors, height), [room, shell, planWalls, doors, height]);
  const skirting = useMemo(() => panels.filter((p) => p.bottom === 0).map((p) => boxOn(stripOn(p, 0.014), 0, 0.075)), [panels]);
  const floor = useGeometry(useMemo(() => () => flatGeometry(room.cells, 0), [room.cells]));
  const walls = useGeometry(useMemo(() => () => panelsGeometry(panels), [panels]));
  const floorShade = useGeometry(useMemo(() => () => edgeShadeGeometry(panels.filter((p) => p.bottom === 0), 0.004, 0.55, true), [panels]));
  return (
    <group>
      <mesh geometry={floor} receiveShadow onClick={(event) => onFloor(event, room)}>
        <meshStandardMaterial map={floorTexture(room.floor)} roughness={room.floor === "carpet" ? 1 : 0.58} />
      </mesh>
      <mesh geometry={floorShade} renderOrder={1}>
        <meshBasicMaterial map={edgeShade()} transparent depthWrite={false} />
      </mesh>
      <mesh geometry={walls} receiveShadow onClick={(event) => onWall(event, room)}>
        <meshStandardMaterial map={wallMap(wet)} color={PAINT_COLORS[room.paint]} roughness={wet ? 0.35 : 0.94} />
      </mesh>
      <Boxes boxes={skirting} color="#fbfaf7" roughness={0.6} />
      {inside && <Ceiling room={room} panels={panels} />}
    </group>
  );
});

function Ceiling({ room, panels }: { room: Room; panels: ReturnType<typeof wallPanels> }) {
  const ceiling = useGeometry(useMemo(() => () => flatGeometry(room.cells, CEILING, false), [room.cells]));
  const shade = useGeometry(useMemo(() => () => edgeShadeGeometry(panels.filter((p) => p.top === CEILING), CEILING - 0.004, 0.5, false), [panels]));
  return (
    <>
      <mesh geometry={ceiling}>
        <meshLambertMaterial color="#fdfcfa" />
      </mesh>
      <mesh geometry={shade} renderOrder={1}>
        <meshBasicMaterial map={edgeShade()} transparent depthWrite={false} opacity={0.6} />
      </mesh>
    </>
  );
}

/** Une porte ouverte à angle droit, comme sur le plan : elle n'arrête pas la visite. */
function leafOf({ door, span, from, to }: PlacedDoor): Box | null {
  const thick = 0.04;
  if (door.kind === "opening") return null;
  const place = (along: [number, number], across: [number, number]): Box =>
    boxOn(
      span.vertical
        ? { x0: span.line + across[0], x1: span.line + across[1], y0: along[0], y1: along[1] }
        : { x0: along[0], x1: along[1], y0: span.line + across[0], y1: span.line + across[1] },
      0.01,
      DOOR_HEIGHT - 0.04,
    );
  if (door.kind === "sliding") {
    const slide = (door.hinge === "start" ? -1 : 1) * door.width * 0.94;
    const near = 0.04 * door.swing;
    return place([from + slide, to + slide], near > 0 ? [near, near + thick] : [near - thick, near]);
  }
  const pivot = door.hinge === "start" ? from + 0.045 : to - 0.045;
  const along: [number, number] = door.hinge === "start" ? [pivot, pivot + thick] : [pivot - thick, pivot];
  const reach = door.width - 0.07;
  return place(along, door.swing === 1 ? [0.02, reach] : [-reach, -0.02]);
}

function handleOf({ door, span, from, to }: PlacedDoor): Box | null {
  if (door.kind !== "hinged") return null;
  const across = door.swing * (door.width - 0.15);
  const along = door.hinge === "start" ? from + 0.065 : to - 0.065;
  const [x, z] = span.vertical ? [span.line + across, along] : [along, span.line + across];
  return { at: [x, 1.02, z], size: span.vertical ? [0.12, 0.022, 0.13] : [0.13, 0.022, 0.12] };
}

const DoorModel = memo(function DoorModel({ placed, cut, selected, onPick }: { placed: PlacedDoor; cut: boolean; selected: boolean; onPick: (event: ThreeEvent<MouseEvent>, id: string) => void }) {
  const frame = useMemo(() => {
    const area = passage(placed, 0.05);
    const boxes = frameOf(area, placed.span.vertical ? "y" : "x", 0, DOOR_HEIGHT, 0.045, false);
    return cut ? boxes.slice(0, 2).map((b): Box => ({ at: [b.at[0], CUT / 2, b.at[2]], size: [b.size[0], CUT, b.size[2]] })) : boxes;
  }, [placed, cut]);
  const leaf = useMemo(() => {
    const box = leafOf(placed);
    if (!box) return [];
    // Dans la maquette coupée, la porte l'est aussi.
    return [cut ? ({ at: [box.at[0], CUT / 2, box.at[2]], size: [box.size[0], CUT - 0.01, box.size[2]] } satisfies Box) : box];
  }, [placed, cut]);
  const handle = useMemo(() => [handleOf(placed)].filter((b) => b !== null), [placed]);
  const pick = (event: ThreeEvent<MouseEvent>) => onPick(event, placed.door.id);
  return (
    <group>
      {placed.door.kind !== "opening" && <Boxes boxes={frame} color={selected ? SELECTED : "#f7f6f2"} roughness={0.5} onClick={pick} castShadow />}
      <Boxes boxes={leaf} color={selected ? "#6f9be0" : "#ece8df"} roughness={0.5} onClick={pick} castShadow />
      <Boxes boxes={handle} color="#8b9096" roughness={0.3} metalness={0.8} />
    </group>
  );
});

/** Fenêtres : châssis, meneau central et vitrage. */
const Windows = memo(function Windows({ shell, height }: { shell: Shell; height: number }) {
  const { frames, panes, sills, entrance } = useMemo(() => {
    const windows = shell.openings.filter((o) => o.kind !== "entrance" && o.bottom < height);
    const middle = (o: Shell["openings"][number]): Area => {
      const a = outerArea(shell, o.side, o.at - o.width / 2, o.at + o.width / 2);
      const deep = 0.035;
      return o.side === "front" || o.side === "back"
        ? { ...a, y0: (a.y0 + a.y1) / 2 - deep, y1: (a.y0 + a.y1) / 2 + deep }
        : { ...a, x0: (a.x0 + a.x1) / 2 - deep, x1: (a.x0 + a.x1) / 2 + deep };
    };
    const along = (o: Shell["openings"][number]) => (o.side === "front" || o.side === "back" ? ("x" as const) : ("y" as const));
    const o = shell.openings.find((e) => e.kind === "entrance")!;
    const top = Math.min(DOOR_HEIGHT, height);
    return {
      frames: windows.flatMap((o) => {
        const area = middle(o);
        const high = Math.min(o.bottom + o.height, height);
        const parts = frameOf(area, along(o), o.bottom, high, 0.05, true);
        const count = Math.max(1, Math.round(o.width / 0.95));
        for (let i = 1; i < count; i++) {
          const at = o.at - o.width / 2 + (i * o.width) / count;
          parts.push(boxOn(along(o) === "x" ? { ...area, x0: at - 0.035, x1: at + 0.035 } : { ...area, y0: at - 0.035, y1: at + 0.035 }, o.bottom, high));
        }
        // Coupée, la fenêtre n'a pas de traverse haute.
        return high < o.bottom + o.height ? parts.filter((p) => !(p.at[1] > high - 0.03 && p.size[1] < 0.06)) : parts;
      }),
      panes: windows.map((o) => {
        const a = middle(o);
        const thin = along(o) === "x" ? { ...a, y0: a.y0 + 0.03, y1: a.y1 - 0.03 } : { ...a, x0: a.x0 + 0.03, x1: a.x1 - 0.03 };
        return boxOn(thin, o.bottom, Math.min(o.bottom + o.height, height));
      }),
      sills: windows.filter((o) => o.bottom > 0.2).map((o) => {
        const a = outerArea(shell, o.side, o.at - o.width / 2 - 0.03, o.at + o.width / 2 + 0.03);
        const out = 0.04;
        const area = { front: { ...a, y1: out }, back: { ...a, y0: a.y0 - out }, left: { ...a, x1: out }, right: { ...a, x0: a.x0 - out }, }[o.side];
        return boxOn(area, o.bottom - 0.02, o.bottom + 0.012);
      }),
      entrance: [boxOn(entranceLeaf(shell, o), 0, top)],
    };
  }, [shell, height]);
  const glass = useGeometry(useMemo(() => () => boxesGeometry(panes), [panes]));
  return (
    <group>
      <Boxes boxes={frames} color={FRAME} roughness={0.45} metalness={0.3} castShadow />
      <Boxes boxes={sills} color="#f8f7f3" roughness={0.5} />
      <Boxes boxes={entrance} color="#51617a" roughness={0.55} castShadow />
      <mesh geometry={glass} renderOrder={2}>
        <meshStandardMaterial color="#d8ebf5" transparent opacity={0.14} roughness={0.02} metalness={0.1} depthWrite={false} />
      </mesh>
    </group>
  );
});

/** La porte palière, fermée, au milieu de l'épaisseur du mur. */
function entranceLeaf(shell: Shell, o: Shell["openings"][number]): Area {
  const a = outerArea(shell, o.side, o.at - o.width / 2, o.at + o.width / 2);
  if (o.side === "back") return { ...a, y0: a.y0 + 0.07, y1: a.y0 + 0.13 };
  return o.side === "left" ? { ...a, x0: a.x1 - 0.13, x1: a.x1 - 0.07 } : { ...a, x0: a.x0 + 0.07, x1: a.x0 + 0.13 };
}

/** Le balcon ou la terrasse, avec son garde-corps vitré. */
const Outdoor = memo(function Outdoor({ shell }: { shell: Shell }) {
  const { slab, rail, panes } = useMemo(() => {
    const { kind, at, width } = shell.outdoor;
    const deep = outdoorDepth(shell);
    const [x0, x1] = [at - width / 2, at + width / 2];
    const edge = -OUTER - deep;
    const area: Area = { x0, x1, y0: edge, y1: -OUTER };
    if (kind === "terrace") return { slab: [boxOn(area, -0.12, -0.02)], rail: [], panes: [] };
    const h = 1.05;
    const sides: Area[] = [
      { x0, x1, y0: edge, y1: edge + 0.04 },
      { x0, x1: x0 + 0.04, y0: edge, y1: -OUTER },
      { x0: x1 - 0.04, x1, y0: edge, y1: -OUTER },
    ];
    return {
      slab: kind === "balcony" ? [boxOn(area, -0.2, -0.02)] : [],
      rail: sides.map((s) => boxOn(s, h - 0.04, h)),
      panes: sides.map((s) => boxOn({ x0: s.x0 + 0.014, x1: s.x1 - 0.014, y0: s.y0 + 0.014, y1: s.y1 - 0.014 }, kind === "balcony" ? 0 : 0.1, h - 0.04)),
    };
  }, [shell]);
  const glass = useGeometry(useMemo(() => () => boxesGeometry(panes), [panes]));
  return (
    <group>
      <Boxes boxes={slab} color={shell.outdoor.kind === "terrace" ? "#cbb79c" : "#d9dcdf"} />
      <Boxes boxes={rail} color={FRAME} roughness={0.4} metalness={0.4} />
      <mesh geometry={glass} renderOrder={2}>
        <meshStandardMaterial color="#cfe2ea" transparent opacity={0.22} roughness={0.05} depthWrite={false} />
      </mesh>
    </group>
  );
});

function InnerWall({ id, boxes, cut, selected, onPick }: { id: string; boxes: Box[]; cut: boolean; selected: boolean; onPick: (event: ThreeEvent<MouseEvent>, id: string) => void }) {
  return (
    <group onClick={(event) => onPick(event, id)}>
      <Boxes boxes={boxes} color={selected ? "#a9c6f3" : WALL} castShadow />
      {cut && <Caps boxes={boxes} color={selected ? SELECTED : POCHE} />}
    </group>
  );
}

/** Un poteau en béton, ou le coffrage d'une gaine, du sol au plafond. */
const FixtureModel = memo(function FixtureModel({ fixture, height, selected, onPick }: { fixture: Fixture; height: number; selected: boolean; onPick: (event: ThreeEvent<MouseEvent>, id: string) => void }) {
  const boxes = useMemo(() => [boxOn(fixtureArea(fixture), 0, height)], [fixture, height]);
  const color = fixture.kind === "column" ? "#b9bdc1" : "#e6e9ed";
  return (
    <group onClick={(event) => onPick(event, fixture.id)}>
      <Boxes boxes={boxes} color={selected ? "#a9c6f3" : color} castShadow />
      {height === CUT && <Caps boxes={boxes} color={selected ? SELECTED : fixture.kind === "column" ? POCHE : "#8fa0b6"} />}
    </group>
  );
});

export interface ApartmentProps {
  shell: Shell;
  plan: Interior;
  rooms: Room[];
  selection: Selection | null;
  /** Vrai pour la maquette coupée, faux pour la visite. */
  cut: boolean;
  onFloor: (event: ThreeEvent<MouseEvent>, room: Room) => void;
  onSelect: (selection: Selection) => void;
  onPress: FurnitureModelProps["onPress"];
}

/** Le logement complet : murs, sols, portes, fenêtres et meubles. */
export function Apartment({ shell, plan, rooms, selection, cut, onFloor, onSelect, onPress }: ApartmentProps) {
  const height = cut ? CUT : CEILING;
  const { walls, doors: planDoors, items, fixtures } = plan;
  const doors = useMemo(() => placeDoors({ walls, doors: planDoors }), [walls, planDoors]);
  const outer = useMemo(() => outerWalls(shell, height), [shell, height]);
  const inner = useMemo(() => innerWalls({ walls, doors: planDoors }, height), [walls, planDoors, height]);
  const roof = useMemo(() => [boxOn({ x0: -OUTER, x1: shell.width + OUTER, y0: -OUTER, y1: shell.depth + OUTER }, CEILING + 0.02, CEILING + 0.2)], [shell]);
  const base = useMemo(() => [boxOn({ x0: -OUTER, x1: shell.width + OUTER, y0: -OUTER, y1: shell.depth + OUTER }, -0.25, -0.01)], [shell]);

  const handlers = useMemo(
    () => ({
      item: (event: ThreeEvent<MouseEvent>, item: Item) => {
        if (!isClick(event)) return;
        event.stopPropagation();
        // On traverse un tapis pour atteindre le sol pendant la visite.
        onSelect({ type: "item", id: item.id });
      },
      door: (event: ThreeEvent<MouseEvent>, id: string) => {
        if (!isClick(event)) return;
        event.stopPropagation();
        onSelect({ type: "door", id });
      },
      fixture: (event: ThreeEvent<MouseEvent>, id: string) => {
        if (!isClick(event)) return;
        event.stopPropagation();
        onSelect({ type: "fixture", id });
      },
      wall: (event: ThreeEvent<MouseEvent>, id: string) => {
        const wall = walls.find((w) => w.id === id);
        if (!isClick(event) || !wall) return;
        event.stopPropagation();
        const at = planPoint(event);
        onSelect({ type: "wall", id, along: spanOf(wall).vertical ? at.y : at.x });
      },
      paint: (event: ThreeEvent<MouseEvent>, room: Room) => {
        if (!isClick(event)) return;
        event.stopPropagation();
        onSelect({ type: "room", id: room.id });
      },
    }),
    [onSelect, walls],
  );

  return (
    <group>
      <Boxes boxes={outer} color={WALL} castShadow />
      <Boxes boxes={base} color="#c9d1db" castShadow />
      {cut ? <Caps boxes={outer} /> : <Boxes boxes={roof} color={WALL} castShadow />}
      {inner.map(({ id, boxes }) => (
        <InnerWall key={id} id={id} boxes={boxes} cut={cut} selected={selection?.type === "wall" && selection.id === id} onPick={handlers.wall} />
      ))}
      {rooms.map((room) => (
        <RoomModel
          key={room.id}
          room={room}
          shell={shell}
          planWalls={walls}
          doors={doors}
          height={height}
          onFloor={onFloor}
          onWall={handlers.paint}
        />
      ))}
      {doors.map((placed) => (
        <DoorModel key={placed.door.id} placed={placed} cut={cut} selected={selection?.type === "door" && selection.id === placed.door.id} onPick={handlers.door} />
      ))}
      {fixtures.map((fixture) => (
        <FixtureModel key={fixture.id} fixture={fixture} height={height} selected={selection?.type === "fixture" && selection.id === fixture.id} onPick={handlers.fixture} />
      ))}
      <Windows shell={shell} height={height} />
      <Outdoor shell={shell} />
      {items.map((item) => (
        <FurnitureModel
          key={item.id}
          item={item}
          cut={cut}
          selected={selection?.type === "item" && selection.id === item.id}
          onPress={onPress}
          onPick={FURNITURE[item.type].flat && !cut ? ignore : handlers.item}
        />
      ))}
    </group>
  );
}
/** Pendant la visite, un clic sur un tapis vaut pour le sol qui est dessous. */
const ignore = () => {};
