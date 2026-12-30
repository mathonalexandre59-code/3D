import { SendHorizontal } from "lucide-react";
import { TYPOLOGIES, formatArea, plural, type ProgramMetrics } from "@/domain/program";
import type { Project } from "@/domain/projects";

/**
 * Emplacement de l'assistant conversationnel. En phase 1 il n'est PAS connecté :
 * le panneau le dit clairement et montre le contexte structuré qu'il recevra.
 */
export function AssistantPanel({ project, metrics }: { project: Project; metrics: ProgramMetrics }) {
  const mix = TYPOLOGIES.filter((t) => metrics.byTypology[t].count > 0)
    .map((t) => `${metrics.byTypology[t].count} ${t}`)
    .join(", ");
  const facts: [string, string][] = [
    ["Projet", `${project.name}, ${project.city}`],
    ["Programme", `${plural(metrics.totalUnits, "logement")} : ${mix}`],
    ["Bâtiment", plural(metrics.floorCount, "niveau", "niveaux")],
    ["Surface habitable", formatArea(metrics.habitableArea)],
  ];
  return (
    <div className="flex h-full flex-col">
      <h2 className="font-display px-5 pt-5 text-base font-semibold">Assistant</h2>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm leading-relaxed">
        <p className="text-ink-soft">
          L&apos;assistant n&apos;est pas encore connecté. Vous pourrez bientôt lui demander de modifier ce
          programme, par exemple «&nbsp;remplace 5&nbsp;T2 par 5&nbsp;T3&nbsp;», puis valider le résultat.
        </p>
        <h3 className="mt-6 font-semibold">Ce qu&apos;il saura déjà</h3>
        <dl className="mt-3 space-y-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-ink-muted">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {project.brief && (
          <>
            <h3 className="mt-6 font-semibold">Brief</h3>
            <p className="mt-2 whitespace-pre-line text-ink-soft">{project.brief}</p>
          </>
        )}
      </div>
      <div className="border-t border-line p-4">
        <div className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2">
          <input
            disabled
            aria-label="Message à l'assistant"
            placeholder="Assistant non connecté"
            className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-ink-muted"
          />
          <SendHorizontal className="size-4 text-line-strong" aria-hidden />
        </div>
      </div>
    </div>
  );
}
