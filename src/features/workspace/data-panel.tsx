"use client";

import { clsx } from "clsx";
import { CircleCheck, Sofa } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { ChartTooltip, Swatch } from "@/components/charts/swatch";
import { TypologyBar } from "@/components/charts/typology-bar";
import { TYPOLOGY_COLORS } from "@/components/typology-colors";
import { Notice } from "@/components/ui/notice";
import type { BuildingLayout } from "@/domain/building";
import {
  TYPOLOGIES,
  byTypology,
  floorLabel,
  formatArea,
  formatEuros,
  formatNumber,
  formatPercent,
  formatRoundArea,
  plural,
  type ProgramMetrics,
  type RuleWarning,
} from "@/domain/program";
import type { MarketProfile } from "@/domain/market";
import { ProgramAlerts } from "../design/program-alerts";
import { MarketSummary } from "../market/market-summary";
import { DocumentList } from "../documents/document-list";
import { GroundSummary } from "../site/ground-summary";
import { HistoryList } from "./history-list";

interface DataPanelProps {
  layout: BuildingLayout;
  metrics: ProgramMetrics;
  lockedTotalUnits: number | null;
  warnings: RuleWarning[];
  /** Rappel affiché quand les chiffres ne sont pas ceux du programme actuel. */
  previewNotice: string | null;
  history: ComponentProps<typeof HistoryList>;
  plans: ComponentProps<typeof DocumentList>;
  market: { profile: MarketProfile | null; onOpen: () => void };
  ground: ComponentProps<typeof GroundSummary>;
  design: ComponentProps<typeof ProgramAlerts>;
  activeFloor: number | null;
  /** Les logements dont l'intérieur a été modifié et enregistré. */
  arrangedUnitIds: ReadonlySet<string>;
  selectedUnitId: string | null;
  onSelectFloor: (floor: number | null) => void;
  onLocateUnit: (unitId: string) => void;
}

