"use client";

import { useThree, type ThreeEvent } from "@react-three/fiber";
import { memo, useLayoutEffect, useMemo } from "react";
import { FrontSide, type BufferGeometry, type Texture } from "three";
import {
  fixtureArea,
  FURNITURE,
  outdoorDepth,
  placeDoors,
  spanOf,
  thicknessOf,
  type Area,
  type Fixture,
  type Interior,
  type Item,
  type PlacedDoor,
  type Point,
  type Room,
  type Shell,
} from "@/domain/interior";
import { PAINT_COLORS } from "../colors";
import type { Selection } from "../use-studio";
import { FurnitureModel, type FurnitureModelProps } from "./furniture-model";
import { boxesGeometry, flatGeometry, panelsGeometry, withLight } from "./geometries";
import { doorFrame, entranceParts, handleGeometry, windowParts } from "./joinery";
import type { LitPlan, RoomLight } from "./light/use-light";
import type { LightLayout, RoomCharts } from "./light/scene-of";
import { LIT, LIT_BY_MAP } from "./lit";
import {
  boxOn,
  CEILING,
  CUT,
  innerWalls,
  leafOf,
  OUTER,
  outerWalls,
  slabOf,
  stripOn,
  WALL_COLOR as WALL,
  type Box,
  type Panel,
} from "./structure";
import { floorLook, wallLook } from "./surfaces";

/** Le dessus des murs coupés. */
const POCHE = "#4b4e53";
const SELECTED = "#1d5bbf";
const JOINERY = "#f3f2ee";
const STEEL = { color: "#b9bbbd", roughness: 0.28, metalness: 0.95 };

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
      {/* L'ombre part de la face éclairée : le soleil ne filtre pas dans les angles des murs. */}
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} shadowSide={FrontSide} {...LIT} />
    </mesh>
  );
}

/** Le dessus des murs coupés, gris comme sur une maquette d'architecte. */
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
  panels: readonly Panel[];
  charts: RoomCharts;
  layout: LightLayout;
  /** L'image de lumière, si elle correspond aux surfaces affichées. */
  baked: Texture | null;
  /** Vrai pour la maquette sans plafond. */
  cut: boolean;
  onFloor: (event: ThreeEvent<MouseEvent>, room: Room) => void;
  onWall: (event: ThreeEvent<MouseEvent>, room: Room) => void;
}

const RoomModel = memo(function RoomModel({ room, panels, charts, layout, baked, cut, onFloor, onWall }: RoomModelProps) {
  /** Pièce d'eau : murs carrelés. */
  const wet = room.kind === "bathroom" || room.kind === "toilet";
  const skirting = useMemo(() => panels.filter((p) => p.bottom === 0).map((p) => boxOn(stripOn(p, 0.012), 0, 0.07)), [panels]);
  const floor = useGeometry(useMemo(() => () => withLight(flatGeometry(room.cells, 0), charts.floor, layout), [room.cells, charts, layout]));
  const walls = useGeometry(useMemo(() => () => withLight(panelsGeometry(panels), charts.walls, layout), [panels, charts, layout]));
  // La matière est refaite quand la lumière plaquée apparaît ou disparaît.
  const lit = { key: baked ? "image" : "grille", lightMap: baked, ...(baked ? LIT_BY_MAP : LIT) };
  return (
    <group>
      <mesh geometry={floor} receiveShadow onClick={(event) => onFloor(event, room)}>
        <meshStandardMaterial {...lit} key={lit.key} {...floorLook(room.floor)} />
      </mesh>
      <mesh geometry={walls} receiveShadow onClick={(event) => onWall(event, room)}>
        <meshStandardMaterial {...lit} key={lit.key} {...wallLook(wet)} color={PAINT_COLORS[room.paint]} />
      </mesh>
      {!wet && <Boxes boxes={skirting} color="#f6f5f1" roughness={0.55} />}
      {!cut && <Ceiling room={room} charts={charts} layout={layout} baked={baked} />}
    </group>
  );
});

function Ceiling({ room, charts, layout, baked }: Pick<RoomModelProps, "room" | "charts" | "layout" | "baked">) {
  const ceiling = useGeometry(useMemo(() => () => withLight(flatGeometry(room.cells, CEILING, false), charts.ceiling, layout), [room.cells, charts, layout]));
  return (
    <mesh geometry={ceiling}>
      <meshStandardMaterial key={baked ? "image" : "grille"} color="#fbfaf8" roughness={0.95} lightMap={baked} {...(baked ? LIT_BY_MAP : LIT)} />
    </mesh>
  );
}

/** Une petite pièce métallique, qui n'arrête ni la lumière ni les clics. */
function Metal({ geometry }: { geometry: BufferGeometry | null }) {
  useLayoutEffect(() => () => geometry?.dispose(), [geometry]);
  return (
    geometry && (
      <mesh geometry={geometry}>
        <meshStandardMaterial {...STEEL} {...LIT} />
      </mesh>
    )
  );
}

