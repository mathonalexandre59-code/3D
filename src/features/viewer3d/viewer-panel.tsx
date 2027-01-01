"use client";

import { clsx } from "clsx";
import { BoxSelect, Building2, ChevronDown, ChevronRight, DoorOpen, Maximize2, Minimize2, Minus, Palette, PanelTop, Plus, Rotate3d, Sofa, Sun, TriangleAlert, X } from "lucide-react";
import dynamic from "next/dynamic";
import { Component, useMemo, useState, type ReactNode, type RefObject } from "react";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { Swatch } from "@/components/charts/swatch";
import { TypologyCounts } from "@/components/charts/typology-counts";
import type { BuildingLayout, PlacedUnit } from "@/domain/building";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import { floating } from "@/components/ui/floating";
import { envelopeOf } from "@/domain/changes";
import { interiorOf } from "@/domain/interior";
import { floorLabel, formatArea, formatNumber, formatRoundArea, plural, type Program, type ProgramMetrics } from "@/domain/program";
import { measureProgram } from "@/domain/requirements";
import { sunlightOf } from "@/domain/site";
import { COMMON_COLOR } from "@/components/typology-colors";
import { NOON, SunControl, sunDirection, type SunMoment } from "./sun-control";
import { useWebgl } from "./use-webgl";
import type { CameraView } from "./scene";
import type { ViewerHandle } from "./viewer";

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

const VIEWS: { view: CameraView; label: string; icon: typeof Rotate3d }[] = [
  { view: "perspective", label: "Vue d'ensemble", icon: Rotate3d },
  { view: "facade", label: "Vue de face", icon: Building2 },
  { view: "top", label: "Vue de dessus", icon: PanelTop },
];

export interface ViewerPanelProps {
  /** Pour changer de point de vue depuis l'extérieur, par exemple à la demande de l'assistant. */
  viewer: RefObject<ViewerHandle | null>;
  program: Program;
  layout: BuildingLayout;
  metrics: ProgramMetrics;
  activeFloor: number | null;
  hiddenFloors: ReadonlySet<number>;
  /** Logements à mettre en évidence, ou `null` pour tous les montrer normalement. */
  highlightedUnitIds: ReadonlySet<string> | null;
  selectedUnitId: string | null;
  onSelectFloor: (floor: number | null) => void;
  onSelectUnit: (unitId: string | null) => void;
  /** Ouvre l'intérieur d'un logement. `null` quand un autre programme que l'actuel est affiché. */
  onEnterUnit: ((unitId: string) => void) | null;
  /** Le gabarit permis par les consignes, superposé à la maquette. */
  showsEnvelope: boolean;
  onShowEnvelope: (shows: boolean) => void;
  /** Chaque logement à la couleur de son type, plutôt que de vraies matières. */
  colored: boolean;
  onColor: (colored: boolean) => void;
  /** Ce qui mérite un regard : écarts, incohérences, plans à revoir. */
  points: number;
  /** Ouvre le détail, à droite. `null` quand il est déjà ouvert : il reprend les mêmes chiffres. */
  onShowDetails: (() => void) | null;
  /** Vrai quand les panneaux latéraux sont masqués. */
  expanded: boolean;
  onToggleExpanded: () => void;
}

