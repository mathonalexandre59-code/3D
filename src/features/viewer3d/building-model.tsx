"use client";

import { Edges } from "@react-three/drei";
import { memo, useCallback, useMemo } from "react";
import { Color, MeshBasicMaterial } from "three";
import { COMMON_COLOR, TYPOLOGY_COLORS } from "@/components/typology-colors";
import type { BuildingLayout, Cage, PlacedUnit } from "@/domain/building";
import type { UnitInterior } from "@/domain/interior";
import { SLAB, WALL_HEIGHT, cutFloor, floorBase, floorDetails, matterOf, roofBoxes, type Wall } from "./geometry";
import { InstancedBoxes } from "./instanced-boxes";
import { INTERIOR_CUT, Interiors } from "./interiors";
import { paintOf } from "./matter/matters";

/** Couleur éclaircie, pour ce qui passe au second plan : étages inférieurs, logements inchangés. */
const mixed = (color: string, other: string, amount: number) => `#${new Color(color).lerp(new Color(other), amount).getHexString()}`;
const faded = (color: string) => mixed(color, "#e9e7e2", 0.74);

/** La zone cliquable d'un logement. Elle ne se dessine pas : on voit les vraies façades. */
const unseen = new MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const UnitZone = memo(function UnitZone({ unit, height, selected, onSelect, onHover }: {
  unit: PlacedUnit;
  height: number;
  selected: boolean;
  onSelect: (unitId: string) => void;
  onHover: (unitId: string | null) => void;
}) {
  return (
    <mesh
      position={[unit.x, floorBase(unit.floor) + SLAB + height / 2, unit.z]}
      material={unseen}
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
      <boxGeometry args={[unit.width + 0.3, height, unit.depth + 0.38]} />
      {selected && <Edges scale={1.002} color="#0e1b2e" lineWidth={2.5} />}
    </mesh>
  );
});

const Floor = memo(function Floor({
  layout,
  floor,
  muted,
  interiors,
  colored,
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
  colored: boolean;
  highlightedUnitIds: ReadonlySet<string> | null;
  /** `null` si le logement concerné est à un autre niveau : évite de redessiner celui-ci. */
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  onSelectUnit: (unitId: string) => void;
  onHoverUnit: (unitId: string | null) => void;
}) {
  const isOpen = interiors !== null;
  const units = useMemo(() => layout.units.filter((u) => u.floor === floor), [layout, floor]);
  const { details, walls } = useMemo(() => {
    const opened = new Set(interiors?.map((i) => i.shell.unitId));
    const whole = floorDetails(layout, floor);
    // Derrière la façade, chaque logement est un volume plein, sauf s'il est ouvert.
    const bodies = units
      .filter((u) => !opened.has(u.unitId))
      .map((u): Wall => ({
        unitId: u.unitId,
        matter: matterOf(layout.cages, layout.cages.find((c) => c.name === u.cage)!, floor),
        position: [u.x, floorBase(floor) + layout.floorHeight / 2, u.z],
        size: [u.width, layout.floorHeight, u.depth],
      }));
    whole.walls.push(...bodies);
    const details = isOpen ? cutFloor(whole, floor, INTERIOR_CUT) : whole;
    return { details, walls: (["brick", "render"] as const).map((matter) => ({ matter, boxes: details.walls.filter((w) => w.matter === matter) })) };
  }, [layout, floor, units, isOpen, interiors]);

  /** La couleur d'un logement : celle de son type, sur toute la façade ou seulement quand il est désigné. */
  const unitPaint = useCallback(
    (unitId: string) => {
      const { fill } = TYPOLOGY_COLORS[units.find((u) => u.unitId === unitId)!.typology];
      const isNamed = highlightedUnitIds?.has(unitId) ?? false;
      const isBack = muted || (highlightedUnitIds !== null && !isNamed);
      if (unitId === selectedUnitId) return paintOf(fill, 0.94);
      if (unitId === hoveredUnitId) return colored ? paintOf(mixed(isBack ? faded(fill) : fill, "#ffffff", 0.4), 1) : paintOf(fill, 0.6);
      if (colored) return paintOf(mixed(isBack ? faded(fill) : fill, "#ffffff", 0.14), 1);
      return isNamed && !muted ? paintOf(fill, 0.94) : null;
    },
    [units, highlightedUnitIds, muted, colored, selectedUnitId, hoveredUnitId],
  );
  const floorPaint = useCallback(
    (unitId: string) => {
      const paint = unitPaint(unitId);
      // Sous les meubles, une teinte claire suffit.
      return paint && paintOf(mixed(`#${new Color(paint[0], paint[1], paint[2]).getHexString()}`, "#ffffff", 0.55), colored ? 0.9 : paint[3] * 0.8);
    },
    [unitPaint, colored],
  );
  const common = useMemo(() => paintOf(muted ? faded(COMMON_COLOR) : COMMON_COLOR, 1), [muted]);
  const commonPaint = useCallback(() => (colored ? common : null), [colored, common]);

  return (
    <group>
      {interiors && <Interiors interiors={interiors} floorPaint={floorPaint} />}
      {units.map((unit) => (
        <UnitZone key={unit.unitId} unit={unit} height={isOpen ? INTERIOR_CUT : WALL_HEIGHT} selected={unit.unitId === selectedUnitId} onSelect={onSelectUnit} onHover={onHoverUnit} />
      ))}
      {walls.map(({ matter, boxes }) => (
        <Walls key={matter} matter={matter} boxes={boxes} unitPaint={unitPaint} common={colored ? common : null} />
      ))}
      <InstancedBoxes boxes={details.slabs} matter="slab" castShadow />
      <InstancedBoxes boxes={details.balconies} matter="concrete" castShadow />
      <InstancedBoxes boxes={details.sills} matter="sill" />
      <InstancedBoxes boxes={details.frames} matter="metal" />
      <InstancedBoxes boxes={details.glazing} matter="pane" />
      <InstancedBoxes boxes={details.shutters} matter="shutter" />
      <InstancedBoxes boxes={details.handrails} matter="metal" castShadow />
      <InstancedBoxes boxes={details.corridors} matter="common" castShadow />
      <InstancedBoxes boxes={details.residuals} matter="common" paint={commonPaint} castShadow />
      <InstancedBoxes boxes={details.coreWalls} matter="common" castShadow />
      <InstancedBoxes boxes={details.stairs} matter="stair" />
      <InstancedBoxes boxes={details.mullions} matter="metal" />
      <InstancedBoxes boxes={details.doors} matter="door" />
      <InstancedBoxes boxes={details.coreGlass} matter="clear" />
      <InstancedBoxes boxes={details.railings} matter="bars" />
    </group>
  );
});

