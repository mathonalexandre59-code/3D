import { clsx } from "clsx";
import { X } from "lucide-react";

const bar = "flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-surface px-3 py-1.5 text-sm";

/** Au-dessus de la maquette : passer du programme actuel à la proposition. */
export function ProposalBar({
  showing,
  ready,
  changes,
  onShow,
}: {
  showing: "current" | "proposal";
  /** Faux pendant le chargement d'une ancienne version. */
  ready: boolean;
  changes: string | null;
  onShow: (view: "current" | "proposal") => void;
}) {
  return (
    <section aria-label="Aperçu de la proposition" className={bar}>
      <div role="group" aria-label="Programme affiché" className="flex rounded-lg bg-canvas p-0.5">
        {(
          [
            ["current", "Actuel"],
            ["proposal", "Proposition"],
          ] as const
        ).map(([view, label]) => (
          <button
            key={view}
            type="button"
            disabled={!ready}
            aria-pressed={showing === view}
            onClick={() => onShow(view)}
            className={clsx(
              "h-8 rounded-md px-3 font-semibold transition-colors",
              showing === view ? "bg-navy text-white" : "text-ink-soft hover:text-navy",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-ink-soft">{changes ? `Logements : ${changes}` : "Aucun logement ne change"}</p>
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
