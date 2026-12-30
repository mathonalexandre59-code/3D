"use client";

import { Edges } from "@react-three/drei";
import { memo, useMemo } from "react";
import { Color } from "three";
import { COMMON_COLOR, TYPOLOGY_COLORS } from "@/components/typology-colors";
import type { BuildingLayout, Cage, PlacedUnit } from "@/domain/building";
import type { UnitInterior } from "@/domain/interior";
import { SLAB, WALL_HEIGHT, cutFloor, floorBase, floorDetails, roofBoxes } from "./geometry";
import { InstancedBoxes } from "./instanced-boxes";
import { INTERIOR_CUT, Interiors, floorTint } from "./interiors";

const WHITE = "#f6f8fa";

/** Couleur éclaircie, pour ce qui passe au second plan : étages inférieurs, logements inchangés. */
const faded = (color: string) => `#${new Color(color).lerp(new Color("#e8edf3"), 0.72).getHexString()}`;

const UnitVolume = memo(function UnitVolume({
  unit,
  selected,
  hovered,
  muted,
  shape,
  onSelect,
  onHover,
}: {
  unit: PlacedUnit;
  /** « open » : on voit l'intérieur, il ne reste du volume que le sol. « cut » : plein, à la hauteur des murs coupés. */
  shape: "whole" | "open" | "cut";
  selected: boolean;
  hovered: boolean;
  muted: boolean;
  onSelect: (unitId: string) => void;
  onHover: (unitId: string | null) => void;
}) {
  const fill = TYPOLOGY_COLORS[unit.typology].fill;
  const open = shape === "open";
  const height = { whole: WALL_HEIGHT, open: 0.03, cut: INTERIOR_CUT }[shape];
  const y = floorBase(unit.floor) + SLAB + height / 2;

  return (
    <mesh
      position={[unit.x, y, unit.z]}
      castShadow
      receiveShadow
      onPointerOver={(event) => {
        event.stopPropagation();
        onHover(unit.unitId);
      }}
      onPointerOut={() => onHover(null)}
      onClick={(event) => {
        event.stopPropagation();
        // `delta` mesure le déplacement de la souris : on ignore les rotations de la maquette.
        if (event.delta <= 5) onSelect(unit.unitId);
      }}
    >
      <boxGeometry args={[unit.width - 0.05, height, unit.depth - 0.02]} />
      <meshStandardMaterial
        color={open ? floorTint(fill, muted ? 0.9 : 0.7) : muted ? faded(fill) : fill}
        roughness={0.9}
        emissive={fill}
        emissiveIntensity={selected ? 0.42 : hovered ? 0.22 : 0}
      />
      {selected && <Edges scale={1.004} color="#0e1b2e" lineWidth={3} />}
    </mesh>
  );
});

const Floor = memo(function Floor({
  layout,
  floor,
  muted,
  interiors,
  highlightedUnitIds,
  selectedUnitId,
  hoveredUnitId,
  onSelectUnit,
  onHoverUnit,
}: {
  layout: BuildingLayout;
  floor: number;
  muted: boolean;
  /** Les logements meublés de ce niveau, ou `null` pour des volumes pleins. Un logement absent de la liste reste plein. */
  interiors: readonly UnitInterior[] | null;
  highlightedUnitIds: ReadonlySet<string> | null;
  /** `null` si le logement concerné est à un autre niveau : évite de redessiner celui-ci. */
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  onSelectUnit: (unitId: string) => void;
  onHoverUnit: (unitId: string | null) => void;
}) {
  const isOpen = interiors !== null;
  const details = useMemo(() => {
    const whole = floorDetails(layout, floor);
    return isOpen ? cutFloor(whole, floor, INTERIOR_CUT) : whole;
  }, [layout, floor, isOpen]);
  const units = useMemo(() => layout.units.filter((u) => u.floor === floor), [layout, floor]);

  const opened = new Set(interiors?.map((i) => i.shell.unitId));
  const isMuted = (unitId: string) => muted || (highlightedUnitIds !== null && !highlightedUnitIds.has(unitId));
  const colorOf = (unitId: string) => {
    const { fill } = TYPOLOGY_COLORS[units.find((u) => u.unitId === unitId)!.typology];
    return isMuted(unitId) ? faded(fill) : fill;
  };

  return (
    <group>
      {interiors && <Interiors interiors={interiors} colorOf={colorOf} />}
      {units.map((unit) => (
        <UnitVolume
          key={unit.unitId}
          unit={unit}
          shape={!isOpen ? "whole" : opened.has(unit.unitId) ? "open" : "cut"}
          muted={isMuted(unit.unitId)}
          selected={unit.unitId === selectedUnitId}
          hovered={unit.unitId === hoveredUnitId}
          onSelect={onSelectUnit}
          onHover={onHoverUnit}
        />
      ))}

      <InstancedBoxes boxes={details.slabs} castShadow receiveShadow>
        <meshStandardMaterial color={WHITE} roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.fins} castShadow receiveShadow>
        <meshStandardMaterial color={WHITE} roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.frames}>
        <meshStandardMaterial color={WHITE} roughness={0.8} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.glazing} glass receiveShadow>
        {/* Étage au second plan : une teinte claire recouvre le dégradé. */}
        <meshStandardMaterial key={String(muted)} vertexColors={!muted} color={muted ? "#b4c0ce" : "#ffffff"} roughness={0.3} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.blinds}>
        <meshStandardMaterial color={muted ? "#dfe5ec" : "#eef1f4"} roughness={0.9} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.railings}>
        <meshStandardMaterial color="#e3edf6" transparent opacity={0.42} roughness={0.2} depthWrite={false} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.handrails}>
        <meshStandardMaterial color="#7d8da2" roughness={0.6} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.corridors} receiveShadow castShadow>
        <meshStandardMaterial color="#e6ebf1" roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.residuals} receiveShadow castShadow>
        <meshStandardMaterial color={muted ? faded(COMMON_COLOR) : COMMON_COLOR} roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.coreWalls} receiveShadow castShadow>
        <meshStandardMaterial color="#e9edf2" roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.stairs} receiveShadow>
        <meshStandardMaterial color="#8fa0b5" roughness={0.9} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.mullions}>
        <meshStandardMaterial color="#14305a" roughness={0.6} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.doors}>
        <meshStandardMaterial color="#14305a" roughness={0.5} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.coreGlass}>
        <meshStandardMaterial color="#b9d3ea" transparent opacity={0.28} roughness={0.1} depthWrite={false} />
      </InstancedBoxes>
    </group>
  );
});

