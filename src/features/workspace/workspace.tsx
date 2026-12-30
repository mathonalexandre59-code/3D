"use client";

import { clsx } from "clsx";
import { ArrowLeft, Box, ChartColumn, MessageSquare } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { layoutBuilding } from "@/domain/building";
import { checkProgram, computeMetrics } from "@/domain/program";
import type { ProgramRevision, Project } from "@/domain/projects";
import { AssistantPanel } from "../assistant/assistant-panel";
import { ViewerPanel } from "../viewer3d/viewer-panel";
import { DataPanel } from "./data-panel";

const TABS = [
  { id: "assistant", label: "Assistant", icon: MessageSquare },
  { id: "model", label: "Maquette", icon: Box },
  { id: "data", label: "Données", icon: ChartColumn },
] as const;
type Tab = (typeof TABS)[number]["id"];

/**
 * Écran principal : conversation, maquette et données.
 *
 * Le programme enregistré est l'unique source : les chiffres (`computeMetrics`)
 * et les volumes 3D (`layoutBuilding`) en sont recalculés. Remplacer le
 * programme suffit donc à mettre à jour tout l'écran.
 */
export function Workspace({
  project,
  aiEnabled,
  canSave,
}: {
  project: Project;
  aiEnabled: boolean;
  /** Faux en mode démonstration : les modifications restent à l'écran. */
  canSave: boolean;
}) {
  const [revision, setRevision] = useState(project.mainScenario.revision);
  const { program } = revision;
  const metrics = useMemo(() => computeMetrics(program), [program]);
  const warnings = useMemo(() => checkProgram(metrics), [metrics]);
  const layout = useMemo(() => layoutBuilding(program), [program]);

  const [tab, setTab] = useState<Tab>("model");
  const [activeFloor, setActiveFloor] = useState<number | null>(null);
  const [hiddenFloors, setHiddenFloors] = useState<ReadonlySet<number>>(new Set());
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);

  /** Nouvelle version du programme : les chiffres et la maquette en découlent aussitôt. */
  const showRevision = useCallback((next: ProgramRevision) => {
    const exists = (floor: number) => floor < next.program.floorCount;
    setRevision(next);
    setActiveFloor((floor) => (floor !== null && exists(floor) ? floor : null));
    setHiddenFloors((hidden) => new Set([...hidden].filter(exists)));
    setSelectedUnitId(null);
  }, []);

  const reveal = useCallback(
    (floor: number) =>
      setHiddenFloors((hidden) => new Set([...hidden].filter((f) => f !== floor))),
    [],
  );
  const selectFloor = useCallback(
    (floor: number | null) => {
      setActiveFloor(floor);
      if (floor === null) return;
      reveal(floor);
      // Un logement sélectionné ailleurs ne serait plus visible.
      setSelectedUnitId((id) => (layout.units.find((u) => u.unitId === id)?.floor === floor ? id : null));
    },
    [layout, reveal],
  );
  const toggleFloor = useCallback((floor: number) => {
    setActiveFloor(null);
    setSelectedUnitId(null);
    setHiddenFloors((hidden) => {
      const next = new Set(hidden);
      if (!next.delete(floor)) next.add(floor);
      return next;
    });
  }, []);
  /** Depuis le tableau des logements : montre l'étage concerné dans la maquette. */
  const locateUnit = useCallback(
    (unitId: string) => {
      const unit = layout.units.find((u) => u.unitId === unitId);
      if (!unit) return;
      selectFloor(unit.floor);
      setSelectedUnitId(unitId);
      setTab("model");
    },
    [layout, selectFloor],
  );

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 sm:px-4">
        <Link
          href="/"
          aria-label="Retour aux projets"
          className="grid size-9 shrink-0 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-canvas"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <div className="min-w-0">
          <h1 className="font-display truncate text-[15px] leading-tight font-bold">{project.name}</h1>
          <p className="truncate text-xs text-ink-muted">
            {project.city}
            {project.isDemo && " · Projet fictif"}
          </p>
        </div>
        <p className="ml-auto hidden text-right text-xs text-ink-muted sm:block">
          <span className="font-medium text-ink">{project.mainScenario.name}</span>
          <br />
          Version {revision.number}
        </p>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[20.5rem_1fr_21.5rem]">
        <aside aria-label="Assistant" className={clsx("min-h-0 border-line bg-surface lg:block lg:border-r", tab !== "assistant" && "hidden")}>
          <AssistantPanel
            project={project}
            revision={revision}
            aiEnabled={aiEnabled}
            canSave={canSave}
            onRevision={showRevision}
          />
        </aside>
        <main className={clsx("min-h-0 min-w-0 lg:block", tab !== "model" && "hidden")}>
          <ViewerPanel
            program={program}
            layout={layout}
            metrics={metrics}
            activeFloor={activeFloor}
            hiddenFloors={hiddenFloors}
            selectedUnitId={selectedUnitId}
            onSelectFloor={selectFloor}
            onToggleFloor={toggleFloor}
            onSelectUnit={setSelectedUnitId}
          />
        </main>
        <aside aria-label="Données du projet" className={clsx("min-h-0 border-line bg-surface lg:block lg:border-l", tab !== "data" && "hidden")}>
          <DataPanel
            layout={layout}
            metrics={metrics}
            lockedTotalUnits={program.lockedTotalUnits}
            warnings={warnings}
            activeFloor={activeFloor}
            selectedUnitId={selectedUnitId}
            onSelectFloor={selectFloor}
            onLocateUnit={locateUnit}
          />
        </aside>
      </div>

      <nav aria-label="Panneaux" className="grid shrink-0 grid-cols-3 border-t border-line bg-surface lg:hidden">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={clsx("flex flex-col items-center gap-1 py-2.5 text-xs font-medium", tab === id ? "text-navy" : "text-ink-muted")}
          >
            <Icon className="size-5" aria-hidden />
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