type Paint = ReturnType<typeof paintOf> | null;
function Walls({ matter, boxes, unitPaint, common }: { matter: Wall["matter"]; boxes: readonly Wall[]; unitPaint: (unitId: string) => Paint; common: Paint }) {
  const paint = useCallback(
    (i: number) => {
      const { unitId } = boxes[i];
      return unitId === null ? common : unitPaint(unitId);
    },
    [boxes, unitPaint, common],
  );
  return <InstancedBoxes boxes={boxes} matter={matter} paint={paint} overlap={0.012} castShadow />;
}

function Roof({ cage, matter }: { cage: Cage; matter: Wall["matter"] }) {
  const { parapets, copings, gravel, shed, equipment } = useMemo(() => roofBoxes(cage), [cage]);
  const bare = useCallback(() => null, []);
  return (
    <>
      <InstancedBoxes boxes={parapets} matter={matter} paint={bare} castShadow />
      <InstancedBoxes boxes={copings} matter="coping" castShadow />
      <InstancedBoxes boxes={gravel} matter="gravel" />
      <InstancedBoxes boxes={shed} matter="common" paint={bare} castShadow />
      <InstancedBoxes boxes={equipment} matter="equipment" castShadow />
    </>
  );
}

export interface BuildingModelProps {
  layout: BuildingLayout;
  hiddenFloors: ReadonlySet<number>;
  /** Étage étudié : ceux du dessus sont retirés. */
  activeFloor: number | null;
  /** Vrai : chaque logement est peint à la couleur de son type. Faux : de vraies matières de façade. */
  colored: boolean;
  /** Si renseigné, ces logements prennent la couleur de leur type et les autres passent au second plan. */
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
            colored={props.colored}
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
          cage.levels > 0 && isVisible(cage.levels - 1) ? <Roof key={cage.name} cage={cage} matter={matterOf(layout.cages, cage, cage.levels - 1)} /> : null,
        )}
    </group>
  );
}