function Roof({ cage }: { cage: Cage }) {
  const { light, surface, dark } = useMemo(() => roofBoxes(cage), [cage]);
  return (
    <>
      <InstancedBoxes boxes={light} castShadow receiveShadow>
        <meshStandardMaterial color={WHITE} roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={surface} receiveShadow>
        <meshStandardMaterial color="#d3dae3" roughness={1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={dark} castShadow receiveShadow>
        <meshStandardMaterial color="#a3b0c0" roughness={0.8} />
      </InstancedBoxes>
    </>
  );
}

export interface BuildingModelProps {
  layout: BuildingLayout;
  hiddenFloors: ReadonlySet<number>;
  /** Étage étudié : ceux du dessus sont retirés, ceux du dessous éclaircis. */
  activeFloor: number | null;
  /** Si renseigné, tous les autres logements sont éclaircis. */
  highlightedUnitIds: ReadonlySet<string> | null;
  selectedUnitId: string | null;
  /** L'intérieur des logements de l'étage étudié, ou `null` pour ne montrer que les volumes. */
  interiors: readonly UnitInterior[] | null;
  onSelectUnit: (unitId: string) => void;
}

type Props = BuildingModelProps & {
  hoveredUnitId: string | null;
  onHoverUnit: (unitId: string | null) => void;
};

/** Chaque bâtiment est dessiné dans son repère, puis posé et tourné sur le terrain. */
export function BuildingModel({ layout, ...props }: Props) {
  const parts = useMemo(
    () =>
      layout.buildings.map((building) => {
        const own = <T extends { building: number }>(list: readonly T[]) => list.filter((item) => item.building === building.index);
        return { building, layout: { ...layout, units: own(layout.units), cages: own(layout.cages), commons: own(layout.commons) } };
      }),
    [layout],
  );
  return parts.map(({ building, layout }) => (
    <group key={building.index} position={[building.x, 0, building.z]} rotation-y={(-building.angle * Math.PI) / 180}>
      <OneBuilding layout={layout} {...props} />
    </group>
  ));
}

function OneBuilding(props: Props) {
  const { layout, hiddenFloors, activeFloor, selectedUnitId, hoveredUnitId } = props;
  const floorOf = useMemo(() => new Map(layout.units.map((u) => [u.unitId, u.floor])), [layout]);
  const ifOnFloor = (unitId: string | null, floor: number) =>
    unitId !== null && floorOf.get(unitId) === floor ? unitId : null;
  const interiors = useMemo(() => props.interiors?.filter((i) => floorOf.has(i.shell.unitId)) ?? null, [props.interiors, floorOf]);
  const isVisible = (floor: number) =>
    !hiddenFloors.has(floor) && (activeFloor === null || floor <= activeFloor);

  return (
    <group>
      {Array.from({ length: layout.floorCount }, (_, floor) =>
        // Un niveau masqué est retiré de la scène : on ne peut plus cliquer dessus par erreur.
        isVisible(floor) ? (
          <Floor
            key={floor}
            layout={layout}
            floor={floor}
            muted={activeFloor !== null && floor < activeFloor}
            interiors={floor === activeFloor ? interiors : null}
            highlightedUnitIds={props.highlightedUnitIds}
            selectedUnitId={ifOnFloor(selectedUnitId, floor)}
            hoveredUnitId={ifOnFloor(hoveredUnitId, floor)}
            onSelectUnit={props.onSelectUnit}
            onHoverUnit={props.onHoverUnit}
          />
        ) : null,
      )}
      {activeFloor === null &&
        layout.cages.map((cage) =>
          cage.levels > 0 && isVisible(cage.levels - 1) ? <Roof key={cage.name} cage={cage} /> : null,
        )}
    </group>
  );
}
