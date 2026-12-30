"use client";

import { Edges } from "@react-three/drei";
import { memo, useMemo } from "react";
import { Color } from "three";
import { COMMON_COLOR, TYPOLOGY_COLORS } from "@/components/typology-colors";
import type { BuildingLayout, Cage, PlacedUnit } from "@/domain/building";
import { SLAB, WALL_HEIGHT, floorBase, floorDetails, roofBoxes } from "./geometry";
import { InstancedBoxes } from "./instanced-boxes";

const WHITE = "#f6f8fa";

/** Couleur éclaircie, pour ce qui passe au second plan : étages inférieurs, logements inchangés. */
const faded = (color: string) => `#${new Color(color).lerp(new Color("#e8edf3"), 0.72).getHexString()}`;

const UnitVolume = memo(function UnitVolume({
  unit,
  selected,
  hovered,
  muted,
  onSelect,
  onHover,
}: {
  unit: PlacedUnit;
  selected: boolean;
  hovered: boolean;
  muted: boolean;
  onSelect: (unitId: string) => void;
  onHover: (unitId: string | null) => void;
}) {
  const fill = TYPOLOGY_COLORS[unit.typology].fill;
  const y = floorBase(unit.floor) + SLAB + WALL_HEIGHT / 2;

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
      <boxGeometry args={[unit.width - 0.05, WALL_HEIGHT, unit.depth - 0.02]} />
      <meshStandardMaterial
        color={muted ? faded(fill) : fill}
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
  highlightedUnitIds,
  selectedUnitId,
  hoveredUnitId,
  onSelectUnit,
  onHoverUnit,
}: {
  layout: BuildingLayout;
  floor: number;
  muted: boolean;
  highlightedUnitIds: ReadonlySet<string> | null;
  /** `null` si le logement concerné est à un autre niveau : évite de redessiner celui-ci. */
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  onSelectUnit: (unitId: string) => void;
  onHoverUnit: (unitId: string | null) => void;
}) {
  const details = useMemo(() => floorDetails(layout, floor), [layout, floor]);
  const units = useMemo(() => layout.units.filter((u) => u.floor === floor), [layout, floor]);

  return (
    <group>
      {units.map((unit) => (
        <UnitVolume
          key={unit.unitId}
          unit={unit}
          muted={muted || (highlightedUnitIds !== null && !highlightedUnitIds.has(unit.unitId))}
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
  onSelectUnit: (unitId: string) => void;
}

export function BuildingModel(
  props: BuildingModelProps & {
    hoveredUnitId: string | null;
    onHoverUnit: (unitId: string | null) => void;
  },
) {
  const { layout, hiddenFloors, activeFloor, selectedUnitId, hoveredUnitId } = props;
  const floorOf = useMemo(() => new Map(layout.units.map((u) => [u.unitId, u.floor])), [layout]);
  const ifOnFloor = (unitId: string | null, floor: number) =>
    unitId !== null && floorOf.get(unitId) === floor ? unitId : null;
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
