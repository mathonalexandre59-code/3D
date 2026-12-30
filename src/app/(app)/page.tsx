import { Plus } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { formatArea, formatNumber, formatRoundArea, roundTo2, sumAreas } from "@/domain/program";
import { ProjectTable } from "@/features/dashboard/project-table";
import { RecentProjects } from "@/features/dashboard/recent-projects";
import { requireSession } from "@/server/auth/session";
import { projectRepository } from "@/server/projects";

export default async function DashboardPage() {
  const { mode } = await requireSession();
  const projects = await (await projectRepository()).list();
  const units = projects.flatMap((p) => p.mainScenario.revision.program.units);
  const area = sumAreas(units.map((u) => u.area));

  const statistics = [
    { label: projects.length > 1 ? "Projets" : "Projet", value: formatNumber(projects.length) },
    { label: "Logements", value: formatNumber(units.length) },
    { label: "Surface habitable", value: formatRoundArea(area) },
    { label: "Surface moyenne", value: units.length ? formatArea(roundTo2(area / units.length)) : "–" },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold sm:text-3xl">Projets</h1>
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
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-soft">
            Créez un projet à partir de quelques informations : nombre de niveaux, typologies et
            surfaces. La maquette est générée aussitôt.
          </p>
        </div>
      ) : (
        <>
          <dl className="mt-6 grid grid-cols-2 rounded-xl border border-line bg-surface sm:grid-cols-4 sm:divide-x sm:divide-line">
            {statistics.map(({ label, value }) => (
              <div key={label} className="flex flex-col-reverse px-5 py-4">
                <dt className="text-sm text-ink-muted">{label}</dt>
                <dd className="font-display text-2xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <RecentProjects projects={projects} />
          <ProjectTable projects={projects} canDelete={mode !== "demo"} />
        </>
      )}
    </>
  );
}
