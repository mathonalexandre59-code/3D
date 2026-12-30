import { clsx } from "clsx";

/** Les écrans d'un projet, dans l'ordre du travail : le terrain et ses règles, le bâtiment, puis les choix. */
export const PLACES = [
  { id: "site", slug: "terrain", label: "Terrain" },
  { id: "requirements", slug: "consignes", label: "Consignes" },
  { id: "building", slug: "batiment", label: "Bâtiment" },
  { id: "comparison", slug: "scenarios", label: "Scénarios" },
  { id: "market", slug: "marche", label: "Marché" },
  { id: "plans", slug: "plans", label: "Plans" },
] as const;
export type Place = (typeof PLACES)[number]["id"];
/** L'écran que nomme « ?ecran=… », dans l'adresse de la page. */
export const placeOf = (slug: unknown): Place => PLACES.find((p) => p.slug === slug)?.id ?? "building";

/** Toujours visible, toujours dans le même ordre : on sait où l'on est, et où sont les autres écrans. */
export function WorkspaceNav({ place, marks, onGo }: {
  place: Place;
  /** Un nombre utile à côté d'un écran : des écarts à regarder (`alert`), ou combien il contient. */
  marks: Partial<Record<Place, { count: number; isAlert: boolean; description: string }>>;
  onGo: (place: Place) => void;
}) {
  return (
    <nav aria-label="Écrans du projet" className="order-last flex w-full overflow-x-auto border-t border-line [scrollbar-width:none] lg:order-none lg:h-full lg:w-auto lg:shrink-0 lg:overflow-visible lg:border-t-0">
      {PLACES.map(({ id, label }) => {
        const mark = marks[id];
        const isHere = place === id;
        return (
          <button
            key={id}
            type="button"
            aria-current={isHere ? "page" : undefined}
            aria-describedby={mark?.description ? `nav-${id}` : undefined}
            title={mark?.description || undefined}
            onClick={() => onGo(id)}
            className={clsx(
              "relative flex h-11 shrink-0 items-center gap-1.5 px-3.5 text-sm font-semibold transition-colors outline-offset-[-3px] lg:h-full lg:px-3 xl:px-4",
              isHere ? "text-navy after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-navy" : "text-ink-muted hover:text-ink",
            )}
          >
            {label}
            {mark?.description && (
              <span id={`nav-${id}`} hidden>
                {mark.description}
              </span>
            )}
            {mark && mark.count > 0 && (
              <span
                className={clsx("text-xs font-semibold tabular-nums", mark.isAlert && "grid h-4.5 min-w-4.5 place-items-center rounded-full bg-warning-tint px-1 text-warning-ink")}
                aria-hidden
              >
                {mark.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
