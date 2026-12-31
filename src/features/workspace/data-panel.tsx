"use client";

import { clsx } from "clsx";
import { Eye, EyeOff, Sofa } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { Swatch } from "@/components/charts/swatch";
import { TypologyBar } from "@/components/charts/typology-bar";
import { Disclosure } from "@/components/ui/disclosure";
import { Tabs } from "@/components/ui/tabs";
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
} from "@/domain/program";
import { ChecksSummary } from "./checks-summary";
import { HistoryList } from "./history-list";

interface DataPanelProps {
  layout: BuildingLayout;
  metrics: ProgramMetrics;
  lockedTotalUnits: number | null;
  /** Rappel affiché quand les chiffres ne sont pas ceux du programme actuel. */
  previewNotice: string | null;
  history: ComponentProps<typeof HistoryList>;
  checks: ComponentProps<typeof ChecksSummary>;
  activeFloor: number | null;
  hiddenFloors: ReadonlySet<number>;
  /** Les logements dont l'intérieur a été modifié et enregistré. */
  arrangedUnitIds: ReadonlySet<string>;
  selectedUnitId: string | null;
  onSelectFloor: (floor: number | null) => void;
  onToggleFloor: (floor: number) => void;
  onLocateUnit: (unitId: string) => void;
  /** Rend la place à la maquette, où l'essentiel reste affiché. */
  onClose: () => void;
}

const TABS = [
  ["summary", "Synthèse"],
  ["units", "Logements"],
  ["history", "Historique"],
] as const;

/** Le détail du bâtiment, à droite de la maquette. Il s'ouvre à la demande : l'essentiel est écrit sur la maquette. */
export function DataPanel(props: DataPanelProps) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("summary");
  return (
    <div className="flex h-full flex-col">
      <Tabs id="data" label="Données du projet" tabs={TABS} value={tab} onChange={setTab} onClose={props.onClose} />
      <div id={`data-panel-${tab}`} role="tabpanel" aria-labelledby={`data-tab-${tab}`} className="relative min-h-0 flex-1 overflow-y-auto">
        {props.previewNotice && tab !== "history" && (
          <p role="status" className="sticky top-0 z-20 border-b border-line bg-tint px-5 py-2.5 text-sm font-medium text-navy">
            {props.previewNotice}
          </p>
        )}
        {tab === "summary" && <Summary {...props} />}
        {tab === "units" && <UnitList {...props} />}
        {tab === "history" && <HistoryList {...props.history} />}
      </div>
    </div>
  );
}

