import Link from "next/link";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { formatDate } from "@/components/format-date";
import { LinkPending } from "@/components/ui/link-pending";
import { plural } from "@/domain/program";
import type { Project } from "@/domain/projects";
import { DeleteProjectButton } from "./delete-project-button";

const openedAt = (project: Project) => Date.parse(project.lastOpenedAt ?? project.updatedAt);

/** Tous les projets, en une seule liste : le dernier ouvert vient en premier. */
export function ProjectGrid({ projects, canDelete }: { projects: Project[]; canDelete: boolean }) {
  return (
    <ul aria-label="Projets, du dernier ouvert au plus ancien" className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {projects
        .toSorted((a, b) => openedAt(b) - openedAt(a))
        .map((project) => {
          const { program } = project.mainScenario.revision;
          return (
            <li key={project.id} className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-surface transition-shadow hover:shadow-float">
              <div className="bg-linear-to-b from-[#eaf0f7] to-[#f7f9fb] px-6 pt-5">
                <ProgramElevation program={program} />
              </div>
              <div className="flex flex-1 items-end gap-2 py-4 pr-3 pl-5">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold group-hover:text-navy">
                    {/* Le lien s'étend à toute la carte. */}
                    <Link href={`/projets/${project.id}`} className="after:absolute after:inset-0">
                      {project.name}
                      <LinkPending />
                    </Link>
                  </h2>
                  <p className="mt-0.5 truncate text-sm text-ink-soft">
                    {project.city}, {plural(program.units.length, "logement")}
                  </p>
                  <p className="mt-1.5 truncate text-xs text-ink-muted">
                    Modifié le {formatDate(project.updatedAt)}
                    {project.scenarioCount > 1 && ` · ${project.scenarioCount} scénarios`}
                    {project.isDemo && " · Projet fictif"}
                  </p>
                </div>
                {canDelete && (
                  // Discret jusqu'au survol ; toujours visible sur un écran tactile et au clavier.
                  <div className="relative opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                    <DeleteProjectButton id={project.id} name={project.name} />
                  </div>
                )}
              </div>
            </li>
          );
        })}
    </ul>
  );
}
