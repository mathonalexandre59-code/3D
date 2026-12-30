import { clsx } from "clsx";
import { X } from "lucide-react";
import type { Preview } from "./use-previews";

const bar = "flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-surface px-3 py-1.5 text-sm";

/** Au-dessus de la maquette : passer du programme actuel à ce qui est proposé. */
export function ProposalBar({
  previews,
  shownId,
  changes,
  onShow,
}: {
  /** Vide pendant le chargement d'une ancienne version. */
  previews: Preview[];
  /** `null` : le programme actuel est affiché. */
  shownId: string | null;
  changes: string | null;
  onShow: (id: string | null) => void;
}) {
  return (
    <section aria-label="Aperçu de la proposition" className={bar}>
      <div role="group" aria-label="Programme affiché" className="flex rounded-lg bg-canvas p-0.5">
        {[{ id: null, label: "Actuel", name: "Actuel" }, ...previews].map(({ id, label, name }) => (
          <button
            key={id ?? "current"}
            type="button"
            aria-label={name}
            aria-pressed={shownId === id}
            onClick={() => onShow(id)}
            className={clsx(
              "h-8 min-w-9 rounded-md px-3 font-semibold transition-colors",
              shownId === id ? "bg-navy text-white" : "text-ink-soft hover:text-navy",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {(shownId !== null || previews.length === 1) && (
        <p className="text-ink-soft">{changes ? `Logements : ${changes}` : "Aucun logement ne change"}</p>
      )}
    </section>
  );
}

/** Au-dessus de la maquette : une ancienne version est affichée, en consultation. */
export function VersionBar({
  number,
  changes,
  busy,
  onRestore,
  onClose,
}: {
  number: number;
  changes: string | null;
  busy: boolean;
  onRestore: () => void;
  onClose: () => void;
}) {
  return (
    <section aria-label="Version consultée" className={bar}>
      <p>
        <span className="font-semibold">Version {number}</span>
        <span className="hidden text-ink-soft sm:inline">
          {" "}
          {changes ? `· logements : ${changes} par rapport à l'actuelle` : "· mêmes logements que l'actuelle"}
        </span>
      </p>
      <div className="ml-auto flex items-center gap-1">
        <button
          type="button"
          disabled={busy}
          onClick={onRestore}
          className="h-8 rounded-lg bg-navy px-3 font-semibold text-white transition-colors hover:bg-navy-deep disabled:opacity-50"
        >
          Revenir à cette version
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer la consultation"
          title="Revenir à la version actuelle"
          className="grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </section>
  );
}
