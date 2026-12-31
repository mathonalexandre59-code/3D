import { TYPOLOGY_COLORS } from "@/components/typology-colors";
import type { PlacedUnit, Rect } from "@/domain/building";
import { edgeArea, edgesOf, isAcross, openingLine, outdoorDepth, placeDoors, roomsOf, solidWalls, type Area, type FurnitureType, type Shell, type ShellOpening, type UnitInterior } from "@/domain/interior";
import { formatArea } from "@/domain/program";
import { labelSpot, largestRoom, obstaclesOf, type FloorPlan } from "@/domain/sheets";
import { DoorLeaf, EntranceLeaf, Fixtures, Furniture, rect } from "../interior/plan-drawing";
import { INK, SOFT, Text, widthOf } from "./text";

/** Épaisseur dessinée des murs entre deux logements, en mètres : ils se partagent un seul mur. */
const WALL = 0.2;
const WALL_INK = "#1b2738";

/** Une couleur éclaircie : à l'impression, un aplat vif mangerait les traits. */
export function tint(color: string, amount: number): string {
  const channel = (at: number) => Math.round(parseInt(color.slice(at, at + 2), 16) * (1 - amount) + 255 * amount);
  return `#${[1, 3, 5].map((at) => channel(at).toString(16).padStart(2, "0")).join("")}`;
}

/** À petite échelle, seuls restent les équipements qui font reconnaître la pièce. */
const FIXED: ReadonlySet<FurnitureType> = new Set(["kitchen_large", "kitchen", "kitchen_small", "bathtub", "shower", "washbasin", "toilet"]);

const corner = ({ x, z, width, depth }: Rect) => ({ x: x - width / 2, y: z - depth / 2, width, height: depth });

/** L'emprise d'une ouverture dans un mur centré sur le bord du logement. */
function gap(shell: Shell, o: ShellOpening): Area {
  const line = openingLine(shell, o);
  const [a, b, c, d] = [o.at - o.width / 2, o.at + o.width / 2, line - WALL / 2 - 0.01, line + WALL / 2 + 0.01];
  return isAcross(o.side) ? { x0: a, x1: b, y0: c, y1: d } : { x0: c, x1: d, y0: a, y1: b };
}

/** Un logement à sa place dans l'étage : cloisons, portes, fenêtres, et les meubles si l'échelle le permet. */
function UnitOnFloor({ interior: { shell, plan }, detail }: { interior: UnitInterior; detail: "full" | "fixed" }) {
  const [origin, along] = [shell.toBuilding({ x: 0, y: 0 }), shell.toBuilding({ x: 1, y: 0 })];
  const turn = along.x < origin.x ? -1 : 1;
  const items = detail === "full" ? plan.items : plan.items.filter((i) => FIXED.has(i.type));
  const outside = outdoorDepth(shell);
  return (
    <g transform={`matrix(${turn} 0 0 ${turn} ${origin.x} ${origin.z})`}>
      {outside > 0.5 && (
        <rect x={shell.outdoor.at - shell.outdoor.width / 2} y={-WALL / 2 - outside} width={shell.outdoor.width} height={outside} fill={shell.outdoor.kind === "terrace" ? "#e4eadf" : "#eef1f5"} stroke="#8d9aab" strokeWidth={0.04} />
      )}
      <Furniture items={items} />
      {solidWalls(plan).map((area, i) => <rect key={i} {...rect(area)} fill={WALL_INK} />)}
      {placeDoors(plan).map((placed) => <DoorLeaf key={placed.door.id} placed={placed} />)}
      <Fixtures fixtures={plan.fixtures} />
      {edgesOf(shell).map((edge, i) => {
        const a = edgeArea(edge, WALL / 2);
        const inward = edge.side === "front" ? { ...a, y1: WALL / 2 } : edge.side === "back" ? { ...a, y0: shell.depth - WALL / 2 } : edge.side === "left" ? { ...a, x1: WALL / 2 } : { ...a, x0: shell.width - WALL / 2 };
        return <rect key={i} {...rect(inward)} fill={WALL_INK} />;
      })}
      {shell.openings.map((o, i) => {
        const area = gap(shell, o);
        if (o.kind === "entrance") return <rect key={i} {...rect(area)} fill="#ffffff" />;
        const middle = isAcross(o.side) ? (area.y0 + area.y1) / 2 : (area.x0 + area.x1) / 2;
        return (
          <g key={i} stroke={WALL_INK} strokeWidth={0.03}>
            <rect {...rect(area)} fill="#ffffff" />
            <path d={isAcross(o.side) ? `M${area.x0} ${middle} H${area.x1}` : `M${middle} ${area.y0} V${area.y1}`} />
          </g>
        );
      })}
      <EntranceLeaf shell={shell} />
    </g>
  );
}

