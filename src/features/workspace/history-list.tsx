import { clsx } from "clsx";
import { formatDateTime } from "@/components/format-date";
import type { RevisionInfo } from "@/domain/projects";
import type { Person } from "@/domain/team";

/** Toutes les versions du programme. En choisir une la montre, sans rien changer. */
export function HistoryList({
  history,
  currentId,
  viewedId,
  activeIds,
  people,
  onView,
}: {
  history: readonly RevisionInfo[];
  currentId: string;
  /** La version affichée dans la maquette, si ce n'est pas l'actuelle. */
  viewedId: string | null;
  activeIds: ReadonlySet<string>;
  /** Les auteurs possibles. Vide si l'utilisateur est seul : inutile de lui dire que c'était lui. */
  people: readonly Person[];
  onView: (revisionId: string) => void;
}) {
  return (
    <div className="px-3 py-4">
      <p className="mb-3 px-2 text-sm text-ink-soft">
        Choisissez une version pour la consulter dans la maquette. Rien ne change tant que vous n&apos;y revenez pas.
      </p>
      <ol aria-label="Versions du programme" className="space-y-1">
        {history.map((revision) => {
          const isCurrent = revision.id === currentId;
          const isViewed = revision.id === (viewedId ?? currentId);
          const isUndone = !activeIds.has(revision.id);
          const author = people.find((p) => p.id === revision.authorId)?.name;
          return (
            <li key={revision.id}>
              <button
                type="button"
                aria-pressed={isViewed}
                onClick={() => onView(revision.id)}
                className={clsx(
                  "w-full rounded-lg px-3 py-2.5 text-left text-sm transition-colors",
                  isViewed ? "bg-tint" : "hover:bg-canvas",
                )}
              >
                <span className="flex items-baseline gap-2">
                  <span className="font-semibold">Version {revision.number}</span>
                  {isCurrent && <span className="text-xs font-semibold text-good">Actuelle</span>}
                  {isUndone && <span className="text-xs text-ink-muted">Annulée</span>}
                </span>
                <span className={clsx("mt-0.5 block", isUndone && "text-ink-muted")}>{revision.summary}</span>
                {revision.prompt && (
                  <span className="mt-1 line-clamp-2 block text-xs text-ink-muted">«&nbsp;{revision.prompt}&nbsp;»</span>
                )}
                <span className="mt-1 block text-xs text-ink-muted">{author && `${author}, `}{formatDateTime(revision.createdAt)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
