import { clsx } from "clsx";
import { ChevronDown, ChartColumn, FileText, ListChecks, type LucideIcon } from "lucide-react";
import { Menu, MenuItem } from "@/components/ui/menu";

/**
 * Les écrans d'un projet. Trois étapes, dans l'ordre du travail : le terrain, le bâtiment, puis le
 * choix entre les scénarios. Ce que l'on consulte de temps en temps est rangé dans « Dossier ».
 */
export const PLACES = [
  { id: "site", slug: "terrain", label: "Terrain" },
  { id: "building", slug: "batiment", label: "Bâtiment" },
  { id: "comparison", slug: "scenarios", label: "Scénarios" },
  { id: "requirements", slug: "consignes", label: "Consignes" },
  { id: "market", slug: "marche", label: "Marché" },
  { id: "plans", slug: "plans", label: "Plans" },
] as const;
export type Place = (typeof PLACES)[number]["id"];
/** L'écran que nomme « ?ecran=… », dans l'adresse de la page. */
export const placeOf = (slug: unknown): Place => PLACES.find((p) => p.slug === slug)?.id ?? "building";

/** Le contenu du menu « Dossier ». */
const FILE: Partial<Record<Place, { icon: LucideIcon; hint: string }>> = {
  requirements: { icon: ListChecks, hint: "Ce que le projet doit respecter" },
  market: { icon: ChartColumn, hint: "Loyers, ventes et ménages de la commune" },
  plans: { icon: FileText, hint: "Vos plans et documents importés" },
};

type Marks = Partial<Record<Place, { count: number; isAlert: boolean; description: string }>>;

const tab = (isHere: boolean) =>
  clsx(
    "relative flex h-11 w-full items-center justify-center gap-1.5 px-3 text-sm font-semibold transition-colors outline-offset-[-3px] lg:h-14 lg:w-auto lg:px-4",
    isHere ? "text-navy after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-navy" : "text-ink-muted hover:text-ink",
  );

/** Toujours visible, toujours dans le même ordre : on sait où l'on est, et où sont les autres écrans. */
export function WorkspaceNav({ place, marks, onGo }: {
  place: Place;
  /** Un nombre utile à côté d'un écran : des écarts à regarder (`isAlert`), ou combien il contient. */
  marks: Marks;
  onGo: (place: Place) => void;
}) {
  const filed = PLACES.filter((p) => FILE[p.id]);
  const alerts = filed.flatMap((p) => (marks[p.id]?.isAlert ? marks[p.id]! : [])).filter((m) => m.count > 0);
  return (
    <nav aria-label="Écrans du projet" className="order-last flex w-full border-t border-line *:flex-1 lg:order-none lg:w-auto lg:shrink-0 lg:border-t-0 lg:*:flex-none">
      {PLACES.filter((p) => !FILE[p.id]).map(({ id, label }) => {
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
            className={tab(isHere)}
          >
            {label}
            <Mark id={id} mark={mark} />
          </button>
        );
      })}
      <Menu
        label="Dossier du projet"
        title={alerts.map((a) => a.description).join(", ") || "Consignes, marché et plans"}
        triggerClassName={tab(FILE[place] !== undefined)}
        className="top-full right-1 mt-1.5 w-72"
        trigger={(open) => (
          <>
            Dossier
            {alerts.map((mark) => (
              <Mark key={mark.description} id="file" mark={mark} />
            ))}
            <ChevronDown className={clsx("size-4 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
          </>
        )}
      >
        {(close) =>
          filed.map(({ id, label }) => {
            const { icon, hint } = FILE[id]!;
            const mark = marks[id];
            return (
              <MenuItem
                key={id}
                icon={icon}
                label={label}
                hint={mark?.isAlert && mark.count > 0 ? <span className="font-medium text-warning-ink">{mark.description}</span> : hint}
                isHere={place === id}
                onClick={() => {
                  close();
                  onGo(id);
                }}
              >
                <span className="font-semibold">{label}</span>
              </MenuItem>
            );
          })
        }
      </Menu>
    </nav>
  );
}

function Mark({ id, mark }: { id: string; mark: Marks[Place] }) {
  if (!mark) return null;
  return (
    <>
      {mark.description && (
        <span id={`nav-${id}`} hidden>
          {mark.description}
        </span>
      )}
      {mark.count > 0 && (
        <span
          className={clsx("text-xs font-semibold tabular-nums", mark.isAlert && "grid h-4.5 min-w-4.5 place-items-center rounded-full bg-warning-tint px-1 text-warning-ink")}
          aria-hidden
        >
          {mark.count}
        </span>
      )}
    </>
  );
}
