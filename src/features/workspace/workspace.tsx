"use client";

import { clsx } from "clsx";
import { ArrowLeft, Box, ChartColumn, MessageSquare, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Entry, ProposalEntry } from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { applyChange, describeUnitChanges, unitChanges } from "@/domain/changes";
import { checkProgram, computeMetrics, type Program } from "@/domain/program";
import {
  actionTo,
  activeRevisionIds,
  redoTarget,
  undoTarget,
  type LoadRevision,
  type ProgramRevision,
  type Project,
  type RevisionInfo,
} from "@/domain/projects";
import { AssistantPanel } from "../assistant/assistant-panel";
import { useConversation } from "../assistant/use-conversation";
import { ViewerPanel } from "../viewer3d/viewer-panel";
import { DataPanel } from "./data-panel";
import { ProposalBar, VersionBar } from "./preview-bar";
import { useProgramHistory } from "./use-program-history";

const TABS = [
  { id: "assistant", label: "Assistant", icon: MessageSquare },
  { id: "model", label: "Maquette", icon: Box },
  { id: "data", label: "Données", icon: ChartColumn },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Ce que l'utilisateur a choisi de regarder. */
type View = { type: "current" } | { type: "proposal" } | { type: "version"; revision: ProgramRevision };

/** Le programme tel qu'il serait si la proposition en attente était acceptée. */
function useProposedProgram(entry: ProposalEntry | null, current: Program, load: LoadRevision): Program | null {
  const action = entry?.proposal.action;
  const computed = useMemo(() => {
    if (action?.type !== "change") return null;
    const result = applyChange(current, action.request);
    return result.ok ? result.program : null;
  }, [action, current]);

  const [target, setTarget] = useState<ProgramRevision | null>(null);
  const targetId = action && action.type !== "change" ? action.revisionId : null;
  useEffect(() => {
    if (targetId) void load(targetId).then(setTarget, () => setTarget(null));
  }, [targetId, load]);
  return computed ?? (targetId !== null && target?.id === targetId ? target.program : null);
}

/**
 * Écran principal : conversation, maquette et données.
 *
 * Un seul programme est affiché à la fois : l'actuel, la proposition en attente ou une
 * ancienne version. Les chiffres (`computeMetrics`) et les volumes 3D (`layoutBuilding`)
 * en sont recalculés : les panneaux ne peuvent donc pas se contredire.
 */
export function Workspace({
  project,
  history: initialHistory,
  conversation: initialEntries,
  aiEnabled,
  canSave,
}: {
  project: Project;
  history: RevisionInfo[];
  conversation: Entry[];
  aiEnabled: boolean;
  /** Faux en mode démonstration : les modifications restent à l'écran. */
  canSave: boolean;
}) {
  const versions = useProgramHistory(project, initialHistory, canSave);
  const { revision, history, load, commit } = versions;
  const [view, setView] = useState<View>({ type: "current" });
  const conversation = useConversation({
    projectId: project.id,
    initialEntries,
    program: versions,
    aiEnabled,
    canSave,
    onProposal: () => setView({ type: "proposal" }),
  });
  const { pending, busy } = conversation;

  // Le programme affiché, et ce qui le distingue du programme actuel.
  const proposed = useProposedProgram(pending, revision.program, load);
  const viewed = view.type === "version" && view.revision.id !== revision.id ? view.revision : null;
  const other = viewed?.program ?? proposed;
  const showsOther = viewed !== null || (view.type === "proposal" && proposed !== null);
  const program = showsOther && other ? other : revision.program;
  const changes = useMemo(() => other && unitChanges(revision.program, other), [revision.program, other]);
  const highlightedUnitIds = useMemo(() => {
    if (!changes) return null;
    const ids = [...changes.changed, ...changes.moved, ...(showsOther ? changes.added : changes.removed)];
    return ids.length > 0 ? new Set(ids) : null;
  }, [changes, showsOther]);

  const metrics = useMemo(() => computeMetrics(program), [program]);
  const warnings = useMemo(() => checkProgram(metrics), [metrics]);
  const layout = useMemo(() => layoutBuilding(program), [program]);
  const activeIds = useMemo(() => activeRevisionIds(history, revision), [history, revision]);

  const [tab, setTab] = useState<Tab>("model");
  const [chosenFloor, setChosenFloor] = useState<number | null>(null);
  // L'étage étudié peut ne pas exister dans tous les programmes que l'on compare.
  const activeFloor = chosenFloor !== null && chosenFloor < program.floorCount ? chosenFloor : null;
  const [hiddenFloors, setHiddenFloors] = useState<ReadonlySet<number>>(new Set());
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);

  const selectFloor = useCallback(
    (floor: number | null) => {
      setChosenFloor(floor);
      if (floor === null) return;
      setHiddenFloors((hidden) => new Set([...hidden].filter((f) => f !== floor)));
      // Un logement sélectionné ailleurs ne serait plus visible.
      setSelectedUnitId((id) => (layout.units.find((u) => u.unitId === id)?.floor === floor ? id : null));
    },
    [layout],
  );
  const toggleFloor = useCallback((floor: number) => {
    setChosenFloor(null);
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

  /** Annuler, rétablir ou revenir à une version, par un bouton : le clic vaut validation. */
  const goTo = async (target: RevisionInfo, message: string) => {
    const result = await commit(actionTo(target, revision), null);
    setView({ type: "current" });
    if (result.status === "saved") conversation.note(message);
    else if (result.status === "conflict") conversation.reportConflict(result.revision, []);
    else conversation.note(result.message);
  };
  const viewVersion = async (id: string) => {
    if (id === revision.id) return setView({ type: "current" });
    const loaded = await load(id).catch(() => null);
    if (!loaded) return conversation.note("Cette version n'a pas pu être chargée. Réessayez dans un instant.");
    setView({ type: "version", revision: loaded });
    setTab("model");
  };

  const undo = undoTarget(history, revision);
  const redo = redoTarget(history, revision);
  const changeText = changes && describeUnitChanges(changes);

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
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <p className="mr-2 text-right text-xs text-ink-muted">
            <span className="hidden font-medium text-ink sm:inline">{project.mainScenario.name}</span>
            <br className="hidden sm:inline" />
            Version {revision.number}
          </p>
          <HistoryButton
            label="Annuler la dernière modification"
            hint={undo ? `Annuler : ${revision.summary}` : "Rien à annuler"}
            icon={Undo2}
            disabled={!undo || busy}
            onClick={() =>
              undo &&
              goTo(undo, `Modification annulée : « ${revision.summary} ». Le programme est revenu à la version ${undo.number}.`)
            }
          />
          <HistoryButton
            label="Rétablir la modification annulée"
            hint={redo ? `Rétablir : ${redo.summary}` : "Rien à rétablir"}
            icon={Redo2}
            disabled={!redo || busy}
            onClick={() => redo && goTo(redo, `Modification rétablie : « ${redo.summary} » (version ${redo.number}).`)}
          />
        </div>
      </header>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[20.5rem_1fr_21.5rem]">
        <aside aria-label="Assistant" className={clsx("min-h-0 border-line bg-surface lg:block lg:border-r", tab !== "assistant" && "hidden")}>
          <AssistantPanel
            brief={project.brief}
            conversation={conversation}
            activeRevisionIds={activeIds}
            canSave={canSave}
            onShowModel={() => {
              setView({ type: "proposal" });
              setTab("model");
            }}
          />
        </aside>
        <main className={clsx("min-h-0 min-w-0 flex-col lg:flex", tab === "model" ? "flex" : "hidden")}>
          {viewed ? (
            <VersionBar
              number={viewed.number}
              changes={changeText}
              busy={busy}
              onRestore={() =>
                void goTo(viewed, `Le programme est revenu au contenu de la version ${viewed.number}. Rien n'est effacé de l'historique.`)
              }
              onClose={() => setView({ type: "current" })}
            />
          ) : (
            pending && (
              <ProposalBar
                showing={showsOther ? "proposal" : "current"}
                ready={proposed !== null}
                changes={changeText}
                onShow={(type) => setView({ type })}
              />
            )
          )}
          <div className="min-h-0 flex-1">
            <ViewerPanel
              program={program}
              layout={layout}
              metrics={metrics}
              activeFloor={activeFloor}
              hiddenFloors={hiddenFloors}
              highlightedUnitIds={highlightedUnitIds}
              selectedUnitId={selectedUnitId}
              onSelectFloor={selectFloor}
              onToggleFloor={toggleFloor}
              onSelectUnit={setSelectedUnitId}
            />
          </div>
        </main>
        <aside aria-label="Données du projet" className={clsx("min-h-0 border-line bg-surface lg:block lg:border-l", tab !== "data" && "hidden")}>
          <DataPanel
            layout={layout}
            metrics={metrics}
            lockedTotalUnits={program.lockedTotalUnits}
            warnings={warnings}
            previewNotice={
              viewed
                ? `Chiffres de la version ${viewed.number}. La version actuelle est la ${revision.number}.`
                : showsOther
                  ? "Chiffres de la proposition. Rien n'est encore enregistré."
                  : null
            }
            history={{
              history,
              currentId: revision.id,
              viewedId: viewed?.id ?? null,
              activeIds,
              onView: (id) => void viewVersion(id),
            }}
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

function HistoryButton({
  label,
  hint,
  icon: Icon,
  disabled,
  onClick,
}: {
  label: string;
  hint: string;
  icon: typeof Undo2;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint}
      disabled={disabled}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-navy transition-colors not-disabled:hover:bg-tint disabled:text-line-strong"
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}