const DoorModel = memo(function DoorModel({ placed, cut, selected, onPick }: { placed: PlacedDoor; cut: boolean; selected: boolean; onPick: (event: ThreeEvent<MouseEvent>, id: string) => void }) {
  const frame = useMemo(() => {
    const boxes = doorFrame(placed, thicknessOf(placed.wall));
    // Dans la maquette coupée, la porte l'est aussi.
    return cut ? boxes.filter((b) => b.size[1] > CUT).map((b): Box => ({ at: [b.at[0], CUT / 2, b.at[2]], size: [b.size[0], CUT, b.size[2]] })) : boxes;
  }, [placed, cut]);
  const leaf = useMemo(() => {
    const box = leafOf(placed);
    if (!box) return [];
    return [cut ? ({ at: [box.at[0], CUT / 2, box.at[2]], size: [box.size[0], CUT - 0.01, box.size[2]] } satisfies Box) : box];
  }, [placed, cut]);
  const handle = useMemo(() => handleGeometry(placed), [placed]);
  const pick = (event: ThreeEvent<MouseEvent>) => onPick(event, placed.door.id);
  return (
    <group>
      {placed.door.kind !== "opening" && <Boxes boxes={frame} color={selected ? SELECTED : JOINERY} roughness={0.45} onClick={pick} castShadow />}
      <Boxes boxes={leaf} color={selected ? "#6f9be0" : JOINERY} roughness={0.42} onClick={pick} castShadow />
      <Metal geometry={handle} />
    </group>
  );
});

/** Fenêtres et porte palière. */
const Openings = memo(function Openings({ shell, height }: { shell: Shell; height: number }) {
  const { frames, panes, sills, handles, door } = useMemo(() => {
    const windows = shell.openings.filter((o) => o.kind !== "entrance" && o.bottom < height).map((o) => windowParts(shell, o, height));
    const entrance = shell.openings.find((o) => o.kind === "entrance");
    return {
      frames: windows.flatMap((w) => w.frame),
      panes: windows.flatMap((w) => w.glass),
      sills: windows.flatMap((w) => w.sills),
      handles: windows.flatMap((w) => w.handles),
      door: entrance && entranceParts(shell, entrance, height),
    };
  }, [shell, height]);
  const glass = useGeometry(useMemo(() => () => boxesGeometry(panes), [panes]));
  return (
    <group>
      <Boxes boxes={frames} color={JOINERY} roughness={0.4} castShadow />
      <Boxes boxes={sills} color={JOINERY} roughness={0.4} />
      <Boxes boxes={handles} {...STEEL} />
      {door && <Boxes boxes={door.leaf} color="#5b5650" roughness={0.5} castShadow />}
      {door && <Metal geometry={door.handle} />}
      <mesh geometry={glass} renderOrder={2}>
        <meshStandardMaterial color="#eef6f6" transparent opacity={0.06} roughness={0.02} depthWrite={false} {...LIT} />
      </mesh>
    </group>
  );
});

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
      <Boxes boxes={slab} color={shell.outdoor.kind === "terrace" ? "#b7a78f" : "#c9c8c4"} />
      <Boxes boxes={rail} color="#4c4e52" roughness={0.4} metalness={0.6} />
      <mesh geometry={glass} renderOrder={2}>
        <meshStandardMaterial color="#cfe2ea" transparent opacity={0.22} roughness={0.05} depthWrite={false} {...LIT} />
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
  const color = fixture.kind === "column" ? "#bdbab4" : "#e8e6e1";
  return (
    <group onClick={(event) => onPick(event, fixture.id)}>
      <Boxes boxes={boxes} color={selected ? "#a9c6f3" : color} castShadow />
      {height === CUT && <Caps boxes={boxes} color={selected ? SELECTED : fixture.kind === "column" ? POCHE : "#9a9c9f"} />}
    </group>
  );
});

export interface ApartmentProps {
  shell: Shell;
  plan: Interior;
  rooms: Room[];
  selection: Selection | null;
  lit: LitPlan;
  light: RoomLight | null;
  /** Vrai pour la maquette coupée, faux pour la visite. */
  cut: boolean;
  onFloor: (event: ThreeEvent<MouseEvent>, room: Room) => void;
  onSelect: (selection: Selection) => void;
  onPress: FurnitureModelProps["onPress"];
}

/** Le logement complet : murs, sols, portes, fenêtres et meubles. */
export function Apartment({ shell, plan, rooms, selection, lit, light, cut, onFloor, onSelect, onPress }: ApartmentProps) {
  const height = cut ? CUT : CEILING;
  const { walls, doors: planDoors, items, fixtures } = plan;
  const doors = useMemo(() => placeDoors({ walls, doors: planDoors }), [walls, planDoors]);
  const outer = useMemo(() => outerWalls(shell, height), [shell, height]);
  const inner = useMemo(() => innerWalls({ walls, doors: planDoors }, height), [walls, planDoors, height]);
  const roof = useMemo(() => slabOf(shell, CEILING + 0.02, CEILING + 0.2), [shell]);
  const base = useMemo(() => slabOf(shell, -0.25, -0.01), [shell]);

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
      <Boxes boxes={base} color="#d9d7d2" castShadow />
      {cut ? <Caps boxes={outer} /> : <Boxes boxes={roof} color={WALL} castShadow />}
      {inner.map(({ id, boxes }) => (
        <InnerWall key={id} id={id} boxes={boxes} cut={cut} selected={selection?.type === "wall" && selection.id === id} onPick={handlers.wall} />
      ))}
      {rooms.map((room) => (
        <RoomModel
          key={room.id}
          room={room}
          panels={lit.panels.get(room.id)!}
          charts={lit.layout.rooms.get(room.id)!}
          layout={lit.layout}
          baked={light && light.layoutKey === lit.layout.key ? light.map : null}
          cut={cut}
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
      <Openings shell={shell} height={height} />
      {shell.outdoor.kind !== "none" && <Outdoor shell={shell} />}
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
