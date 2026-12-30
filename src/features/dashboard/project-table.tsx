import Link from "next/link";
import { TypologyBar } from "@/components/charts/typology-bar";
import { Swatch } from "@/components/charts/swatch";
import { formatDateTime } from "@/components/format-date";
import { LinkPending } from "@/components/ui/link-pending";
import { TYPOLOGIES, byTypology, computeMetrics, formatRoundArea } from "@/domain/program";
import type { Project } from "@/domain/projects";
import { DeleteProjectButton } from "./delete-project-button";

export function ProjectTable({ projects, canDelete }: { projects: Project[]; canDelete: boolean }) {
  return (
    <section aria-labelledby="all-title" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="all-title" className="font-display text-lg font-semibold">
          Tous les projets
        </h2>
        <ul className="flex gap-3 text-xs text-ink-soft" aria-label="Légende des typologies">
          {TYPOLOGIES.map((t) => (
            <li key={t} className="flex items-center gap-1.5">
              <Swatch typology={t} />
              {t}
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-4 rounded-xl border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs text-ink-muted">
            <tr>
              <th scope="col" className="px-5 py-3 font-medium">Projet</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-medium sm:table-cell">Logements</th>
              <th scope="col" className="hidden px-3 py-3 text-right font-medium lg:table-cell">Surface habitable</th>
              <th scope="col" className="hidden w-44 px-5 py-3 font-medium md:table-cell">Typologies</th>
              <th scope="col" className="hidden px-3 py-3 font-medium sm:table-cell">Modifié</th>
              <th scope="col" className="w-14 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {projects.map((project) => {
              const metrics = computeMetrics(project.mainScenario.revision.program);
              return (
                <tr key={project.id} className="relative transition-colors hover:bg-canvas">
                  <td className="max-w-0 px-5 py-3.5 sm:w-2/5">
                    {/* Le lien s'étend à toute la ligne. */}
                    <Link href={`/projets/${project.id}`} className="block truncate font-semibold after:absolute after:inset-0">
                      {project.name}
                      <LinkPending />
                    </Link>
                    <span className="block truncate text-ink-muted">
                      {project.city}
                      {project.isDemo && " · Projet fictif"}
                      {project.scenarioCount > 1 && ` · ${project.scenarioCount} scénarios`}
                      <span className="sm:hidden"> · {metrics.totalUnits} logements</span>
                    </span>
                  </td>
                  <td className="hidden px-3 text-right tabular-nums sm:table-cell">{metrics.totalUnits}</td>
                  <td className="hidden px-3 text-right tabular-nums lg:table-cell">{formatRoundArea(metrics.habitableArea)}</td>
                  <td className="hidden px-5 md:table-cell">
                    <TypologyBar counts={byTypology((t) => metrics.byTypology[t].count)} />
                  </td>
                  <td className="hidden px-3 whitespace-nowrap text-ink-soft sm:table-cell">{formatDateTime(project.updatedAt)}</td>
                  <td className="relative pr-3 text-right">
                    {canDelete && <DeleteProjectButton id={project.id} name={project.name} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
