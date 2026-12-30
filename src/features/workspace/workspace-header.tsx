import { clsx } from "clsx";
import { ArrowLeft, ChartNoAxesCombined, ClipboardCheck, Columns3, LandPlot, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import type { Project, RevisionInfo, Scenario } from "@/domain/projects";
import { ScenarioMenu } from "./scenario-menu";

/** En-tête de l'écran de travail : le projet, le scénario affiché, annuler et rétablir. */
export function WorkspaceHeader({
  project,
  scenarios,
  active,
  busy,
  canCompare,
  comparing,
  showsMarket,
  showsSite,
  showsRequirements,
  gaps,
  undo,
  redo,
  onLeave,
  onOpenScenario,
  onDuplicate,
  onToggleComparison,
  onToggleMarket,
  onToggleSite,
  onToggleRequirements,
  onUndo,
  onRedo,
}: {
  project: Pick<Project, "name" | "city" | "isDemo">;
  scenarios: readonly Scenario[];
  active: Scenario;
  busy: boolean;
  canCompare: boolean;
  comparing: boolean;
  showsMarket: boolean;
  showsSite: boolean;
  showsRequirements: boolean;
  /** Le nombre de consignes que le programme affiché ne respecte pas. */
  gaps: number;
  /** Les versions où mènent « Annuler » et « Rétablir », s'il y en a. */
  undo: RevisionInfo | null;
  redo: RevisionInfo | null;
  /** Appelé avant de quitter le projet. `false` retient l'utilisateur. */
  onLeave: () => boolean;
  onOpenScenario: (id: string) => void;
  onDuplicate: () => void;
  onToggleComparison: (show: boolean) => void;
  onToggleMarket: (show: boolean) => void;
  onToggleSite: (show: boolean) => void;
  onToggleRequirements: (show: boolean) => void;
  onUndo: (target: RevisionInfo) => void;
  onRedo: (target: RevisionInfo) => void;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 sm:px-4">
      <Link
        href="/"
        aria-label="Retour aux projets"
        onNavigate={(event) => {
          if (!onLeave()) event.preventDefault();
        }}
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
        <ScenarioMenu
          scenarios={scenarios}
          active={active}
          busy={busy}
          onOpen={onOpenScenario}
          onCreate={onDuplicate}
          onCompare={() => onToggleComparison(true)}
        />
        <ViewButton label="Terrain" icon={LandPlot} pressed={showsSite} onToggle={onToggleSite} />
        <ViewButton label="Consignes" icon={ClipboardCheck} pressed={showsRequirements} count={gaps} onToggle={onToggleRequirements} />
        {canCompare && <ViewButton label="Comparer" icon={Columns3} pressed={comparing} onToggle={onToggleComparison} />}
        <ViewButton label="Marché" icon={ChartNoAxesCombined} pressed={showsMarket} onToggle={onToggleMarket} />
        <HistoryButton
          label="Annuler la dernière modification"
          hint={undo ? `Annuler : ${active.revision.summary}` : "Rien à annuler"}
          icon={Undo2}
          disabled={!undo || busy}
          onClick={() => undo && onUndo(undo)}
        />
        <HistoryButton
          label="Rétablir la modification annulée"
          hint={redo ? `Rétablir : ${redo.summary}` : "Rien à rétablir"}
          icon={Redo2}
          disabled={!redo || busy}
          onClick={() => redo && onRedo(redo)}
        />
      </div>
    </header>
  );
}

/** Affiche une autre vue à la place de la maquette, puis la retire. */
function ViewButton({
  label,
  icon: Icon,
  pressed,
  count = 0,
  onToggle,
}: {
  label: string;
  icon: typeof Undo2;
  pressed: boolean;
  /** Des points à regarder, signalés à côté du nom. */
  count?: number;
  onToggle: (show: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-description={count > 0 ? `${count} à regarder` : undefined}
      title={label}
      aria-pressed={pressed}
      onClick={() => onToggle(!pressed)}
      className={clsx(
        "hidden h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors md:flex",
        pressed ? "bg-navy text-white" : "text-navy hover:bg-tint",
      )}
    >
      <Icon className="size-4" aria-hidden />
      <span className="hidden xl:inline">{label}</span>
      {count > 0 && (
        <span className={clsx("grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] leading-none font-bold", pressed ? "bg-white text-navy" : "bg-[#b7791f] text-white")} aria-hidden>
          {count}
        </span>
      )}
    </button>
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
