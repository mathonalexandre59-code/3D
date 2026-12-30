import { TYPOLOGIES, formatPercent, plural, type ByTypology } from "@/domain/program";
import { TYPOLOGY_COLORS } from "../typology-colors";
import { ChartTooltip } from "./swatch";

/** Barre segmentée : la part de chaque typologie dans un ensemble de logements. */
export function TypologyBar({
  counts,
  size = "thin",
}: {
  counts: ByTypology<number>;
  size?: "thin" | "tall";
}) {
  const total = TYPOLOGIES.reduce((sum, t) => sum + counts[t], 0);
  const present = TYPOLOGIES.filter((t) => counts[t] > 0);
  const summary = present.map((t) => plural(counts[t], t, t)).join(", ");
  return (
    <div role="img" aria-label={summary} className={size === "tall" ? "flex h-7 gap-0.5" : "flex h-2 gap-0.5"}>
      {present.map((t, i) => {
        const share = counts[t] / total;
        return (
          <div
            key={t}
            className="group/mark relative flex min-w-0.5 items-center"
            style={{
              flexGrow: counts[t],
              flexBasis: 0,
              background: TYPOLOGY_COLORS[t].fill,
              color: TYPOLOGY_COLORS[t].text,
              borderRadius:
                size === "tall" ? 4 : `${i === 0 ? 4 : 0}px ${i === present.length - 1 ? "4px 4px" : "0 0"} ${i === 0 ? 4 : 0}px`,
            }}
          >
            {size === "tall" && share >= 0.12 && (
              <span className="px-2 text-xs font-semibold tabular-nums">{formatPercent(share)}</span>
            )}
            <ChartTooltip>
              {t} : {plural(counts[t], "logement")} ({formatPercent(share)})
            </ChartTooltip>
          </div>
        );
      })}
    </div>
  );
}
