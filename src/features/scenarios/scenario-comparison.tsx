import { clsx } from "clsx";
import { ChevronDown, CopyPlus, MoreHorizontal, Pencil, Sparkles, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { Swatch } from "@/components/charts/swatch";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { ProsAndCons } from "@/components/ui/pros-and-cons";
import { Screen } from "@/components/ui/screen";
import { COMPARED_FORMATS, compareAll, isDifferent, type ComparedValue } from "@/domain/changes";
import {
  TYPOLOGIES,
  checkProgram,
  computeMetrics,
  plural,
  type Program,
} from "@/domain/program";
import { checkRequirements, measureProgram } from "@/domain/requirements";
import { StateIcon } from "../requirements/check-row";
import { SiteThumbnail } from "../site/site-plan";

export interface ComparedScenario {
  id: string;
  name: string;
  program: Program;
  isMain: boolean;
  isActive: boolean;
  /** Une variante proposée, pas encore créée. */
  isProposal: boolean;
  /** Son intention, par exemple « Davantage de T3 ». */
  note: string | null;
  /** Mesurés par l'étude du terrain, face aux autres solutions. */
  pros: string[];
  cons: string[];
}

const signed = (value: number, unit: ComparedValue["unit"]) => `${value > 0 ? "+" : "−"}${COMPARED_FORMATS[unit](Math.abs(value))}`;

const ORDER = ["total", ...TYPOLOGIES, "area", "average", ...TYPOLOGIES.map((t) => `area-${t}`), "floors", "buildings", "height", "footprint", "green", "spaces", "sun", "shaded"];
/** Le détail n'est utile que s'il distingue les scénarios. */
const isDetail = (key: string) => key.startsWith("area-") || key.startsWith("floor-");

function rowsFor(programs: Program[]): ComparedValue[] {
  const position = (key: string) => (ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length);
  return compareAll(programs)
    .filter((row) => row.values.some((v) => v !== null && v !== 0) && (!isDetail(row.key) || isDifferent(row)))
    .sort((a, b) => position(a.key) - position(b.key));
}

/** L'écran « Scénarios » : côte à côte, les écarts calculés par rapport au scénario principal. */
export function ScenarioComparison({
  scenarios,
  busy,
  error,
  onOpen,
  onPreview,
  onApply,
  onSetMain,
  onRename,
  onDelete,
  onDuplicate,
  onAsk,
}: {
  scenarios: ComparedScenario[];
  busy: boolean;
  error: string | null;
  onOpen: (id: string) => void;
  onPreview: (id: string) => void;
  /** Applique une proposition au scénario affiché, au lieu d'en créer un nouveau. */
  onApply: ((id: string) => void) | null;
  onSetMain: (id: string) => void;
  /** Renvoient vrai si l'opération a réussi. */
  onRename: (id: string, name: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  /** `null` si le projet a déjà le nombre maximal de scénarios. */
  onDuplicate: (() => void) | null;
  /** Pose une question à l'assistant. */
  onAsk: (text: string) => void;
}) {
  const [showsAll, setShowsAll] = useState(false);
  const rows = rowsFor(scenarios.map((s) => s.program));
  const reference = Math.max(0, scenarios.findIndex((s) => s.isMain));
  const warnings = scenarios.map((s) => checkProgram(computeMetrics(s.program)).length);
  const hasSites = scenarios.some((s) => s.program.site);
  const activeName = scenarios.find((s) => s.isActive)?.name ?? "";
  const checks = scenarios.map((s) => (s.program.site || s.program.requirements.length > 0 ? checkRequirements(measureProgram(s.program)) : null));
  const hasEconomics = rows.some((r) => r.unit === "euro");
  const single = scenarios.length === 1;
  // D'abord l'essentiel et ce qui distingue les scénarios ; le reste, à la demande.
  const isKey = (r: (typeof rows)[number]) => r.key === "total" || r.key === "area" || isDifferent(r);
  const [different, identical] = single ? [rows, []] : [rows.filter(isKey), rows.filter((r) => !isKey(r))];
  const shownRows = showsAll ? [...different, ...identical] : different;
  const head = "sticky left-0 z-10 border-b border-line bg-surface py-2.5 pr-2 pl-5 text-left align-top font-normal text-ink-soft sm:pl-7";
  const cell = (i: number) => clsx("border-b border-line px-3 py-2.5 align-top", scenarios[i].isActive && !single && "bg-tint/50");

  return (
    <Screen
      title="Scénarios"
      lead={single ? "Créez plusieurs versions de votre projet, puis comparez-les ici." : `Écarts calculés par rapport à « ${scenarios[reference].name} ».`}
      className="overflow-auto"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant={single ? "secondary" : "primary"} disabled={busy || !onDuplicate} title={onDuplicate ? undefined : "Le projet a déjà le nombre maximal de scénarios"} onClick={() => onDuplicate?.()}>
            <CopyPlus className="size-4" aria-hidden />
            Dupliquer « {activeName} »
          </Button>
          {single && (
            <Button disabled={busy} onClick={() => onAsk("Propose trois variantes")}>
              <Sparkles className="size-4" aria-hidden />
              Proposer trois variantes
            </Button>
          )}
        </div>
      }
    >
      {error && (
        <div className="px-5 pb-3 sm:px-7">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <table className={clsx("border-separate border-spacing-0 text-sm tabular-nums", single ? "w-full max-w-xl" : "w-full")}>
        <caption className="sr-only">Comparaison des scénarios du projet</caption>
        <thead>
          <tr>
            <td className="sticky left-0 z-10 w-32 min-w-28 border-b border-line bg-surface sm:w-44 sm:min-w-44" />
            {scenarios.map((s, i) => (
              <th key={s.id} scope="col" aria-label={s.name} style={{ width: `${84 / scenarios.length}%` }} className={clsx(cell(i), "min-w-44 pt-3 pb-3.5 text-left font-normal", s.isActive && !single && "rounded-t-xl")}>
                {s.program.site ? <SiteThumbnail program={s.program} height={150} /> : <ProgramElevation program={s.program} height={hasSites ? 150 : 84} />}
                <ColumnHeader
                  scenario={s}
                  busy={busy}
                  onOpen={() => (s.isProposal ? onPreview(s.id) : onOpen(s.id))}
                  onApply={s.isProposal && onApply ? () => onApply(s.id) : null}
                  activeName={activeName}
                  onSetMain={() => onSetMain(s.id)}
                  onRename={(name) => onRename(s.id, name)}
                  onDelete={() => onDelete(s.id)}
                />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {scenarios.some((s) => s.pros.length + s.cons.length > 0) && (
            <tr>
              <th scope="row" className={head}>Points forts et limites</th>
              {scenarios.map((s, i) => (
                <td key={s.id} className={clsx(cell(i), "pt-0.5")}>
                  {s.pros.length + s.cons.length > 0 ? <ProsAndCons {...s} /> : <span className="mt-2 block text-ink-soft">–</span>}
                </td>
              ))}
            </tr>
          )}
          {checks.some(Boolean) && (
            <tr>
              <th scope="row" className={head}>Consignes</th>
              {checks.map((list, i) => {
                const broken = list?.filter((c) => c.state === "broken") ?? [];
                return (
                  <td key={scenarios[i].id} className={cell(i)}>
                    {!list ? (
                      <span className="text-ink-soft">–</span>
                    ) : broken.length === 0 ? (
                      <span className="text-ink-soft">Toutes respectées</span>
                    ) : (
                      <ul className="space-y-1">
                        {broken.map((check) => (
                          <li key={check.requirement.id} className="flex gap-1.5">
                            <StateIcon check={check} className="mt-0.5" />
                            <span>
                              {check.label}, <span className="font-semibold">{check.actual}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                );
              })}
            </tr>
          )}
          {shownRows.map((row) => {
            const typology = TYPOLOGIES.find((t) => t === row.key);
            const differs = isDifferent(row);
            const base = row.values[reference];
            return (
              <tr key={row.key}>
                <th scope="row" className={head}>
                  <span className="flex items-center gap-2">
                    {typology && <Swatch typology={typology} />}
                    {row.label}
                  </span>
                </th>
                {row.values.map((value, i) => (
                  <td key={scenarios[i].id} className={clsx(cell(i), "whitespace-nowrap")}>
                    <span className={differs || single ? "font-semibold" : "text-ink-soft"}>{value === null ? "–" : COMPARED_FORMATS[row.unit](value)}</span>
                    {i !== reference && value !== null && base !== null && value !== base && (
                      <span className="ml-1.5 text-xs text-ink-muted">{signed(value - base, row.unit)}</span>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
          {warnings.some((count) => count > 0) && (
            <tr>
              <th scope="row" className={head}>Points de vigilance</th>
              {warnings.map((count, i) => (
                <td key={scenarios[i].id} className={clsx(cell(i), count === 0 ? "text-ink-soft" : "font-semibold")}>
                  {count === 0 ? "Aucun" : count}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      {identical.length > 0 && (
        <button
          type="button"
          aria-expanded={showsAll}
          onClick={() => setShowsAll(!showsAll)}
          className="sticky left-0 ml-3 flex items-center gap-1.5 rounded-lg px-2 py-3 text-sm font-semibold text-navy hover:underline sm:ml-5"
        >
          {showsAll ? "Masquer les données identiques" : plural(identical.length, "donnée identique", "données identiques")}
          <ChevronDown className={clsx("size-4", showsAll && "rotate-180")} aria-hidden />
        </button>
      )}
      <p className="sticky left-0 max-w-xl px-5 pt-3 pb-6 text-xs leading-relaxed text-ink-muted sm:px-7">
        Chiffres recalculés à partir de chaque programme.
        {!hasEconomics && !single && " Sans prix au m² ni budget, les montants ne peuvent pas être comparés."}
      </p>
    </Screen>
  );
}

function ColumnHeader({
  scenario,
  busy,
  activeName,
  onOpen,
  onApply,
  onSetMain,
  onRename,
  onDelete,
}: {
  scenario: ComparedScenario;
  busy: boolean;
  activeName: string;
  onOpen: () => void;
  onApply: (() => void) | null;
  onSetMain: () => void;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const { name, isMain, isActive, isProposal, note } = scenario;
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const link = "text-sm font-semibold text-navy underline-offset-4 hover:underline disabled:opacity-50";

  if (mode === "rename") {
    return (
      <form
        className="mt-3 space-y-2"
        onSubmit={async (event) => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("name")).trim();
          if (value === name || (await onRename(value))) setMode("view");
        }}
      >
        <input
          name="name"
          autoFocus
          required
          maxLength={60}
          defaultValue={name}
          aria-label="Nouveau nom du scénario"
          onKeyDown={(event) => event.key === "Escape" && setMode("view")}
          className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-sm font-semibold"
        />
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className={link}>Enregistrer</button>
          <button type="button" onClick={() => setMode("view")} className={clsx(link, "text-ink-soft")}>Annuler</button>
        </div>
      </form>
    );
  }

  return (
    <div className="mt-3">
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-tight font-semibold break-words">{name}</p>
          <p className="mt-0.5 min-h-4 text-xs text-ink-muted">
            {isProposal ? "Proposition" : isMain && <span className="font-medium text-good">Scénario principal</span>}
            {(isProposal || isMain) && note && ", "}
            {note}
          </p>
        </div>
        {!isProposal && mode === "view" && (
          <Menu
            label={`Actions sur ${name}`}
            triggerClassName="-mt-1 grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink"
            className="top-full right-0 mt-1 w-56"
            trigger={() => (
              <>
                <MoreHorizontal className="size-5" aria-hidden />
                <span className="sr-only">Actions sur {name}</span>
              </>
            )}
          >
            {(close) => (
              <>
                <MenuItem icon={Pencil} disabled={busy} onClick={() => setMode("rename")}>
                  Renommer
                </MenuItem>
                {!isMain && (
                  <>
                    <MenuItem
                      icon={Star}
                      disabled={busy}
                      onClick={() => {
                        close();
                        onSetMain();
                      }}
                    >
                      Définir comme principal
                    </MenuItem>
                    <MenuLine />
                    <MenuItem icon={Trash2} danger disabled={busy} onClick={() => setMode("delete")}>
                      Supprimer
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Menu>
        )}
      </div>
      {mode === "delete" ? (
        <div className="mt-2 rounded-lg bg-danger-tint p-3">
          <p className="text-xs leading-relaxed">Supprimer ce scénario et tout son historique ?</p>
          <div className="mt-1.5 flex gap-4">
            <button type="button" disabled={busy} onClick={() => void onDelete().then((done) => !done && setMode("view"))} className={clsx(link, "text-danger")}>
              Supprimer
            </button>
            <button type="button" onClick={() => setMode("view")} className={clsx(link, "text-ink-soft")}>Garder</button>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          {isActive ? (
            <span className="flex h-8 items-center text-sm text-ink-soft">Affiché</span>
          ) : (
            <Button variant="secondary" className="h-8 px-3" disabled={busy} onClick={onOpen}>
              {isProposal ? "Voir en 3D" : "Ouvrir"}
              <span className="sr-only"> {name}</span>
            </Button>
          )}
          {onApply && (
            <button type="button" disabled={busy} onClick={onApply} className={clsx(link, "text-left")}>
              Appliquer à « {activeName} »
              <span className="sr-only"> : {name}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
