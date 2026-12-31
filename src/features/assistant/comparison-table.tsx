import { ArrowRight } from "lucide-react";
import { Swatch } from "@/components/charts/swatch";
import { COMPARED_FORMATS, type ComparisonRow } from "@/domain/changes";
import { TYPOLOGIES } from "@/domain/program";

/** Une valeur comparée, telle qu'elle s'écrit ; un tiret quand elle n'existe pas. */
export const show = (row: ComparisonRow, value: number | null) => (value === null ? "–" : COMPARED_FORMATS[row.unit](value));

/** Tableau « avant → après », limité aux données qui changent. */
export function ComparisonRows({
  caption,
  before = "Avant",
  after = "Après",
  showHeader = false,
  rows,
}: {
  caption: string;
  before?: string;
  after?: string;
  showHeader?: boolean;
  rows: ComparisonRow[];
}) {
  if (rows.length === 0) return null;
  return (
    <table className="w-full text-sm tabular-nums">
      <caption className="sr-only">{caption}</caption>
      <thead className={showHeader ? "border-b border-line text-xs text-ink-muted" : "sr-only"}>
        <tr>
          <th scope="col" className="py-2 pl-4 text-left font-medium">
            <span className="sr-only">Donnée</span>
          </th>
          <th scope="col" className="py-2 text-right font-medium">{before}</th>
          <th scope="col" className="py-2 pr-4 text-right font-medium">{after}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const typology = TYPOLOGIES.find((t) => t === row.key);
          return (
            <tr key={row.key} className="border-b border-line last:border-b-0">
              <th scope="row" className="py-2 pr-2 pl-4 text-left font-normal text-ink-soft">
                <span className="flex items-center gap-2">
                  {typology && <Swatch typology={typology} />}
                  {row.label}
                </span>
              </th>
              <td className="py-2 text-right whitespace-nowrap text-ink-muted">{show(row, row.before)}</td>
              <td className="py-2 pr-4 pl-1.5 text-right font-semibold whitespace-nowrap">
                <ArrowRight className="mr-1.5 inline size-3 text-ink-muted" aria-hidden />
                {show(row, row.after)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
