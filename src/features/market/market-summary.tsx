import { communeLabel, formatPrice, formatRent, formatSocialRent, type MarketProfile } from "@/domain/market";

/** Le marché en quelques chiffres, dans la synthèse du projet. L'analyse complète s'ouvre à côté. */
export function MarketSummary({ profile, onOpen }: { profile: MarketProfile | null; onOpen: () => void }) {
  const link = "text-sm font-semibold text-navy underline-offset-4 hover:underline";
  if (!profile) {
    return (
      <>
        <p className="mb-2 text-sm text-ink-soft">Loyers, ventes, parc social et ménages, d&apos;après des données publiques sourcées.</p>
        <button type="button" onClick={onOpen} className={link}>
          Choisir la commune
        </button>
      </>
    );
  }
  const { commune, rents, sales, social } = profile;
  const rows: [string, string | null][] = [
    ["Commune", communeLabel(commune)],
    ["Loyer d'annonce, T3 et plus", rents && formatRent(rents.large.perSqm)],
    ["Loyer du parc social, hors charges", social?.rentPerSqm ? formatSocialRent(social.rentPerSqm) : null],
    ["Prix médian, appartement", sales.apartment && formatPrice(sales.apartment.medianPerSqm)],
  ];
  return (
    <>
      <dl className="mb-3 space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-ink-soft">{label}</dt>
            <dd className={value ? "text-right font-medium tabular-nums" : "text-ink-muted"}>{value ?? "Non publié"}</dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={onOpen} className={link}>
        Voir l&apos;analyse et les sources
      </button>
    </>
  );
}
