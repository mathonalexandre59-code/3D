import { clsx } from "clsx";
import { ChevronDown, CopyPlus, MoreHorizontal, Pencil, Sparkles, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { Swatch } from "@/components/charts/swatch";
import { TypologyCounts } from "@/components/charts/typology-counts";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { ProsAndCons } from "@/components/ui/pros-and-cons";
import { Screen } from "@/components/ui/screen";
import { COMPARED_FORMATS, compareAll, isDifferent, type ComparedValue } from "@/domain/changes";
import {
  TYPOLOGIES,
  computeMetrics,
  floorLabel,
  formatNumber,
  formatRoundArea,
  plural,
  type Program,
} from "@/domain/program";
import { checkRequirements, measureProgram, type RequirementCheck } from "@/domain/requirements";
import { checkCoherence } from "@/domain/review";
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

/** L'écran « Scénarios » : une carte par scénario, avec de quoi choisir. Tous les chiffres sont en dessous, à la demande. */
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
  const single = scenarios.length === 1;
  const activeName = scenarios.find((s) => s.isActive)?.name ?? "";
  const hasSites = scenarios.some((s) => s.program.site);
  const hasProposals = scenarios.some((s) => s.isProposal);
  const checks = scenarios.map((s) => (s.program.site || s.program.requirements.length > 0 ? checkRequirements(measureProgram(s.program)) : null));

  return (
    <Screen
      title="Scénarios"
      lead={
        single
          ? "Créez plusieurs versions de votre projet, puis comparez-les ici."
          : hasProposals
            ? "Des propositions attendent votre choix dans l'assistant. Rien n'est encore enregistré."
            : "Ouvrez celui que vous voulez travailler."
      }
      actions={
        <div className="flex flex-wrap gap-2">
          {!hasProposals && (
            <Button variant="secondary" disabled={busy || !onDuplicate} title={onDuplicate ? undefined : "Le projet a déjà le nombre maximal de scénarios"} onClick={() => onDuplicate?.()}>
              <CopyPlus className="size-4" aria-hidden />
              Dupliquer « {activeName} »
            </Button>
          )}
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
        <Notice tone="error" className="mb-4">
          {error}
        </Notice>
      )}
      <ul aria-label="Scénarios à comparer" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16.5rem),1fr))] gap-4 pt-1">
        {scenarios.map((s, i) => (
          <li key={s.id} aria-label={s.name} className={clsx("flex max-w-md flex-col rounded-xl border p-4", s.isActive && !single ? "border-navy" : "border-line")}>
            <div className="mb-4">{s.program.site ? <SiteThumbnail program={s.program} height={150} /> : <ProgramElevation program={s.program} height={hasSites ? 150 : 100} />}</div>
            <CardHeader scenario={s} isOnly={single} busy={busy} onSetMain={() => onSetMain(s.id)} onRename={(name) => onRename(s.id, name)} onDelete={() => onDelete(s.id)} />
            <Essentials program={s.program} checks={checks[i]} />
            <ProsAndCons {...s} />
            {/* Les boutons s'alignent en bas des cartes. */}
            <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-4">
              {s.isActive ? (
                // L'étape suivante, dès qu'il n'y a plus rien à créer sur cet écran.
                <Button variant={single || hasProposals ? "secondary" : "primary"} className="h-9 px-3.5" onClick={() => onOpen(s.id)}>
                  Voir le bâtiment
                </Button>
              ) : (
                <Button variant="secondary" className="h-9 px-3.5" disabled={busy} onClick={() => (s.isProposal ? onPreview(s.id) : onOpen(s.id))}>
                  {s.isProposal ? "Voir en 3D" : "Ouvrir"}
                  <span className="sr-only"> {s.name}</span>
                </Button>
              )}
              {s.isActive && !single && <span className="text-sm text-ink-muted">Affiché</span>}
              {s.isProposal && onApply && (
                <button type="button" disabled={busy} onClick={() => onApply(s.id)} className={clsx(link, "text-left")}>
                  Appliquer à « {activeName} »
                  <span className="sr-only"> : {s.name}</span>
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {!single && (
        <div className="mt-6 border-t border-line">
          <Disclosure flush title="Comparer tous les chiffres">
            <FullComparison scenarios={scenarios} checks={checks} />
          </Disclosure>
        </div>
      )}
    </Screen>
  );
}

/** Ce qu'il faut savoir d'un scénario pour choisir. Le reste est dans le tableau, plus bas. */
function Essentials({ program, checks }: { program: Program; checks: RequirementCheck[] | null }) {
  const metrics = computeMetrics(program);
  const broken = checks?.filter((c) => c.state === "broken") ?? [];
  return (
    <div className="mt-3 text-sm">
      <p className="leading-none">
        <span className="font-display text-2xl font-semibold tabular-nums">{formatNumber(metrics.totalUnits)}</span> {metrics.totalUnits > 1 ? "logements" : "logement"}
      </p>
      <p className="mt-1.5 text-ink-soft tabular-nums">
        {formatRoundArea(metrics.habitableArea)} habitables, {floorLabel(metrics.floorCount - 1)}
      </p>
      <TypologyCounts metrics={metrics} className="mt-2" />
      {broken.length > 0 && (
        <ul aria-label="Consignes non respectées" className="mt-3 space-y-1">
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
    </div>
  );
}

/** Toutes les données, côte à côte : les écarts sont calculés par rapport au scénario principal. */
function FullComparison({ scenarios, checks }: { scenarios: ComparedScenario[]; checks: (RequirementCheck[] | null)[] }) {
  const [showsAll, setShowsAll] = useState(false);
  const rows = rowsFor(scenarios.map((s) => s.program));
  const reference = Math.max(0, scenarios.findIndex((s) => s.isMain));
  const warnings = scenarios.map((s) => checkCoherence(s.program).length);
  const hasEconomics = rows.some((r) => r.unit === "euro");
  // D'abord l'essentiel et ce qui distingue les scénarios ; le reste, à la demande.
  const isKey = (r: (typeof rows)[number]) => r.key === "total" || r.key === "area" || isDifferent(r);
  const identical = rows.filter((r) => !isKey(r));
  const shownRows = showsAll ? [...rows.filter(isKey), ...identical] : rows.filter(isKey);
  const head = "sticky left-0 z-10 w-32 min-w-28 border-b border-line bg-surface py-2.5 pr-2 text-left align-top font-normal text-ink-soft sm:w-44 sm:min-w-44";
  const cell = (i: number) => clsx("border-b border-line px-3 py-2.5 align-top", scenarios[i].isActive && "bg-tint/50");
  return (
    <>
      <p className="mb-2 text-sm text-ink-muted">Écarts calculés par rapport à « {scenarios[reference].name} ».</p>
      <div className="relative overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
          <caption className="sr-only">Comparaison des scénarios du projet</caption>
          <thead>
            <tr>
              <td className={head} />
              {scenarios.map((s, i) => (
                <th key={s.id} scope="col" style={{ width: `${84 / scenarios.length}%` }} className={clsx(cell(i), "min-w-36 text-left font-semibold", s.isActive && "rounded-t-lg")}>
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {checks.some(Boolean) && (
              <tr>
                <th scope="row" className={head}>Consignes</th>
                {checks.map((list, i) => {
                  const broken = list?.filter((c) => c.state === "broken").length ?? 0;
                  return (
                    <td key={scenarios[i].id} className={clsx(cell(i), broken > 0 ? "font-semibold" : "text-ink-soft")}>
                      {!list ? "–" : broken > 0 ? plural(broken, "non respectée", "non respectées") : "Toutes respectées"}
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
                      <span className={differs ? "font-semibold" : "text-ink-soft"}>{value === null ? "–" : COMPARED_FORMATS[row.unit](value)}</span>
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
      </div>
      {identical.length > 0 && (
        <button type="button" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)} className="-ml-2 flex items-center gap-1.5 rounded-lg px-2 py-3 text-sm font-semibold text-navy hover:underline">
          {showsAll ? "Masquer les données identiques" : plural(identical.length, "donnée identique", "données identiques")}
          <ChevronDown className={clsx("size-4", showsAll && "rotate-180")} aria-hidden />
        </button>
      )}
      <p className="max-w-xl pt-2 text-xs leading-relaxed text-ink-muted">
        Chiffres recalculés à partir de chaque programme.
        {!hasEconomics && " Sans prix au m² ni budget, les montants ne peuvent pas être comparés."}
      </p>
    </>
  );
}

const link = "text-sm font-semibold text-navy underline-offset-4 hover:underline disabled:opacity-50";

/** Le nom d'un scénario et ses actions rares. */
function CardHeader({
  scenario,
  isOnly,
  busy,
  onSetMain,
  onRename,
  onDelete,
}: {
  scenario: ComparedScenario;
  /** Un scénario seul est forcément le principal : inutile de le dire. */
  isOnly: boolean;
  busy: boolean;
  onSetMain: () => void;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const { name, isMain, isProposal, note } = scenario;
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");

  if (mode === "rename") {
    return (
      <form
        className="space-y-2"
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
    <div>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] leading-tight font-semibold break-words">{name}</p>
          <p className="mt-0.5 text-xs text-ink-muted empty:hidden">
            {isProposal ? "Proposition" : isMain && !isOnly && <span className="font-medium text-good">Scénario principal</span>}
            {(isProposal || (isMain && !isOnly)) && note && ", "}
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
      {mode === "delete" && (
        <div className="mt-2 rounded-lg bg-danger-tint p-3">
          <p className="text-xs leading-relaxed">Supprimer ce scénario et tout son historique ?</p>
          <div className="mt-1.5 flex gap-4">
            <button type="button" disabled={busy} onClick={() => void onDelete().then((done) => !done && setMode("view"))} className={clsx(link, "text-danger")}>
              Supprimer
            </button>
            <button type="button" onClick={() => setMode("view")} className={clsx(link, "text-ink-soft")}>Garder</button>
          </div>
        </div>
      )}
    </div>
  );
}
