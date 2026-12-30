"use client";

import { clsx } from "clsx";
import { Building2, DoorOpen, Eye, EyeOff, Maximize2, Minimize2, Minus, PanelTop, Plus, Rotate3d, Sofa, Sun, X } from "lucide-react";
import dynamic from "next/dynamic";
import { Component, useMemo, useRef, useState, type ReactNode } from "react";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { Swatch } from "@/components/charts/swatch";
import type { BuildingLayout, PlacedUnit } from "@/domain/building";
import { Button } from "@/components/ui/button";
import { interiorOf } from "@/domain/interior";
import { TYPOLOGIES, floorLabel, formatArea, formatNumber, type Program, type ProgramMetrics } from "@/domain/program";
import { measureProgram } from "@/domain/requirements";
import { sunlightOf } from "@/domain/site";
import { COMMON_COLOR } from "@/components/typology-colors";
import { NOON, SunControl, sunDirection, type SunMoment } from "./sun-control";
import { useWebgl } from "./use-webgl";
import type { CameraView, ViewerHandle } from "./viewer";

const Loading = () => (
  <p className="grid h-full place-items-center text-sm text-ink-muted">Construction de la maquette…</p>
);
// Three.js est lourd : il n'est téléchargé que sur l'écran qui l'utilise.
const Viewer = dynamic(() => import("./viewer"), { ssr: false, loading: Loading });

/** Si la 3D échoue, le reste de l'écran continue de fonctionner. */
class ViewerBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const floating = "rounded-xl border border-line bg-surface/95 shadow-float";

const VIEWS: { view: CameraView; label: string; icon: typeof Rotate3d }[] = [
  { view: "perspective", label: "Recentrer la maquette", icon: Rotate3d },
  { view: "facade", label: "Vue de face", icon: Building2 },
  { view: "top", label: "Vue de dessus", icon: PanelTop },
];

export interface ViewerPanelProps {
  program: Program;
  layout: BuildingLayout;
  metrics: ProgramMetrics;
  activeFloor: number | null;
  hiddenFloors: ReadonlySet<number>;
  /** Logements à mettre en évidence, ou `null` pour tous les montrer normalement. */
  highlightedUnitIds: ReadonlySet<string> | null;
  selectedUnitId: string | null;
  onSelectFloor: (floor: number | null) => void;
  onToggleFloor: (floor: number) => void;
  onSelectUnit: (unitId: string | null) => void;
  /** Ouvre l'intérieur d'un logement. `null` quand un autre programme que l'actuel est affiché. */
  onEnterUnit: ((unitId: string) => void) | null;
  /** Vrai quand les panneaux latéraux sont masqués. */
  expanded: boolean;
  onToggleExpanded: () => void;
}