export function DataPanel(props: DataPanelProps) {
  const [tab, setTab] = useState<"summary" | "units" | "history" | "plans">(props.plans.openId ? "plans" : "summary");
  // L'historique et les plans ne dépendent pas du programme affiché.
  const showsFigures = tab === "summary" || tab === "units";
  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 border-b border-line px-4 pt-3" role="tablist" aria-label="Données du projet">
        {(
          [
            ["summary", "Synthèse"],
            ["units", "Logements"],
            ["history", "Historique"],
            ["plans", "Plans"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            id={`tab-${id}`}
            role="tab"
            type="button"
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            onClick={() => setTab(id)}
            className={clsx(
              "-mb-px border-b-2 px-1.5 pt-1 pb-2.5 text-sm font-semibold transition-colors",
              tab === id ? "border-navy text-navy" : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="relative min-h-0 flex-1 overflow-y-auto">
        {props.previewNotice && showsFigures && (
          <p role="status" className="sticky top-0 z-20 border-b border-line bg-tint px-5 py-2.5 text-sm font-medium text-navy">
            {props.previewNotice}
          </p>
        )}
        {tab === "summary" && <Summary {...props} />}
        {tab === "units" && <UnitList {...props} />}
        {tab === "history" && <HistoryList {...props.history} />}
        {tab === "plans" && <DocumentList {...props.plans} />}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-line px-5 py-5 last:border-b-0">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Summary({ metrics, lockedTotalUnits, warnings, market, ground, design, activeFloor, onSelectFloor }: DataPanelProps) {
  const figures = [
    ["Logements", formatNumber(metrics.totalUnits)],
    ["Niveaux", formatNumber(metrics.floorCount)],
    ["Surface habitable", formatRoundArea(metrics.habitableArea)],
    ["Surface moyenne", metrics.averageUnitArea === null ? "–" : formatArea(metrics.averageUnitArea)],
  ];
  const largestArea = Math.max(...TYPOLOGIES.map((t) => metrics.byTypology[t].totalArea));
  const busiestFloor = Math.max(...metrics.byFloor.map((f) => f.unitCount));

  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 border-b border-line px-5 py-5">
        {figures.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="font-display text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <Section title="Répartition des typologies">
        <TypologyBar size="tall" counts={byTypology((t) => metrics.byTypology[t].count)} />
        <table className="mt-3 w-full text-sm tabular-nums">
          <thead className="text-xs text-ink-muted">
            <tr>
              <th scope="col" className="py-1.5 text-left font-medium">Type</th>
              <th scope="col" className="py-1.5 text-right font-medium">Nombre</th>
              <th scope="col" className="py-1.5 text-right font-medium">Part</th>
              <th scope="col" className="py-1.5 text-right font-medium">Surface moyenne</th>
            </tr>
          </thead>
          <tbody>
            {TYPOLOGIES.map((t) => {
              const { count, averageArea } = metrics.byTypology[t];
              return (
                <tr key={t} className={clsx("border-t border-line", count === 0 && "text-ink-muted")}>
                  <th scope="row" className="py-1.5 text-left font-medium">
                    <span className="flex items-center gap-2">
                      <Swatch typology={t} />
                      {t}
                    </span>
                  </th>
                  <td className="text-right">{count}</td>
                  <td className="text-right">{formatPercent(count / metrics.totalUnits)}</td>
                  <td className="text-right">{averageArea === null ? "–" : formatArea(averageArea)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>

      <Section title="Surface habitable par typologie">
        <ul className="space-y-2.5">
          {TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0).map((t) => {
            const { totalArea, count } = metrics.byTypology[t];
            return (
              <li key={t} className="grid grid-cols-[1.75rem_1fr] items-center gap-2 text-sm">
                <span className="font-medium">{t}</span>
                <span className="flex items-center gap-2">
                  <span
                    className="group/mark relative h-3.5 rounded-r-[4px]"
                    style={{ width: `${(totalArea / largestArea) * 72}%`, background: TYPOLOGY_COLORS[t].fill }}
                  >
                    <ChartTooltip>
                      {count} × {formatArea(totalArea / count)} = {formatArea(totalArea)}
                    </ChartTooltip>
                  </span>
                  <span className="whitespace-nowrap tabular-nums">{formatRoundArea(totalArea)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title="Répartition par niveau">
        <ul className="-mx-2 space-y-0.5">
          {[...metrics.byFloor].reverse().map((f) => (
            <li key={f.floor}>
              <button
                type="button"
                aria-pressed={activeFloor === f.floor}
                aria-label={`${floorLabel(f.floor)} : ${f.unitCount} logements, ${formatRoundArea(f.habitableArea)}`}
                onClick={() => onSelectFloor(activeFloor === f.floor ? null : f.floor)}
                className={clsx(
                  "grid w-full grid-cols-[2.5rem_1fr_1.5rem_4.25rem] items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors",
                  activeFloor === f.floor ? "bg-tint" : "hover:bg-canvas",
                )}
              >
                <span className="font-medium">{floorLabel(f.floor)}</span>
                <span style={{ width: `${(f.unitCount / busiestFloor) * 100}%` }}>
                  <TypologyBar counts={f.counts} />
                </span>
                <span className="text-right tabular-nums">{f.unitCount}</span>
                <span className="text-right text-ink-muted tabular-nums">{formatRoundArea(f.habitableArea)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Terrain et consignes">
        <GroundSummary {...ground} />
      </Section>

      <Section title="Conception des logements">
        <ProgramAlerts {...design} />
      </Section>

      <Section title="Données complémentaires">
        <dl className="space-y-2 text-sm">
          {[
            ...(lockedTotalUnits === null ? [] : [["Total à conserver", plural(lockedTotalUnits, "logement")]]),
            ["Parties communes", metrics.commonArea === null ? null : formatRoundArea(metrics.commonArea)],
            ["Prix au m² habitable", metrics.pricePerSqm === null ? null : formatEuros(metrics.pricePerSqm)],
            ["Montant estimatif", metrics.estimatedAmount === null ? null : formatEuros(metrics.estimatedAmount)],
            ["Budget prévisionnel", metrics.budget === null ? null : formatEuros(metrics.budget)],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-ink-soft">{label}</dt>
              <dd className={value ? "font-medium tabular-nums" : "text-ink-muted"}>{value ?? "Non renseigné"}</dd>
            </div>
          ))}
        </dl>
        {[metrics.commonArea, metrics.pricePerSqm, metrics.budget].includes(null) && (
          <p className="mt-3 text-xs text-ink-muted">
            Donnez vos propres valeurs à l&apos;assistant, par exemple « Le budget est de 8 millions d&apos;euros ».
          </p>
        )}
      </Section>

      <Section title="Marché local">
        <MarketSummary {...market} />
      </Section>

      <Section title="Contrôles de cohérence">
        {warnings.length === 0 ? (
          <p className="flex items-center gap-2 text-sm">
            <CircleCheck className="size-4 text-good" aria-hidden />
            Aucune incohérence détectée
          </p>
        ) : (
          <div className="space-y-2">
            {warnings.map((w) => (
              <Notice key={w.message} tone="warning">
                {w.message}
              </Notice>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-ink-muted">
          Vérification informatique des données saisies. Elle ne remplace pas l&apos;avis d&apos;un architecte
          ou d&apos;un bureau de contrôle.
        </p>
      </Section>
    </>
  );
}

function UnitList({ layout, activeFloor, arrangedUnitIds, selectedUnitId, onSelectFloor, onLocateUnit }: DataPanelProps) {
  const floors = Array.from({ length: layout.floorCount }, (_, i) => i).filter(
    (floor) => activeFloor === null || floor === activeFloor,
  );
  return (
    <div className="px-3 py-4">
      {activeFloor !== null && (
        <p className="mb-3 px-2 text-sm text-ink-soft">
          Niveau {floorLabel(activeFloor)} uniquement.{" "}
          <button type="button" onClick={() => onSelectFloor(null)} className="font-semibold text-navy underline underline-offset-4">
            Tout afficher
          </button>
        </p>
      )}
      {floors.map((floor) => {
        const units = layout.units.filter((u) => u.floor === floor);
        return (
          <section key={floor} className="mb-5" aria-label={`Niveau ${floorLabel(floor)}`}>
            <h2 className="flex justify-between px-2 pb-1.5 text-xs font-medium text-ink-muted">
              {floorLabel(floor)}
              <span>{units.length} logements</span>
            </h2>
            <ul>
              {units.map((unit) => (
                <li key={unit.unitId}>
                  <button
                    type="button"
                    aria-pressed={unit.unitId === selectedUnitId}
                    onClick={() => onLocateUnit(unit.unitId)}
                    className={clsx(
                      "grid w-full grid-cols-[4rem_1fr_auto] items-center rounded-lg px-2 py-1.5 text-left text-sm tabular-nums transition-colors",
                      unit.unitId === selectedUnitId ? "bg-tint font-semibold text-navy" : "hover:bg-canvas",
                    )}
                  >
                    <span>{unit.label}</span>
                    <span className="flex items-center gap-2">
                      <Swatch typology={unit.typology} />
                      {unit.typology}
                      {arrangedUnitIds.has(unit.unitId) && (
                        <span title="Intérieur aménagé" className="text-ink-muted">
                          <Sofa className="size-4" aria-hidden />
                          <span className="sr-only">, intérieur aménagé</span>
                        </span>
                      )}
                    </span>
                    <span>{formatArea(unit.area)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
