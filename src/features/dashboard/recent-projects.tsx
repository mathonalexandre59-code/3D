import Link from "next/link";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { formatDateTime } from "@/components/format-date";
import { LinkPending } from "@/components/ui/link-pending";
import { plural } from "@/domain/program";
import type { Project } from "@/domain/projects";

export function RecentProjects({ projects }: { projects: Project[] }) {
  const recent = projects
    .filter((p) => p.lastOpenedAt !== null)
    .sort((a, b) => Date.parse(b.lastOpenedAt!) - Date.parse(a.lastOpenedAt!))
    .slice(0, 3);
  if (recent.length === 0) return null;

  return (
    <section aria-labelledby="recent-title" className="mt-10">
      <h2 id="recent-title" className="font-display text-lg font-semibold">
        Derniers projets ouverts
      </h2>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {recent.map((project) => {
          const { program } = project.mainScenario.revision;
          return (
            <li key={project.id}>
              <Link
                href={`/projets/${project.id}`}
                className="group relative block h-full overflow-hidden rounded-xl border border-line bg-surface transition-shadow hover:shadow-float"
              >
                <div className="bg-linear-to-b from-[#eaf0f7] to-[#f7f9fb] px-6 pt-5">
                  <ProgramElevation program={program} />
                </div>
                <div className="px-5 py-4">
                  <h3 className="truncate font-semibold group-hover:text-navy">{project.name}</h3>
                  <p className="mt-0.5 truncate text-sm text-ink-soft">
                    {project.city} · {plural(program.units.length, "logement")}
                  </p>
                  <p className="mt-2 text-xs text-ink-muted">Ouvert le {formatDateTime(project.lastOpenedAt!)}</p>
                </div>
                <LinkPending />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
