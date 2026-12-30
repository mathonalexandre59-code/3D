import { formatPercent } from "@/domain/program";

/**
 * Une couleur par sujet, la même dans tous les graphiques de l'analyse : le bleu nuit de l'application
 * pour le programme, l'orange pour la commune, le gris comme repère. Contrôlées par calcul : elles restent
 * distinctes entre elles, et des couleurs des typologies affichées à côté, même en cas de daltonisme.
 */
export const MARKET_COLORS = { program: "#14305a", commune: "#c8702a", france: "#8795a8" } as const;
type Series = { id: keyof typeof MARKET_COLORS; label: string };

/**
 * Deux séries de parts, ligne par ligne. C'est un vrai tableau : chaque barre porte sa valeur, et un
 * lecteur d'écran lit les mêmes chiffres.
 */
export function ShareBars({
  caption,
  series,
  rows,
}: {
  caption: string;
  series: readonly [Series, Series];
  rows: { label: string; hint?: string; values: readonly [number, number] }[];
}) {
  const largest = Math.max(0.01, ...rows.flatMap((r) => r.values));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft" aria-hidden>
        {series.map(({ id, label }) => (
          <span key={id} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px]" style={{ background: MARKET_COLORS[id] }} />
            {label}
          </span>
        ))}
      </div>
      <table className="w-full text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead className="sr-only">
          <tr>
            <td />
            {series.map(({ id, label }) => (
              <th key={id} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, hint, values }) => (
            <tr key={label} className="flex items-center gap-3 py-1.5" title={hint}>
              <th scope="row" className="w-20 shrink-0 text-left text-[13px] font-medium">
                {label}
              </th>
              <td className="contents">
                <span className="sr-only">{formatPercent(values[0])}</span>
              </td>
              <td className="min-w-0 flex-1">
                <span className="sr-only">{formatPercent(values[1])}</span>
                <span className="block space-y-0.5" aria-hidden>
                  {series.map(({ id }, i) => (
                    <span key={id} className="flex items-center gap-2">
                      <span className="flex-1">
                        <span
                          className="block h-2 rounded-r-[4px]"
                          style={{ width: `${(values[i] / largest) * 100}%`, background: MARKET_COLORS[id] }}
                        />
                      </span>
                      <span className="w-12 shrink-0 text-right text-xs leading-none text-ink-soft">{formatPercent(values[i])}</span>
                    </span>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** La fourchette d'un loyer, et l'estimation centrale. Même échelle pour toutes les lignes. */
export function RangeBar({ low, value, high, max }: { low: number; value: number; high: number; max: number }) {
  const at = (n: number) => `${(n / max) * 100}%`;
  return (
    <span className="relative block h-4" aria-hidden>
      <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
      <span
        className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full opacity-35"
        style={{ left: at(low), width: `${((high - low) / max) * 100}%`, background: MARKET_COLORS.commune }}
      />
      <span
        className="absolute top-1/2 size-2.5 -translate-1/2 rounded-full ring-2 ring-surface"
        style={{ left: at(value), background: MARKET_COLORS.commune }}
      />
    </span>
  );
}
