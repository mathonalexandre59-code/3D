import { ExternalLink, MapPin, MessageSquare, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import {
  GAP_CAUTION,
  LICENCE_URL,
  MARKET_LIMITS,
  MARKET_SOURCES,
  MISSING_HOUSEHOLDS,
  MISSING_RENTS,
  MISSING_SOCIAL,
  RENT_CAUTION,
  SALES_CAUTION,
  communeLabel,
  compareMix,
  describePriceGap,
  estimateRents,
  formatPrice,
  formatRate,
  formatRent,
  formatSocialRent,
  missingSales,
  rentCautions,
  shareOfSizes,
  typologyToExplore,
  type Commune,
  type MarketProfile,
  type MarketSourceId,
} from "@/domain/market";
import { formatArea, formatEuros, formatNumber, plural, type ProgramMetrics } from "@/domain/program";
import type { Project } from "@/domain/projects";
import { CommuneField } from "./commune-field";
import { RangeBar, ShareBars } from "./market-charts";
import type { Market } from "./use-market";

/** L'analyse de marché, à la place de la maquette. Elle suit le programme affiché, proposition comprise. */
export function MarketView({
  project,
  state,
  metrics,
  programLabel,
  busy,
  onAsk,
  onClose,
}: {
  project: Pick<Project, "city" | "isDemo">;
  state: Market;
  metrics: ProgramMetrics;
  /** Le programme comparé : « Scénario A », « la proposition »… */
  programLabel: string;
  busy: boolean;
  /** Pose une question à l'assistant. */
  onAsk: (text: string) => void;
  onClose: () => void;
}) {
  const { market } = state;
  const [changing, setChanging] = useState(false);
  const choosing = changing || !market;
  return (
    <section aria-label="Analyse de marché" className="@container flex h-full flex-col bg-surface">
      <div className="flex min-h-12 shrink-0 items-center gap-x-3 border-b border-line py-1.5 pr-2 pl-5">
        <h2 className="font-display truncate text-base font-semibold">
          {market ? (
            <>
              <span className="hidden @lg:inline">Marché local · </span>
              {communeLabel(market.commune)}
            </>
          ) : (
            "Marché local"
          )}
        </h2>
        {market && !changing && (
          <button
            type="button"
            onClick={() => setChanging(true)}
            className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-navy transition-colors hover:bg-tint"
          >
            Changer<span className="hidden @lg:inline"> de commune</span>
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="ml-auto flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-navy transition-colors hover:bg-tint"
        >
          <X className="size-4" aria-hidden />
          Voir la maquette
        </button>
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {choosing ? (
          <CommunePicker
            initialText={market ? "" : project.isDemo ? "" : project.city}
            isDemo={project.isDemo}
            state={state}
            onChosen={() => setChanging(false)}
            onCancel={market ? () => setChanging(false) : null}
          />
        ) : (
          <Analysis market={market} metrics={metrics} programLabel={programLabel} busy={busy} onAsk={onAsk} />
        )}
      </div>
    </section>
  );
}

function CommunePicker({
  initialText,
  isDemo,
  state,
  onChosen,
  onCancel,
}: {
  initialText: string;
  isDemo: boolean;
  state: Market;
  onChosen: () => void;
  onCancel: (() => void) | null;
}) {
  const [text, setText] = useState(initialText);
  const { saving, error } = state;
  const choose = async (commune: Commune) => {
    setText(communeLabel(commune));
    if (await state.choose(commune)) onChosen();
  };
  return (
    <div className="mx-auto max-w-md px-5 py-12">
      <span className="grid size-11 place-items-center rounded-xl bg-tint text-navy">
        <MapPin className="size-5" aria-hidden />
      </span>
      <h3 className="font-display mt-4 text-xl font-semibold">Dans quelle commune se trouve le projet ?</h3>
      <p className="mt-2 mb-6 text-sm leading-relaxed text-ink-soft">
        L&apos;application affiche alors les loyers, les ventes, le parc social et la taille des ménages, d&apos;après
        les données publiques de l&apos;État et de l&apos;Insee.
        {isDemo && " La Résidence Horizon est fictive : choisissez une vraie commune pour essayer."}
      </p>
      <Field id="market-commune" label="Commune ou code postal" hint="À Paris, Lyon et Marseille, choisissez un arrondissement.">
        {(props) => <CommuneField {...props} value={text} onType={setText} onSelect={(c) => void choose(c)} searchFirst disabled={saving} />}
      </Field>
      {saving && (
        <p role="status" className="mt-3 text-sm text-ink-soft">
          Chargement des données…
        </p>
      )}
      {error && (
        <Notice tone="error" className="mt-4">
          {error}
        </Notice>
      )}
      {onCancel && (
        <Button variant="secondary" className="mt-6" onClick={onCancel} disabled={saving}>
          Garder la commune actuelle
        </Button>
      )}
    </div>
  );
}

function Analysis({
  market,
  metrics,
  programLabel,
  busy,
  onAsk,
}: {
  market: MarketProfile;
  metrics: ProgramMetrics;
  programLabel: string;
  busy: boolean;
  onAsk: (text: string) => void;
}) {
  const { rents, sales, social, households, france } = market;
  const typology = typologyToExplore(market, metrics);
  const estimates = estimateRents(market, metrics);
  const priceGap = describePriceGap(market, metrics);
  const franceRent = france.social.rentPerSqm!;
  return (
    <div className="space-y-8 px-5 py-6">
      <dl className="grid grid-cols-2 gap-x-5 gap-y-5 @2xl:grid-cols-4">
        <Figure
          label="Loyer d'annonce, T1 et T2"
          value={rents && formatRent(rents.small.perSqm)}
          note={rents ? `Charges comprises. T3 et plus\u00a0: ${formatRent(rents.large.perSqm)}` : "Non publié"}
        />
        <Figure
          label="Prix médian d'un appartement"
          value={sales.apartment && formatPrice(sales.apartment.medianPerSqm)}
          note={sales.apartment ? `France : ${formatPrice(france.sales.apartment!.medianPerSqm)}` : "Non publié"}
        />
        <Figure
          label="Loyer moyen du parc social"
          value={social?.rentPerSqm ? formatSocialRent(social.rentPerSqm) : null}
          note={social?.rentPerSqm ? `Hors charges. France\u00a0: ${formatSocialRent(franceRent)}` : social ? "Protégé par le secret statistique" : "Aucun logement social"}
        />
        <Figure
          label="Logements sociaux vacants"
          value={social && formatRate(social.vacancyRate)}
          note={social ? `France : ${formatRate(france.social.vacancyRate)}` : "Aucun logement social"}
        />
      </dl>

      <Block title="Votre programme face à la commune" aside={programLabel}>
        <div className="grid gap-x-10 gap-y-8 @2xl:grid-cols-2">
          <div>
            <h4 className="mb-2 text-sm font-semibold">Types de logements</h4>
            {social ? (
              <ShareBars
                caption="Part de chaque type de logement"
                series={[{ id: "program", label: "Votre programme" }, { id: "commune", label: "Parc social de la commune" }]}
                rows={compareMix(social, metrics).map((r) => ({
                  label: r.typology === "T5" ? "T5 et plus" : r.typology,
                  hint: `${r.typology} : ${plural(metrics.byTypology[r.typology].count, "logement")} dans le programme, ${formatNumber(social.rooms[r.typology])} dans le parc social`,
                  values: [r.program, r.social],
                }))}
              />
            ) : (
              <Missing>{MISSING_SOCIAL}</Missing>
            )}
            <Source id="social" />
          </div>
          <div>
            <h4 className="mb-2 text-sm font-semibold">Taille des ménages</h4>
            {households ? (
              <ShareBars
                caption="Part des ménages selon leur taille"
                series={[{ id: "commune", label: "Commune" }, { id: "france", label: "France" }]}
                rows={HOUSEHOLD_ROWS.map(({ label, from, to }) => ({
                  label,
                  values: [shareOfSizes(households, from, to), shareOfSizes(france.households, from, to)],
                }))}
              />
            ) : (
              <Missing>{MISSING_HOUSEHOLDS}</Missing>
            )}
            <Source id="households" />
          </div>
        </div>
        <div className="mt-5 rounded-xl bg-canvas px-4 py-3.5">
          <p className="text-sm leading-relaxed text-ink-soft">{GAP_CAUTION}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Ask text="Quel programme construire ici ?" busy={busy} onAsk={onAsk} />
            {typology && <Ask text={`Propose trois variantes avec plus de ${typology}`} busy={busy} onAsk={onAsk} />}
          </div>
        </div>
      </Block>

      <Block title="Loyers d'annonce, appliqués à votre programme" aside={programLabel}>
        {!rents ? (
          <Missing>{MISSING_RENTS}</Missing>
        ) : (
          <>
            <table className="w-full text-sm tabular-nums">
              <thead className="text-xs text-ink-muted">
                <tr>
                  <th scope="col" className="py-1.5 text-left font-medium">Type</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Surface moyenne</th>
                  <th scope="col" className="py-1.5 text-right font-medium">Loyer estimé</th>
                  <th scope="col" className="py-1.5 pl-6 text-left font-medium">Fourchette</th>
                </tr>
              </thead>
              <tbody>
                {estimates.map((e) => (
                  <tr key={e.typology} className="border-t border-line">
                    <th scope="row" className="py-2 text-left font-medium">{e.typology}</th>
                    <td className="py-2 text-right text-ink-soft">{formatArea(e.area)}</td>
                    <td className="py-2 text-right font-semibold">≈ {formatEuros(e.monthly)}</td>
                    <td className="w-1/2 py-2 pl-6">
                      <span className="flex items-center gap-3">
                        <span className="hidden flex-1 @lg:block">
                          <RangeBar low={e.low} value={e.monthly} high={e.high} max={Math.max(...estimates.map((x) => x.high))} />
                        </span>
                        <span className="shrink-0 text-xs text-ink-soft @lg:w-28 @lg:text-right">
                          {formatEuros(e.low)} – {formatEuros(e.high)}
                        </span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rentCautions(market).map((text) => (
              <Notice key={text} tone="warning" className="mt-3">
                {text}
              </Notice>
            ))}
            <p className="mt-3 text-xs leading-relaxed text-ink-muted">{RENT_CAUTION}</p>
          </>
        )}
        <Source id="rents" />
      </Block>

      <div className="grid gap-x-10 gap-y-8 @2xl:grid-cols-2">
        <Block title="Ventes">
          {sales.apartment || sales.house ? (
            <>
              <CompareTable
                rows={[
                  ["Appartement", sales.apartment && formatPrice(sales.apartment.medianPerSqm), formatPrice(france.sales.apartment!.medianPerSqm)],
                  ["Maison", sales.house && formatPrice(sales.house.medianPerSqm), formatPrice(france.sales.house!.medianPerSqm)],
                  ["Appartements vendus", sales.apartment && formatNumber(sales.apartment.sales), null],
                  ["Maisons vendues", sales.house && formatNumber(sales.house.sales), null],
                ]}
              />
              <p className="mt-3 text-xs leading-relaxed text-ink-muted">Prix médians au m². {SALES_CAUTION}</p>
              {priceGap && <p className="mt-2 text-sm font-medium">{priceGap}</p>}
            </>
          ) : (
            <Missing>{missingSales(market.commune)}</Missing>
          )}
          <Source id="sales" />
        </Block>
        <Block title="Parc social">
          {social ? (
            <CompareTable
              rows={[
                ["Logements", formatNumber(social.total), formatNumber(france.social.total)],
                ["Pour 100 résidences", formatNumber(social.per100Homes), formatNumber(france.social.per100Homes)],
                ["Vacants depuis plus de 3 mois", formatRate(social.longVacancyRate), formatRate(france.social.longVacancyRate)],
                ["Nouveaux locataires dans l'année", formatRate(social.turnoverRate), formatRate(france.social.turnoverRate)],
                ["Loyer hors charges, 5 ans ou moins", social.recentRentPerSqm === null ? null : formatSocialRent(social.recentRentPerSqm), formatSocialRent(france.social.recentRentPerSqm!)],
              ]}
            />
          ) : (
            <Missing>{MISSING_SOCIAL}</Missing>
          )}
          {social && <p className="mt-3 text-xs leading-relaxed text-ink-muted">Le nombre pour 100 résidences n&apos;est pas le taux de la loi SRU.</p>}
          <Source id="social" />
        </Block>
      </div>

      <Block title="Ce que ces données ne disent pas">
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-ink-soft marker:text-line-strong">
          {MARKET_LIMITS.map((limit) => (
            <li key={limit}>{limit}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs leading-relaxed text-ink-muted">
          Données publiques réutilisées sous{" "}
          <a href={LICENCE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
            Licence Ouverte 2.0
          </a>
          . Les loyers mensuels et les écarts sont calculés par l&apos;application à partir de ces chiffres ; aucun ne vient de l&apos;IA.
        </p>
      </Block>
    </div>
  );
}

const HOUSEHOLD_ROWS = [
  { label: "1 personne", from: 1, to: 1 },
  { label: "2", from: 2, to: 2 },
  { label: "3", from: 3, to: 3 },
  { label: "4", from: 4, to: 4 },
  { label: "5 et plus", from: 5, to: 6 },
];

function Figure({ label, value, note }: { label: string; value: string | null; note: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-display mt-1 text-xl font-semibold tabular-nums">{value ?? "–"}</dd>
      <dd className="mt-0.5 text-xs text-ink-soft">{note}</dd>
    </div>
  );
}

function Block({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 border-b border-line pb-2">
        <h3 className="font-display text-base font-semibold">{title}</h3>
        {aside && <p className="text-xs text-ink-muted">{aside}</p>}
      </div>
      {children}
    </section>
  );
}

/** La commune face à la France. */
function CompareTable({ rows }: { rows: [label: string, commune: string | null, france: string | null][] }) {
  return (
    <table className="w-full text-sm tabular-nums">
      <thead className="text-xs text-ink-muted">
        <tr>
          <td />
          <th scope="col" className="py-1.5 text-right font-medium">Commune</th>
          <th scope="col" className="py-1.5 pl-4 text-right font-medium">France</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, commune, france]) => (
          <tr key={label} className="border-t border-line">
            <th scope="row" className="py-2 text-left font-normal text-ink-soft">{label}</th>
            <td className="py-2 text-right font-semibold whitespace-nowrap">{commune ?? "–"}</td>
            <td className="py-2 pl-4 text-right whitespace-nowrap text-ink-soft">{france ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const Missing = ({ children }: { children: ReactNode }) => (
  <p className="rounded-lg bg-canvas px-3.5 py-3 text-sm text-ink-soft">{children}</p>
);

function Source({ id }: { id: MarketSourceId }) {
  const { credit, period, published, url } = MARKET_SOURCES[id];
  return (
    <p className="mt-3 text-xs leading-relaxed text-ink-muted">
      Source&nbsp;:{" "}
      <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-ink">
        {credit}
        <ExternalLink className="mb-0.5 ml-1 inline size-3" aria-hidden />
      </a>
      . Données&nbsp;: {period}. Publication&nbsp;: {published}.
    </p>
  );
}

function Ask({ text, busy, onAsk }: { text: string; busy: boolean; onAsk: (text: string) => void }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => onAsk(text)}
      className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-left text-sm text-navy transition-colors hover:border-line-strong hover:bg-tint disabled:opacity-50"
    >
      <MessageSquare className="size-3.5 shrink-0" aria-hidden />
      {text}
    </button>
  );
}
