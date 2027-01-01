import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { plural } from "@/domain/program";
import { ProjectGrid } from "@/features/dashboard/project-grid";
import { requireSession } from "@/server/auth/session";
import { projectRepository } from "@/server/projects";
import { teamStore } from "@/server/team";

export default async function DashboardPage() {
  const { mode } = await requireSession();
  const [projects, shared] = await Promise.all([
    projectRepository().then((repository) => repository.list()),
    // Sans cette information, la liste reste juste : elle dit seulement moins de choses.
    teamStore()
      .then((store) => store?.shared() ?? [])
      .catch((e) => (console.error("[équipe] projets partagés illisibles :", e), [])),
  ]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Projets</h1>
          {/* Un seul projet : sa carte le dit déjà. */}
          {projects.length > 1 && (
            <p className="mt-1 text-sm text-ink-muted">
              {plural(projects.length, "projet")}, {plural(projects.reduce((sum, p) => sum + p.mainScenario.revision.program.units.length, 0), "logement")} à l&apos;étude
            </p>
          )}
        </div>
        {mode !== "demo" && (
          <ButtonLink href="/projets/nouveau">
            <Plus className="size-4" aria-hidden />
            Nouveau projet
          </ButtonLink>
        )}
      </div>

      {projects.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-line-strong bg-surface px-6 py-14 text-center">
          <h2 className="font-display text-lg font-semibold">Aucun projet pour le moment</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">Un nom, une ville et quelques logements suffisent : la maquette est générée aussitôt.</p>
        </div>
      ) : (
        <ProjectGrid projects={projects} shared={shared} canManage={mode !== "demo"} />
      )}
    </>
  );
}