/** Le type, la surface et le numéro, dans la plus grande pièce : les cloisons restent lisibles. */
function UnitLabel({ unit, interior: { shell, plan }, mm, showsNumber }: { unit: PlacedUnit; interior: UnitInterior; mm: number; showsNumber: boolean }) {
  const lines = [unit.typology, formatArea(unit.area), ...(showsNumber ? [unit.label] : [])];
  const width = Math.max(...lines.map((line, i) => widthOf(line, (i === 0 ? 3.1 : 2.5) * mm, i === 0 ? "bold" : "regular"))) + 1.6 * mm;
  const height = (2 + lines.length * 3) * mm;
  // Un logement redessiné n'est pas dessiné ici : son nom va au milieu de sa place.
  const spot = shell.survey ? null : labelSpot(largestRoom(roomsOf(plan, shell)), obstaclesOf(plan, shell), { width, height });
  const { x, z } = spot ? shell.toBuilding(spot) : unit;
  return (
    <g>
      <rect x={x - width / 2} y={z - height / 2} width={width} height={height} rx={0.8 * mm} fill="#ffffff" fillOpacity={0.9} />
      {lines.map((line, i) => (
        <Text key={i} x={x} y={z - height / 2 + (3.6 + i * 3.05) * mm} size={(i === 0 ? 3.1 : 2.5) * mm} font={i === 0 ? "bold" : "regular"} color={i === 0 ? INK : SOFT} anchor="middle">{line}</Text>
      ))}
    </g>
  );
}

const STEPS = 9;
function Stairs({ core, isGround }: { core: Rect; isGround: boolean }) {
  const { x, y, width, height } = corner(core);
  // Deux volées et un palier, contre la façade ; le reste est le hall.
  const flight = { x: x + 0.35, y: y + height - 3.4, width: Math.min(2.5, width - 0.7), height: 2.6 };
  const step = flight.height / STEPS;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill="#f4f6f9" stroke={WALL_INK} strokeWidth={WALL} />
      <g stroke="#8d9aab" strokeWidth={0.03} fill="none">
        <rect {...flight} fill="#ffffff" />
        <path d={Array.from({ length: STEPS - 1 }, (_, i) => `M${flight.x} ${flight.y + (i + 1) * step} h${flight.width}`).join(" ")} />
        <path d={`M${flight.x + flight.width / 2} ${flight.y} v${flight.height}`} strokeWidth={0.08} />
      </g>
      {/* Vers le couloir, et vers la rue au rez-de-chaussée. */}
      <rect x={core.x + width / 2 - 1.75} y={y - WALL / 2 - 0.01} width={1.4} height={WALL + 0.02} fill="#ffffff" />
      {isGround && <rect x={core.x + width / 2 - 1.75} y={y + height - WALL / 2 - 0.01} width={1.4} height={WALL + 0.02} fill="#ffffff" />}
    </g>
  );
}

/** Le plan d'un niveau, en mètres, dans le repère du bâtiment. `mm` : un millimètre de la feuille, en mètres. */
export function BuildingPlan({ plan: { units, commons, cages, floors }, interiorOf, mm, detail }: {
  plan: FloorPlan;
  interiorOf: (unitId: string) => UnitInterior;
  mm: number;
  detail: "full" | "fixed";
}) {
  return (
    <g>
      {cages.map(({ name, footprint }) => <rect key={name} {...corner(footprint)} fill="#f4f6f9" stroke={WALL_INK} strokeWidth={WALL} />)}
      {commons.filter((c) => c.kind === "residual").map((c) => <rect key={c.id} {...corner(c)} fill="#e6ebf1" stroke={WALL_INK} strokeWidth={WALL} />)}
      {cages.map(({ name, core }) => <Stairs key={name} core={core} isGround={floors[0] === 0} />)}
      {units.map((unit) => <rect key={unit.unitId} {...corner(unit)} fill={tint(TYPOLOGY_COLORS[unit.typology].fill, 0.82)} stroke={WALL_INK} strokeWidth={WALL} />)}
      {units.map((unit) => {
        const interior = interiorOf(unit.unitId);
        // Un logement redessiné a ses vraies dimensions : il n'entre pas dans sa place indicative.
        return interior.shell.survey === null && <UnitOnFloor key={unit.unitId} interior={interior} detail={detail} />;
      })}
      {units.map((unit) => <UnitLabel key={unit.unitId} unit={unit} interior={interiorOf(unit.unitId)} mm={mm} showsNumber={floors.length === 1} />)}
    </g>
  );
}

/** L'étage en petit, avec un logement mis en évidence. */
export function KeyPlan({ units, cages, unitId }: Pick<FloorPlan, "units" | "cages"> & { unitId: string }) {
  return (
    <g>
      {cages.map(({ name, footprint }) => <rect key={name} {...corner(footprint)} fill="#e6ebf1" stroke="#8d9aab" strokeWidth={0.25} />)}
      {units.map((unit) => (
        <rect key={unit.unitId} {...corner(unit)} fill={unit.unitId === unitId ? INK : "#ffffff"} stroke="#8d9aab" strokeWidth={0.25} />
      ))}
    </g>
  );
}