function Summary({ metrics, lockedTotalUnits, checks, activeFloor, hiddenFloors, onSelectFloor, onToggleFloor }: DataPanelProps) {
  const figures = [
    ["Logements", formatNumber(metrics.totalUnits)],
    ["Niveaux", formatNumber(metrics.floorCount)],
    ["Surface habitable", formatRoundArea(metrics.habitableArea)],
    ["Surface moyenne", metrics.averageUnitArea === null ? "–" : formatArea(metrics.averageUnitArea)],
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 px-5 pt-5 pb-6">
        {figures.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-xs text-ink-muted">{label}</dt>
            <dd className="font-display text-2xl leading-tight font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <section aria-label="Types de logements" className="border-b border-line px-5 pb-5">
        <TypologyBar size="tall" counts={byTypology((t) => metrics.byTypology[t].count)} />
        <table className="mt-2.5 w-full text-sm tabular-nums">
          <thead className="text-xs text-ink-muted">
            <tr>
              <th scope="col" className="py-1.5 text-left font-medium">Type</th>
              <th scope="col" className="py-1.5 text-right font-medium">Nombre</th>
              <th scope="col" className="py-1.5 text-right font-medium">Part</th>
              <th scope="col" className="py-1.5 text-right font-medium">Moyenne</th>
              <th scope="col" className="py-1.5 text-right font-medium">Surface</th>
            </tr>
          </thead>
          <tbody>
            {TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0).map((t) => {
              const { count, averageArea, totalArea } = metrics.byTypology[t];
              return (
                <tr key={t}>
                  <th scope="row" className="py-1.5 text-left font-medium">
                    <span className="flex items-center gap-2">
                      <Swatch typology={t} />
                      {t}
                    </span>
                  </th>
                  <td className="text-right font-semibold">{count}</td>
                  <td className="text-right text-ink-soft">{formatPercent(count / metrics.totalUnits)}</td>
                  <td className="text-right text-ink-soft">{averageArea === null ? "–" : formatArea(averageArea)}</td>
                  <td className="text-right text-ink-soft">{formatRoundArea(totalArea)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <ChecksSummary {...checks} />

      <Disclosure title="Par niveau" value={metrics.floorCount > 1 ? `RDC à ${floorLabel(metrics.floorCount - 1)}` : "RDC"}>
        <FloorList metrics={metrics} activeFloor={activeFloor} hiddenFloors={hiddenFloors} onSelectFloor={onSelectFloor} onToggleFloor={onToggleFloor} />
      </Disclosure>
      <Disclosure title="Budget et parties communes" value={metrics.estimatedAmount === null ? "" : formatEuros(metrics.estimatedAmount)}>
        <Money metrics={metrics} lockedTotalUnits={lockedTotalUnits} />
      </Disclosure>
    </>
  );
}

function FloorList({ metrics, activeFloor, hiddenFloors, onSelectFloor, onToggleFloor }: Pick<DataPanelProps, "metrics" | "activeFloor" | "hiddenFloors" | "onSelectFloor" | "onToggleFloor">) {
  const busiestFloor = Math.max(...metrics.byFloor.map((f) => f.unitCount));
  return (
    <ul className="-mx-2 space-y-0.5">
      {[...metrics.byFloor].reverse().map((f) => {
        const label = floorLabel(f.floor);
        const isHidden = hiddenFloors.has(f.floor);
        return (
          <li key={f.floor} className="flex items-center">
            <button
              type="button"
              aria-pressed={activeFloor === f.floor}
              aria-label={`${label} : ${f.unitCount} logements, ${formatRoundArea(f.habitableArea)}`}
              onClick={() => onSelectFloor(activeFloor === f.floor ? null : f.floor)}
              className={clsx(
                "grid min-w-0 flex-1 grid-cols-[2.5rem_1fr_1.5rem_4.25rem] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors",
                activeFloor === f.floor ? "bg-tint" : "hover:bg-canvas",
                isHidden && "opacity-50",
              )}
            >
              <span className="font-medium">{label}</span>
              <span style={{ width: `${(f.unitCount / busiestFloor) * 100}%` }}>
                <TypologyBar counts={f.counts} />
              </span>
              <span className="text-right tabular-nums">{f.unitCount}</span>
              <span className="text-right text-ink-muted tabular-nums">{formatRoundArea(f.habitableArea)}</span>
            </button>
            <button
              type="button"
              aria-pressed={isHidden}
              aria-label={`Masquer le niveau ${label}`}
              title={isHidden ? "Afficher ce niveau dans la maquette" : "Masquer ce niveau dans la maquette"}
              onClick={() => onToggleFloor(f.floor)}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
            >
              {isHidden ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Money({ metrics, lockedTotalUnits }: Pick<DataPanelProps, "metrics" | "lockedTotalUnits">) {
  const rows = [
    ...(lockedTotalUnits === null ? [] : [["Total à conserver", plural(lockedTotalUnits, "logement")]]),
    ["Parties communes", metrics.commonArea === null ? null : formatRoundArea(metrics.commonArea)],
    ["Prix au m² habitable", metrics.pricePerSqm === null ? null : formatEuros(metrics.pricePerSqm)],
    ["Montant estimatif", metrics.estimatedAmount === null ? null : formatEuros(metrics.estimatedAmount)],
    ["Budget prévisionnel", metrics.budget === null ? null : formatEuros(metrics.budget)],
  ];
  return (
    <>
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-ink-soft">{label}</dt>
            <dd className={value ? "font-medium tabular-nums" : "text-ink-muted"}>{value ?? "Non renseigné"}</dd>
          </div>
        ))}
      </dl>
      {[metrics.commonArea, metrics.pricePerSqm, metrics.budget].includes(null) && (
        <p className="mt-3 text-xs text-ink-muted">Donnez vos valeurs à l&apos;assistant, par exemple « Le budget est de 8 millions d&apos;euros ».</p>
      )}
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
