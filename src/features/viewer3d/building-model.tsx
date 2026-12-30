"use client";

import { Edges, Html, useCursor } from "@react-three/drei";
import { memo, useMemo, useState } from "react";
import { Color } from "three";
import { COMMON_COLOR, TYPOLOGY_COLORS } from "@/components/typology-colors";
import type { BuildingLayout, Cage, PlacedUnit } from "@/domain/building";
import { formatArea } from "@/domain/program";
import { SLAB, WALL_HEIGHT, floorBase, floorDetails, roofBoxes } from "./geometry";
import { InstancedBoxes } from "./instanced-boxes";

const WHITE = "#f6f8fa";
const GLASS = "#33475f";

/** Les niveaux situés sous l'étage étudié sont éclaircis pour passer au second plan. */
const faded = (color: string) => `#${new Color(color).lerp(new Color("#e8edf3"), 0.72).getHexString()}`;

const UnitVolume = memo(function UnitVolume({
  unit,
  selected,
  muted,
  onSelect,
}: {
  unit: PlacedUnit;
  selected: boolean;
  muted: boolean;
  onSelect: (unitId: string) => void;
}) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  const fill = TYPOLOGY_COLORS[unit.typology].fill;
  const y = floorBase(unit.floor) + SLAB + WALL_HEIGHT / 2;

  return (
    <mesh
      position={[unit.x, y, unit.z]}
      castShadow
      receiveShadow
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onClick={(event) => {
        event.stopPropagation();
        // `delta` mesure le déplacement de la souris : on ignore les rotations de la maquette.
        if (event.delta <= 5) onSelect(unit.unitId);
      }}
    >
      <boxGeometry args={[unit.width - 0.05, WALL_HEIGHT, unit.depth - 0.02]} />
      <meshStandardMaterial
        color={muted ? faded(fill) : fill}
        roughness={0.9}
        emissive={fill}
        emissiveIntensity={selected ? 0.42 : hovered ? 0.22 : 0}
      />
      {selected && <Edges scale={1.004} color="#0e1b2e" lineWidth={3} />}
      {hovered && !selected && (
        <Html center position={[0, WALL_HEIGHT / 2 + 0.9, 0]} zIndexRange={[20, 10]} className="pointer-events-none">
          <span className="rounded-md bg-ink px-2 py-1 text-xs font-medium whitespace-nowrap text-white shadow-lg">
            {unit.label} · {unit.typology} · {formatArea(unit.area)}
          </span>
        </Html>
      )}
    </mesh>
  );
});

function UnitLabel({ unit }: { unit: PlacedUnit }) {
  return (
    <Html
      center
      position={[unit.x, floorBase(unit.floor) + SLAB + WALL_HEIGHT + 0.05, unit.z]}
      zIndexRange={[9, 0]}
      className="pointer-events-none"
    >
      <span
        className="block text-center text-[11px] leading-tight font-semibold whitespace-nowrap select-none"
        style={{ color: TYPOLOGY_COLORS[unit.typology].text }}
      >
        {unit.typology}
        <span className="block text-[10px] font-normal">{formatArea(unit.area)}</span>
      </span>
    </Html>
  );
}

const Floor = memo(function Floor({
  layout,
  floor,
  muted,
  labelled,
  selectedUnitId,
  onSelectUnit,
}: {
  layout: BuildingLayout;
  floor: number;
  muted: boolean;
  labelled: boolean;
  selectedUnitId: string | null;
  onSelectUnit: (unitId: string) => void;
}) {
  const details = useMemo(() => floorDetails(layout, floor), [layout, floor]);
  const units = useMemo(() => layout.units.filter((u) => u.floor === floor), [layout, floor]);

  return (
    <group>
      {units.map((unit) => (
        <UnitVolume
          key={unit.unitId}
          unit={unit}
          muted={muted}
          selected={unit.unitId === selectedUnitId}
          onSelect={onSelectUnit}
        />
      ))}
      {labelled && units.map((unit) => <UnitLabel key={unit.unitId} unit={unit} />)}

      <InstancedBoxes boxes={details.slabs} castShadow receiveShadow>
        <meshStandardMaterial color={WHITE} roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.frames}>
        <meshStandardMaterial color={WHITE} roughness={0.8} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.glazing}>
        <meshStandardMaterial color={muted ? "#a9b6c6" : GLASS} roughness={0.25} metalness={0.1} />
      </InstancedBoxes>
      <InstancedBoxes boxes={details.railings}>
        <meshStandardMaterial color="#dfe9f3" transparent opacity={0.55} roughness={0.2} depthWrite={false} />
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
  const { light, dark } = useMemo(() => roofBoxes(cage), [cage]);
  return (
    <>
      <InstancedBoxes boxes={light} castShadow receiveShadow>
        <meshStandardMaterial color={WHITE} roughness={0.95} />
      </InstancedBoxes>
      <InstancedBoxes boxes={dark} castShadow>
        <meshStandardMaterial color="#aab6c5" roughness={0.8} />
      </InstancedBoxes>
    </>
  );
}

export interface BuildingModelProps {
  layout: BuildingLayout;
  hiddenFloors: ReadonlySet<number>;
  /** Étage étudié : ceux du dessus sont retirés, ceux du dessous éclaircis. */
  activeFloor: number | null;
  selectedUnitId: string | null;
  onSelectUnit: (unitId: string) => void;
}

export function BuildingModel(props: BuildingModelProps) {
  const { layout, hiddenFloors, activeFloor, selectedUnitId, onSelectUnit } = props;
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
            labelled={floor === activeFloor}
            selectedUnitId={selectedUnitId}
            onSelectUnit={onSelectUnit}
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