export function ViewerPanel(props: ViewerPanelProps) {
  const { viewer, program, layout, activeFloor, hiddenFloors, selectedUnitId } = props;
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
  const envelope = useMemo(() => (props.showsEnvelope && program.site ? envelopeOf(program.site, program.requirements) : null), [props.showsEnvelope, program.site, program.requirements]);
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
            colored={props.colored}
            shownSite={shownSite}
            sun={sun}
            envelope={envelope}
            onSelectUnit={props.onSelectUnit}
            onClearSelection={() => props.onSelectUnit(null)}
          />
        </ViewerBoundary>
      ) : (
        fallback
      )}

      <Brief {...props} hasCommons={hasResidual && activeFloor !== null} />

      <FloorPicker
        floorCount={layout.floorCount}
        activeFloor={activeFloor}
        hiddenFloors={hiddenFloors}
        onSelectFloor={props.onSelectFloor}
      />

      {selected && <UnitCard unit={selected} sunHours={sunlight?.byUnit.get(selected.unitId) ?? null} onEnter={props.onEnterUnit} onClose={() => props.onSelectUnit(null)} />}

      {webgl && program.site && sunAt && <SunControl site={program.site} moment={sunAt} onChange={setSunAt} onClose={() => setSunAt(null)} className={clsx(floating, "absolute right-3 bottom-16 z-30")} />}

      {webgl && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-30 flex items-end justify-between gap-3">
          <p className="hidden max-w-xl rounded-md bg-surface/70 px-2 py-1 text-xs text-ink-soft sm:block">
            {props.onEnterUnit && !selected && !envelope && "Cliquez sur un logement pour y entrer. "}
            {envelope && `${envelope.hasHeight ? "En vert, le gabarit permis par vos règles" : "En vert, la zone constructible : aucune règle de hauteur n'est renseignée"}. Ce n'est pas un droit à construire. `}
            {shownSite ? "Maquette indicative : places, voies, arbres et voitures sont posés par l'application, façades données à titre d'illustration." : "Maquette indicative, façades données à titre d'illustration."}
            {closed > 0 && ` ${closed === 1 ? "Un logement redessiné reste fermé ici : ouvrez-le" : `${closed} logements redessinés restent fermés ici : ouvrez-les`} pour les vraies dimensions.`}
          </p>
          <div role="group" aria-label="Commandes de la maquette" className={clsx(floating, "pointer-events-auto ml-auto flex p-1")}>
            <Menu
              label="Affichage de la maquette"
              triggerClassName="flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-ink-soft transition-colors hover:bg-tint hover:text-navy aria-expanded:bg-tint aria-expanded:text-navy"
              className="bottom-full left-0 mb-2.5 w-64 max-sm:right-0 max-sm:left-auto lg:right-0 lg:left-auto"
              trigger={() => (
                <>
                  Affichage
                  <ChevronDown className="size-4 text-ink-muted" aria-hidden />
                </>
              )}
            >
              {(close) => (
                <>
                  {VIEWS.map(({ view, label, icon }) => (
                    <MenuItem
                      key={view}
                      icon={icon}
                      onClick={() => {
                        close();
                        viewer.current?.show(view);
                      }}
                    >
                      {label}
                    </MenuItem>
                  ))}
                  <MenuLine />
                  <MenuItem
                    icon={Sofa}
                    label="Intérieur des logements"
                    pressed={furnished}
                    hint={activeFloor === null ? "Visible en choisissant un niveau" : undefined}
                    onClick={() => setFurnished(!furnished)}
                  >
                    Intérieur des logements
                  </MenuItem>
                  {program.site && (
                    <MenuItem
                      icon={BoxSelect}
                      label="Gabarit permis"
                      pressed={props.showsEnvelope}
                      onClick={() => {
                        close();
                        props.onShowEnvelope(!props.showsEnvelope);
                      }}
                    >
                      Gabarit permis
                    </MenuItem>
                  )}
                  {program.site && (
                    <MenuItem
                      icon={Sun}
                      label="Course du soleil"
                      pressed={sunAt !== null}
                      onClick={() => {
                        close();
                        setSunAt(sunAt ? null : NOON);
                      }}
                    >
                      Course du soleil
                    </MenuItem>
                  )}
                </>
              )}
            </Menu>
            <span className="mx-1 my-1.5 w-px bg-line" />
            <button
              type="button"
              aria-pressed={props.colored}
              aria-label="Couleurs par type"
              title={props.colored ? "Revenir aux façades" : "Colorer chaque logement selon son type"}
              onClick={() => props.onColor(!props.colored)}
              className={clsx("flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors max-sm:px-2.5", props.colored ? "bg-tint text-navy" : "text-ink-soft hover:bg-tint hover:text-navy")}
            >
              <Palette className="size-[18px]" aria-hidden />
              <span className="max-sm:hidden">Par type</span>
            </button>
            <span className="mx-1 my-1.5 w-px bg-line" />
            <ToolButton label="Dézoomer" icon={Minus} onClick={() => viewer.current?.zoom("out")} />
            <ToolButton label="Zoomer" icon={Plus} onClick={() => viewer.current?.zoom("in")} />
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

function ToolButton({ label, icon: Icon, onClick }: { label: string; icon: typeof Plus; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid size-9 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-tint hover:text-navy"
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}

/** Un clic sur un niveau l'isole. On masque un niveau depuis les données, rubrique « Par niveau ». */
function FloorPicker({
  floorCount,
  activeFloor,
  hiddenFloors,
  onSelectFloor,
}: Pick<ViewerPanelProps, "activeFloor" | "hiddenFloors" | "onSelectFloor"> & { floorCount: number }) {
  const floors = Array.from({ length: floorCount }, (_, i) => floorCount - 1 - i);
  const showsAll = activeFloor === null && hiddenFloors.size === 0;
  const row = "h-8 rounded-lg px-3 text-center text-xs font-semibold transition-colors";
  return (
    <div role="group" aria-label="Niveaux" className={clsx(floating, "absolute top-3 right-3 z-30 flex max-h-[calc(100%-6rem)] flex-col overflow-y-auto p-1")}>
      <button type="button" aria-label="Tous les niveaux" title="Voir tout le bâtiment" aria-pressed={showsAll} onClick={() => onSelectFloor(null)} className={clsx(row, showsAll ? "bg-navy text-white" : "text-ink-soft hover:bg-canvas")}>
        Tous
      </button>
      {floors.map((floor) => {
        const label = floorLabel(floor);
        const hidden = hiddenFloors.has(floor);
        return (
          <button
            key={floor}
            type="button"
            aria-pressed={activeFloor === floor}
            aria-label={`Étudier le niveau ${label}`}
            title={hidden ? `${label}, masqué` : `Isoler le niveau ${label}`}
            onClick={() => onSelectFloor(activeFloor === floor ? null : floor)}
            className={clsx(row, activeFloor === floor ? "bg-navy text-white" : hidden ? "text-ink-muted line-through" : "text-ink-soft hover:bg-canvas")}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** L'essentiel du programme affiché, posé sur la maquette. Les couleurs y servent de légende. */
function Brief({ metrics, points, hasCommons, expanded, onShowDetails }: Pick<ViewerPanelProps, "metrics" | "points" | "expanded" | "onShowDetails"> & { hasCommons: boolean }) {
  return (
    <section
      aria-label="En bref"
      className={clsx(floating, "absolute top-3 left-3 z-30 max-w-52 px-3 py-2.5 sm:w-52 sm:px-4 sm:py-3.5", !onShowDetails && !expanded && "lg:hidden")}
    >
      <p className="leading-none">
        <span className="font-display text-2xl font-semibold tabular-nums sm:text-3xl">{formatNumber(metrics.totalUnits)}</span>{" "}
        <span className="text-sm font-medium">{metrics.totalUnits > 1 ? "logements" : "logement"}</span>
      </p>
      <p className="mt-1.5 text-sm text-ink-soft tabular-nums max-sm:hidden">
        {formatRoundArea(metrics.habitableArea)} habitables, {floorLabel(metrics.floorCount - 1)}
      </p>
      <TypologyCounts metrics={metrics} className="mt-2.5 sm:mt-3">
        {hasCommons && (
          <li className="flex items-center gap-1.5 text-ink-soft">
            <span className="size-2.5 rounded-[3px]" style={{ background: COMMON_COLOR }} aria-hidden />
            Communs
          </li>
        )}
      </TypologyCounts>
      {points > 0 && !expanded && (
        <p className="mt-3 flex items-center gap-1.5 text-sm font-medium max-lg:hidden">
          <TriangleAlert className="size-4 shrink-0 text-[#b7791f]" aria-hidden />
          {plural(points, "point")} à vérifier
        </p>
      )}
      {onShowDetails && !expanded && (
        <button
          type="button"
          onClick={onShowDetails}
          className="-mx-4 mt-3.5 -mb-3.5 flex w-[calc(100%+2rem)] items-center gap-2 rounded-b-xl border-t border-line px-4 py-2.5 text-left text-sm font-semibold text-navy transition-colors hover:bg-tint max-lg:hidden"
        >
          Voir le détail
          <ChevronRight className="ml-auto size-4 text-ink-muted" aria-hidden />
        </button>
      )}
    </section>
  );
}

function UnitCard({ unit, sunHours, onEnter, onClose }: { unit: PlacedUnit; sunHours: number | null; onEnter: ViewerPanelProps["onEnterUnit"]; onClose: () => void }) {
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
      <p className="mt-1 text-sm text-ink-soft tabular-nums">
        {formatArea(unit.area)}, {floorLabel(unit.floor)}, façade {unit.side === "front" ? "avant" : "arrière"}
      </p>
      {sunHours !== null && <p className="mt-0.5 text-sm text-ink-soft tabular-nums">{formatNumber(Math.round(sunHours * 10) / 10)} h de soleil le 21 décembre</p>}
      {onEnter && (
        <Button className="mt-3.5 w-full" onClick={() => onEnter(unit.unitId)}>
          <DoorOpen className="size-4" aria-hidden />
          Entrer dans le logement
        </Button>
      )}
    </section>
  );
}