export function ViewerPanel(props: ViewerPanelProps) {
  const { program, layout, metrics, activeFloor, hiddenFloors, selectedUnitId } = props;
  const viewer = useRef<ViewerHandle>(null);
  const webgl = useWebgl();
  const selected = layout.units.find((u) => u.unitId === selectedUnitId);
  /** À l'étage étudié, les logements sont ouverts et meublés, ou montrés comme des volumes pleins. */
  const [furnished, setFurnished] = useState(true);
  const interiors = useMemo(
    () =>
      furnished && activeFloor !== null
        ? layout.units
            .filter((u) => u.floor === activeFloor)
            .flatMap((u) => interiorOf(program, u.unitId, layout) ?? [])
            // Un logement redessiné a ses vraies dimensions : il n'entre pas dans un volume indicatif.
            .filter(({ shell }) => shell.survey === null)
        : null,
    [furnished, activeFloor, layout, program],
  );
  const redrawn = new Set(program.plans.filter((p) => p.plan.survey).flatMap((p) => p.unitIds));
  const closed = furnished ? layout.units.filter((u) => u.floor === activeFloor && redrawn.has(u.unitId)).length : 0;
  const shownSite = useMemo(() => (program.site ? { site: program.site, measure: measureProgram(program).site! } : null), [program]);
  const [sunAt, setSunAt] = useState<SunMoment | null>(null);
  const sun = useMemo(() => (program.site && sunAt ? sunDirection(program.site, sunAt) : null), [program.site, sunAt]);
  const sunlight = useMemo(() => program.site && sunlightOf(program.site, layout), [program.site, layout]);
  const hasResidual = layout.commons.some((c) => c.kind === "residual");

  const fallback = (
    <div className="grid h-full place-items-center p-8">
      <div className="w-full max-w-lg text-center">
        <ProgramElevation program={program} height={180} showLabels />
        <p className="mt-6 text-sm text-ink-soft">
          La 3D n&apos;est pas disponible dans ce navigateur. Voici le schéma des niveaux ; les données
          du projet restent accessibles.
        </p>
      </div>
    </div>
  );

  return (
    <div className="relative h-full overflow-hidden bg-linear-to-b from-[#dfe8f2] to-[#f6f8fb]">
      {webgl === null ? (
        <Loading />
      ) : webgl ? (
        <ViewerBoundary fallback={fallback}>
          <Viewer
            ref={viewer}
            layout={layout}
            activeFloor={activeFloor}
            hiddenFloors={hiddenFloors}
            highlightedUnitIds={props.highlightedUnitIds}
            selectedUnitId={selectedUnitId}
            interiors={interiors}
            shownSite={shownSite}
            sun={sun}
            onSelectUnit={props.onSelectUnit}
            onClearSelection={() => props.onSelectUnit(null)}
          />
        </ViewerBoundary>
      ) : (
        fallback
      )}

      <ul aria-label="Légende" className={clsx(floating, "absolute top-3 left-3 z-30 flex flex-col gap-1.5 px-3 py-2.5 text-xs")}>
        {TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0).map((t) => (
          <li key={t} className="flex items-center gap-2">
            <Swatch typology={t} />
            <span className="font-medium">{t}</span>
            <span className="ml-auto pl-3 text-ink-muted tabular-nums">{metrics.byTypology[t].count}</span>
          </li>
        ))}
        {hasResidual && (
          <li className="flex items-center gap-2 text-ink-soft">
            <span className="size-2.5 rounded-[3px]" style={{ background: COMMON_COLOR }} aria-hidden />
            Communs
          </li>
        )}
      </ul>

      <FloorPicker
        floorCount={layout.floorCount}
        activeFloor={activeFloor}
        hiddenFloors={hiddenFloors}
        onSelectFloor={props.onSelectFloor}
        onToggleFloor={props.onToggleFloor}
      />

      {selected && <UnitCard unit={selected} sunHours={sunlight?.byUnit.get(selected.unitId) ?? null} onEnter={props.onEnterUnit} onClose={() => props.onSelectUnit(null)} />}

      {webgl && program.site && sunAt && <SunControl site={program.site} moment={sunAt} onChange={setSunAt} className={clsx(floating, "absolute right-3 bottom-16 z-30")} />}

      {webgl && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-30 flex items-end justify-between gap-3">
          <p className="hidden max-w-md text-xs text-ink-muted sm:block">
            {shownSite ? "Implantation et volumétrie indicatives. Places et voies posées par l'application ; arbres et voitures décoratifs." : "Volumétrie indicative, générée à partir du programme."}
            {closed > 0 && ` ${closed === 1 ? "Un logement redessiné reste fermé ici : ouvrez-le" : `${closed} logements redessinés restent fermés ici : ouvrez-les`} pour les vraies dimensions.`}
          </p>
          <div role="group" aria-label="Commandes de la maquette" className={clsx(floating, "pointer-events-auto ml-auto flex p-1")}>
            {activeFloor !== null && (
              <>
                <ToolButton label="Intérieur des logements" icon={Sofa} pressed={furnished} onClick={() => setFurnished(!furnished)} />
                <span className="mx-1 my-1.5 w-px bg-line" />
              </>
            )}
            {program.site && (
              <>
                <ToolButton label="Course du soleil" icon={Sun} pressed={sunAt !== null} onClick={() => setSunAt(sunAt ? null : NOON)} />
                <span className="mx-1 my-1.5 w-px bg-line" />
              </>
            )}
            <ToolButton label="Zoomer" icon={Plus} onClick={() => viewer.current?.zoom("in")} />
            <ToolButton label="Dézoomer" icon={Minus} onClick={() => viewer.current?.zoom("out")} />
            <span className="mx-1 my-1.5 w-px bg-line" />
            {VIEWS.map(({ view, label, icon }) => (
              <ToolButton key={view} label={label} icon={icon} onClick={() => viewer.current?.show(view)} />
            ))}
            {/* Sur petit écran, la maquette occupe déjà toute la largeur. */}
            <span className="hidden lg:flex">
              <span className="mx-1 my-1.5 w-px bg-line" />
              <ToolButton
                label={props.expanded ? "Réduire la maquette (Échap)" : "Agrandir la maquette"}
                icon={props.expanded ? Minimize2 : Maximize2}
                onClick={props.onToggleExpanded}
              />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function ToolButton({ label, icon: Icon, pressed, onClick }: { label: string; icon: typeof Plus; pressed?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className="grid size-9 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-tint hover:text-navy aria-pressed:bg-navy aria-pressed:text-white"
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}

function FloorPicker({
  floorCount,
  activeFloor,
  hiddenFloors,
  onSelectFloor,
  onToggleFloor,
}: Pick<ViewerPanelProps, "activeFloor" | "hiddenFloors" | "onSelectFloor" | "onToggleFloor"> & { floorCount: number }) {
  const floors = Array.from({ length: floorCount }, (_, i) => floorCount - 1 - i);
  const row = "h-8 rounded-lg text-left text-xs font-medium transition-colors";
  return (
    <div role="group" aria-label="Niveaux" className={clsx(floating, "absolute top-3 right-3 z-30 max-h-[calc(100%-6rem)] overflow-y-auto p-1")}>
      <button
        type="button"
        aria-pressed={activeFloor === null}
        onClick={() => onSelectFloor(null)}
        className={clsx(row, "w-full px-2.5", activeFloor === null ? "bg-tint text-navy" : "text-ink-soft hover:bg-canvas")}
      >
        Bâtiment
      </button>
      {floors.map((floor) => {
        const label = floorLabel(floor);
        const hidden = hiddenFloors.has(floor);
        return (
          <div key={floor} className="flex items-center gap-0.5">
            <button
              type="button"
              aria-pressed={activeFloor === floor}
              aria-label={`Étudier le niveau ${label}`}
              onClick={() => onSelectFloor(activeFloor === floor ? null : floor)}
              className={clsx(
                row,
                "min-w-14 flex-1 px-2.5",
                activeFloor === floor ? "bg-navy text-white" : hidden ? "text-ink-muted line-through" : "hover:bg-canvas",
              )}
            >
              {label}
            </button>
            <button
              type="button"
              aria-pressed={hidden}
              aria-label={`Masquer le niveau ${label}`}
              title={hidden ? "Afficher ce niveau" : "Masquer ce niveau"}
              onClick={() => onToggleFloor(floor)}
              className="grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
            >
              {hidden ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function UnitCard({ unit, sunHours, onEnter, onClose }: { unit: PlacedUnit; sunHours: number | null; onEnter: ViewerPanelProps["onEnterUnit"]; onClose: () => void }) {
  const rows = [
    ["Surface habitable", formatArea(unit.area)],
    ["Niveau", floorLabel(unit.floor)],
    ["Cage", unit.cage],
    ["Façade", unit.side === "front" ? "Avant" : "Arrière"],
    ...(sunHours === null ? [] : [["Soleil le 21 décembre", `${formatNumber(Math.round(sunHours * 10) / 10)} h`]]),
  ];
  return (
    <section
      aria-label={`Logement ${unit.label}`}
      className={clsx(floating, "absolute bottom-16 left-3 z-30 w-60 p-4 sm:bottom-10")}
    >
      <div className="flex items-center gap-2">
        <Swatch typology={unit.typology} />
        <h2 className="font-display font-semibold">
          {unit.typology} <span className="font-medium text-ink-muted">{unit.label}</span>
        </h2>
        <button type="button" onClick={onClose} aria-label="Fermer la fiche" className="-mr-1.5 ml-auto rounded-md p-1.5 text-ink-muted hover:bg-canvas">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <dl className="mt-3 space-y-1.5 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {onEnter && (
        <Button className="mt-4 w-full" onClick={() => onEnter(unit.unitId)}>
          <DoorOpen className="size-4" aria-hidden />
          Entrer dans le logement
        </Button>
      )}
    </section>
  );
}
