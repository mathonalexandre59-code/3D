import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { formatArea, formatRoundArea, plural, roundTo2, sumAreas } from "@/domain/program";
import { ProjectGrid } from "@/features/dashboard/project-grid";
import { requireSession } from "@/server/auth/session";
import { projectRepository } from "@/server/projects";

export default async function DashboardPage() {
  const { mode } = await requireSession();
  const projects = await (await projectRepository()).list();
  const units = projects.flatMap((p) => p.mainScenario.revision.program.units);
  const area = sumAreas(units.map((u) => u.area));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">Projets</h1>
          {projects.length > 0 && (
            <p className="mt-1.5 text-sm text-ink-soft tabular-nums">
              {plural(projects.length, "projet")}, {plural(units.length, "logement")}, {formatRoundArea(area)} habitables
              {units.length > 0 && <span className="hidden sm:inline">, {formatArea(roundTo2(area / units.length))} en moyenne</span>}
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
        <ProjectGrid projects={projects} canDelete={mode !== "demo"} />
      )}
    </>
  );
}
