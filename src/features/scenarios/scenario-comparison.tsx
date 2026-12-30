import { clsx } from "clsx";
import { Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { ProgramElevation } from "@/components/charts/program-elevation";
import { Swatch } from "@/components/charts/swatch";
import { ProsAndCons } from "@/components/ui/pros-and-cons";
import { Notice } from "@/components/ui/notice";
import { COMPARED_FORMATS, compareAll, isDifferent, type ComparedValue } from "@/domain/changes";
import {
  TYPOLOGIES,
  checkProgram,
  computeMetrics,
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

/** Les scénarios côte à côte. Les écarts sont calculés par rapport au scénario principal. */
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
  onClose,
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
  onClose: () => void;
}) {
  const rows = rowsFor(scenarios.map((s) => s.program));
  const reference = Math.max(0, scenarios.findIndex((s) => s.isMain));
  const warnings = scenarios.map((s) => checkProgram(computeMetrics(s.program)).length);
  const hasSites = scenarios.some((s) => s.program.site);
  const activeName = scenarios.find((s) => s.isActive)?.name ?? "";
  const checks = scenarios.map((s) => (s.program.site || s.program.requirements.length > 0 ? checkRequirements(measureProgram(s.program)) : null));
  const hasEconomics = rows.some((r) => r.unit === "euro");

  return (
    <section aria-label="Comparaison des scénarios" className="flex h-full flex-col bg-surface">
      <div className="flex min-h-12 shrink-0 items-center gap-3 border-b border-line py-1.5 pr-2 pl-5">
        <h2 className="font-display text-base font-semibold">Comparaison</h2>
        {scenarios.length > 1 && (
          <p className="hidden text-sm text-ink-soft md:block">Écarts par rapport à « {scenarios[reference].name} »</p>
        )}
        <button
          type="button"
          onClick={onClose}
          className="ml-auto flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-navy transition-colors hover:bg-tint"
        >
          <X className="size-4" aria-hidden />
          Voir la maquette
        </button>
      </div>
      {error && (
        <div className="px-5 pt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      <div className="relative min-h-0 flex-1 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
          <caption className="sr-only">Comparaison des scénarios du projet</caption>
          <thead>
            <tr>
              <td className="sticky left-0 z-10 w-32 min-w-28 border-b border-line bg-surface sm:w-40 sm:min-w-40" />
              {scenarios.map((s) => (
                <th
                  key={s.id}
                  scope="col"
                  aria-label={s.name}
                  style={{ width: `${84 / scenarios.length}%` }}
                  className={clsx("min-w-44 border-b border-line px-3 pt-4 pb-3 text-left align-top font-normal", s.isActive && "bg-tint/60")}
                >
                  {s.program.site ? <SiteThumbnail program={s.program} height={168} /> : <ProgramElevation program={s.program} height={hasSites ? 168 : 84} />}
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
            {rows.map((row) => {
              const typology = TYPOLOGIES.find((t) => t === row.key);
              const differs = isDifferent(row);
              const base = row.values[reference];
              return (
                <tr key={row.key}>
                  <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface py-2.5 pr-2 pl-5 text-left align-top font-normal text-ink-soft">
                    <span className="flex items-center gap-2">
                      {typology && <Swatch typology={typology} />}
                      {row.label}
                    </span>
                  </th>
                  {row.values.map((value, i) => (
                    <td key={scenarios[i].id} className={clsx("border-b border-line px-3 py-2.5 align-top whitespace-nowrap", scenarios[i].isActive && "bg-tint/60")}>
                      <span className={differs ? "font-semibold" : "text-ink-soft"}>{value === null ? "–" : COMPARED_FORMATS[row.unit](value)}</span>
                      {i !== reference && value !== null && base !== null && value !== base && (
                        <span className="ml-1.5 text-xs text-ink-muted">{signed(value - base, row.unit)}</span>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
            {checks.some(Boolean) && (
              <tr>
                <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface py-2.5 pr-2 pl-5 text-left align-top font-normal text-ink-soft">
                  Consignes
                </th>
                {checks.map((list, i) => {
                  const broken = list?.filter((c) => c.state === "broken") ?? [];
                  return (
                    <td key={scenarios[i].id} className={clsx("border-b border-line px-3 py-2.5 align-top", scenarios[i].isActive && "bg-tint/60")}>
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
            <tr>
              <th scope="row" className="sticky left-0 z-10 bg-surface py-2.5 pr-2 pl-5 text-left align-top font-normal text-ink-soft">
                Points de vigilance
              </th>
              {warnings.map((count, i) => (
                <td key={scenarios[i].id} className={clsx("px-3 py-2.5 align-top", scenarios[i].isActive && "bg-tint/60", count === 0 ? "text-ink-soft" : "font-semibold")}>
                  {count === 0 ? "Aucun" : count}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
        <p className="sticky left-0 max-w-xl px-5 py-4 text-xs leading-relaxed text-ink-muted">
          Tous les chiffres sont recalculés à partir de chaque programme.
          {!hasEconomics && " Le prix au m² et le budget ne sont pas renseignés : ce projet ne peut pas être comparé sur les montants."}
        </p>
      </div>
    </section>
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
  const icon = "grid size-8 place-items-center rounded-lg text-ink-muted transition-colors hover:bg-canvas hover:text-ink disabled:opacity-50";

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
      <p className="text-[15px] leading-tight font-semibold break-words">{name}</p>
      <p className="mt-0.5 min-h-4 text-xs text-ink-muted">
        {isProposal ? "Proposition" : isMain && <span className="font-medium text-good">Scénario principal</span>}
        {(isProposal || isMain) && note && " · "}
        {note}
      </p>
      {mode === "delete" ? (
        <div className="mt-2">
          <p className="text-xs leading-relaxed text-ink-soft">Supprimer ce scénario et tout son historique ?</p>
          <div className="mt-1.5 flex gap-3">
            <button type="button" disabled={busy} onClick={() => void onDelete().then((done) => !done && setMode("view"))} className={clsx(link, "text-danger")}>
              Supprimer
            </button>
            <button type="button" onClick={() => setMode("view")} className={clsx(link, "text-ink-soft")}>Garder</button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex min-h-8 items-center gap-1">
          {isActive ? (
            <span className="mr-auto text-sm text-ink-soft">Affiché</span>
          ) : (
            <button type="button" disabled={busy} onClick={onOpen} className={clsx(link, "mr-auto")}>
              {isProposal ? "Voir en 3D" : "Ouvrir"}
              <span className="sr-only"> {name}</span>
            </button>
          )}
          {!isProposal && (
            <button type="button" disabled={busy} onClick={() => setMode("rename")} aria-label={`Renommer ${name}`} title="Renommer" className={icon}>
              <Pencil className="size-3.5" aria-hidden />
            </button>
          )}
          {!isProposal && !isMain && (
            <button type="button" disabled={busy} onClick={() => setMode("delete")} aria-label={`Supprimer ${name}`} title="Supprimer" className={icon}>
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          )}
        </div>
      )}
      {onApply && (
        <button type="button" disabled={busy} onClick={onApply} className={clsx(link, "text-left")}>
          Appliquer à « {activeName} »
          <span className="sr-only"> : {name}</span>
        </button>
      )}
      <ProsAndCons {...scenario} />
      {!isProposal && !isMain && mode === "view" && (
        <button type="button" disabled={busy} onClick={onSetMain} className={clsx(link, "text-left")}>
          Définir comme principal
          <span className="sr-only"> : {name}</span>
        </button>
      )}
    </div>
  );
}
