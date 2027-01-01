import { ArrowLeft, FileDown, Redo2, Undo2 } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import type { Project, Scenario } from "@/domain/projects";
import { ScenarioMenu } from "./scenario-menu";
import { WorkspaceNav } from "./workspace-nav";

/** En-tête de l'écran de travail : le projet et son scénario, les écrans, puis annuler et rétablir. */
export function WorkspaceHeader({
  project,
  scenarios,
  active,
  busy,
  nav,
  undo,
  redo,
  team,
  onExport,
  onLeave,
  onOpenScenario,
  onDuplicate,
  onCompare,
}: {
  project: Pick<Project, "name" | "city" | "isDemo">;
  scenarios: readonly Scenario[];
  active: Scenario;
  busy: boolean;
  nav: ComponentProps<typeof WorkspaceNav>;
  /**
   * « Annuler » et « Rétablir », toujours au même endroit : la dernière version du programme ou,
   * dans un logement, le dernier geste. Sans `onClick`, il n'y a rien à faire.
   */
  undo: HistoryAction;
  redo: HistoryAction;
  /** Qui d'autre est là. `null` : le projet ne peut pas être partagé. */
  team: ReactNode;
  /** Prépare le document à remettre à un client. */
  onExport: () => void;
  /** Appelé avant de quitter le projet. `false` retient l'utilisateur. */
  onLeave: () => boolean;
  onOpenScenario: (id: string) => void;
  onDuplicate: () => void;
  onCompare: () => void;
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-center border-b border-line bg-surface lg:h-14 lg:flex-nowrap">
      <div className="flex h-14 min-w-0 flex-1 items-center gap-1 pl-1 sm:gap-2 sm:pl-3">
        <Link
          href="/projets"
          aria-label="Retour aux projets"
          title="Retour aux projets"
          onNavigate={(event) => {
            if (!onLeave()) event.preventDefault();
          }}
          className="grid h-9 w-8 shrink-0 place-items-center rounded-lg text-ink-soft transition-colors hover:bg-canvas sm:w-9"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </Link>
        <div className="mr-1 min-w-0">
          <h1 className="font-display truncate text-[15px] leading-tight font-bold" title={project.name}>{project.name}</h1>
          <p className="truncate text-xs text-ink-muted">
            {project.city}
            {project.isDemo && " · Projet fictif"}
          </p>
        </div>
        <ScenarioMenu scenarios={scenarios} active={active} busy={busy} onOpen={onOpenScenario} onCreate={onDuplicate} onCompare={onCompare} />
      </div>
      <WorkspaceNav {...nav} />
      <div className="flex shrink-0 items-center justify-end gap-0.5 pr-2 sm:pr-3 lg:pl-4 xl:flex-1">
        {team}
        <HistoryButton {...undo}>
          <Undo2 className="size-[18px]" aria-hidden />
        </HistoryButton>
        <HistoryButton {...redo}>
          <Redo2 className="size-[18px]" aria-hidden />
        </HistoryButton>
        <button
          type="button"
          onClick={onExport}
          aria-label="Exporter"
          title="Exporter le plan en PDF, pour un client"
          className="ml-1 flex h-9 items-center gap-2 rounded-lg border border-line-strong px-2.5 text-sm font-semibold text-navy transition-colors hover:bg-tint xl:px-3"
        >
          <FileDown className="size-[18px]" aria-hidden />
          <span className="max-xl:hidden">Exporter</span>
        </button>
      </div>
    </header>
  );
}

interface HistoryAction {
  label: string;
  hint: string;
  onClick?: () => void;
}

function HistoryButton({ label, hint, onClick, children }: HistoryAction & { children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint}
      disabled={!onClick}
      onClick={onClick}
      className="grid h-9 w-8 place-items-center rounded-lg text-navy transition-colors not-disabled:hover:bg-tint disabled:text-line-strong sm:w-9"
    >
      {children}
    </button>
  );
}
