import { clsx } from "clsx";
import { Check, ChevronDown, Columns3, Plus } from "lucide-react";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import { describeMix } from "@/domain/assistant";
import { MAX_SCENARIOS, type Scenario } from "@/domain/projects";

/** Dans l'en-tête : le scénario affiché, et la liste pour en changer. Avec un seul scénario, il n'y a rien à choisir. */
export function ScenarioMenu({
  scenarios,
  active,
  busy,
  onOpen,
  onCreate,
  onCompare,
}: {
  scenarios: readonly Scenario[];
  active: Scenario;
  busy: boolean;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onCompare: () => void;
}) {
  const isFull = scenarios.length >= MAX_SCENARIOS;
  // Le numéro de version se lit dans l'historique : ici, il ne sert qu'aux lecteurs d'écran.
  const version = <span className="sr-only">Version {active.revision.number}</span>;
  if (scenarios.length === 1) {
    return (
      <p className="sr-only">
        {active.name}
        {version}
      </p>
    );
  }
  return (
    <Menu
      label="Scénarios du projet"
      title="Changer de scénario"
      triggerClassName="flex max-w-36 items-center gap-1.5 rounded-lg bg-canvas px-2.5 py-1.5 text-left transition-colors hover:bg-tint sm:max-w-56"
      className="top-full right-0 mt-1.5 w-[min(20rem,calc(100vw-1rem))] max-sm:fixed max-sm:top-14 max-sm:right-2 sm:right-auto sm:left-0"
      trigger={(open) => (
        <>
          <span className="truncate text-sm font-semibold">{active.name}</span>
          {version}
          <ChevronDown className={clsx("size-4 shrink-0 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
        </>
      )}
    >
      {(close) => (
        <>
          <ul className="max-h-[60vh] overflow-y-auto">
            {scenarios.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={s.id === active.id}
                  disabled={busy}
                  onClick={() => {
                    close();
                    if (s.id !== active.id) onOpen(s.id);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-canvas disabled:opacity-50"
                >
                  <Check className={clsx("size-4 shrink-0 text-navy", s.id !== active.id && "invisible")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate font-semibold">{s.name}</span>
                      {s.isMain && <span className="shrink-0 text-xs font-medium text-good">Principal</span>}
                    </span>
                    <span className="block truncate text-xs text-ink-muted">{describeMix(s.revision.program)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <MenuLine />
          <MenuItem
            icon={Columns3}
            onClick={() => {
              close();
              onCompare();
            }}
          >
            Comparer les scénarios
          </MenuItem>
          <MenuItem
            icon={Plus}
            disabled={busy || isFull}
            hint={isFull ? `Maximum de ${MAX_SCENARIOS} scénarios atteint` : "Pour essayer une autre idée sans rien perdre"}
            onClick={() => {
              close();
              onCreate();
            }}
          >
            Dupliquer ce scénario
          </MenuItem>
        </>
      )}
    </Menu>
  );
}
