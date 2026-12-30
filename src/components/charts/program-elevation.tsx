import { computeMetrics, floorLabel, formatRoundArea, type Program } from "@/domain/program";
import { COMMON_COLOR, TYPOLOGY_COLORS } from "../typology-colors";

/**
 * Coupe schématique : une ligne par niveau, un rectangle par logement, dont la
 * largeur est proportionnelle à la surface. Dessinée à partir du programme réel.
 */
export function ProgramElevation({
  program,
  height = 112,
  showLabels = false,
}: {
  program: Program;
  height?: number;
  showLabels?: boolean;
}) {
  const metrics = computeMetrics(program);
  const widest = Math.max(...metrics.byFloor.map((f) => f.habitableArea));
  const width = 400;
  const gutter = showLabels ? 42 : 0;
  const gap = program.floorCount > 12 ? 1 : 2;
  const rowHeight = Math.min((height - 6) / program.floorCount, 34);
  const top = height - 6 - rowHeight * program.floorCount;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="block w-full"
      role="img"
      aria-label={`Schéma des niveaux : ${metrics.byFloor
        .map((f) => `${floorLabel(f.floor)}, ${f.unitCount} logements, ${formatRoundArea(f.habitableArea)}`)
        .join(" ; ")}`}
    >
      {metrics.byFloor.map(({ floor, habitableArea }) => {
        const y = top + (program.floorCount - 1 - floor) * rowHeight;
        const scale = (width - gutter) / widest;
        let x = gutter + ((widest - habitableArea) * scale) / 2;
        return (
          <g key={floor}>
            {showLabels && (
              <text x={0} y={y + rowHeight / 2} dominantBaseline="central" fontSize={12} fill="#607089">
                {floorLabel(floor)}
              </text>
            )}
            {program.units
              .filter((u) => u.floor === floor)
              .map((unit) => {
                const w = unit.area * scale;
                const rect = (
                  <rect
                    key={unit.id}
                    x={x}
                    y={y}
                    width={Math.max(w - gap, 0.5)}
                    height={rowHeight - gap}
                    rx={Math.min(1.5, rowHeight / 4)}
                    fill={TYPOLOGY_COLORS[unit.typology].fill}
                  />
                );
                x += w;
                return rect;
              })}
          </g>
        );
      })}
      <rect x={gutter} y={height - 4} width={width - gutter} height={1.5} fill={COMMON_COLOR} />
    </svg>
  );
}
