import { TYPOLOGY_COLORS } from "@/components/typology-colors";
import { GEOMETRY, facadeOpenings, type BuildingLayout } from "@/domain/building";

const LEVEL = GEOMETRY.floorHeight;
const SLAB = 0.3;

/** La façade d'un bâtiment, dessinée d'après les vraies fenêtres de la maquette. L'origine est au sol, à gauche. */
export function facadeOf(layout: BuildingLayout) {
  const [building] = layout.buildings;
  const cages = layout.cages.filter((c) => c.building === building.index);
  const units = layout.units.filter((u) => u.building === building.index && u.side === "front");
  const left = Math.min(...cages.map((c) => c.footprint.x - c.footprint.width / 2));
  const right = Math.max(...cages.map((c) => c.footprint.x + c.footprint.width / 2));
  return { cages, units, left, width: right - left, levels: building.levels };
}

export function Facade({ layout }: { layout: BuildingLayout }) {
  const { cages, units, left } = facadeOf(layout);
  return (
    <g>
      {cages.map(({ name, footprint, core, levels }) => (
        <g key={name}>
          <rect x={footprint.x - footprint.width / 2 - left} y={-levels * LEVEL - GEOMETRY.parapet} width={footprint.width} height={levels * LEVEL + GEOMETRY.parapet} fill="#f6f8fa" />
          <rect x={core.x - core.width / 2 - left + 0.25} y={-levels * LEVEL} width={core.width - 0.5} height={levels * LEVEL} fill="#b9d3ea" />
        </g>
      ))}
      {units.map((unit) => {
        const base = -unit.floor * LEVEL - SLAB;
        return (
          <g key={unit.unitId}>
            <rect x={unit.x - unit.width / 2 - left + 0.1} y={base - (LEVEL - SLAB)} width={unit.width - 0.2} height={LEVEL - SLAB} fill={TYPOLOGY_COLORS[unit.typology].fill} />
            {facadeOpenings(unit).map((o) => (
              <g key={o.x}>
                <rect x={o.x - o.width / 2 - left - 0.09} y={base - o.bottom - o.height - 0.09} width={o.width + 0.18} height={o.height + 0.18} fill="#f6f8fa" />
                <rect x={o.x - o.width / 2 - left} y={base - o.bottom - o.height} width={o.width} height={o.height} fill="#33506f" />
                <rect x={o.x - left - 0.04} y={base - o.bottom - o.height} width={0.08} height={o.height} fill="#f6f8fa" />
              </g>
            ))}
            {unit.floor > 0 &&
              facadeOpenings(unit)
                .filter((o) => o.kind === "french")
                .map((o) => <rect key={o.x} x={o.x - o.width / 2 - left - 0.5} y={base - 1} width={o.width + 1} height={1} fill="#fff" fillOpacity={0.45} stroke="#fff" strokeWidth={0.06} />)}
          </g>
        );
      })}
    </g>
  );
}
